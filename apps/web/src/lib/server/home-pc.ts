import { DurableObject } from "cloudflare:workers";
import {
  LIVE_PING,
  LIVE_PONG,
  LiveReport,
  PING_INTERVAL_MS,
  type LiveCommand,
  type PcConnection,
} from "@memoria/shared";
import { syncAt } from "./sync-soon.ts";

/**
 * The site's end of the home PC's live connection. One instance ("home")
 * holds the agent's WebSocket. It hibernates between messages, and the
 * agent's pings are answered without waking it, so an idle connection costs
 * next to nothing on the free plan.
 */

/** No ping for this long means the PC went to sleep or lost its network. */
export const STALE_AFTER_MS = PING_INTERVAL_MS * 2 + 15_000;

/** A restore the PC hasn't answered in this long is asked for again. */
const RESTORE_RETRY_MS = 10 * 60 * 1000;

type Attachment = { connectedAt: number; syncing: boolean };
type RestoreRequest = { at: number; failed: string | null };

export type RestoreAsk =
  | { state: "fetching" }
  | { state: "offline" }
  | { state: "failed"; message: string };

export function homePc(namespace: DurableObjectNamespace<HomePc> | undefined) {
  // Only the demo deployment lacks the binding, and it never routes here.
  if (!namespace) throw new Error("This deployment has no home PC.");
  return namespace.get(namespace.idFromName("home"));
}

/**
 * Tells the home PC an upload finished, so it saves the batch by itself. Never
 * fails the upload: at worst the photos wait for the next sync, as before.
 */
export async function noteUpload(
  namespace: DurableObjectNamespace<HomePc> | undefined,
): Promise<void> {
  if (!namespace) return;
  try {
    await homePc(namespace).uploaded();
  } catch (error) {
    console.error("home pc: couldn't note an upload", error);
  }
}

export class HomePc extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(LIVE_PING, LIVE_PONG),
    );
  }

  /** The agent's WebSocket upgrade, already authenticated by the Worker. */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket.", { status: 426 });
    }
    // One PC: a new connection replaces any earlier one (e.g. after a wake).
    for (const old of this.ctx.getWebSockets()) {
      try {
        old.close(1000, "Replaced by a new connection.");
      } catch {
        // already closed
      }
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const attachment: Attachment = { connectedAt: Date.now(), syncing: false };
    server.serializeAttachment(attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** The live socket, if the PC has pinged recently. */
  #socket(now = Date.now()): WebSocket | null {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const { connectedAt } = ws.deserializeAttachment() as Attachment;
      const lastPing =
        this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      if (now - Math.max(connectedAt, lastPing) < STALE_AFTER_MS) return ws;
    }
    return null;
  }

  async status(): Promise<PcConnection> {
    const ws = this.#socket();
    if (ws) {
      const { connectedAt, syncing } = ws.deserializeAttachment() as Attachment;
      return { online: true, syncing, since: connectedAt };
    }
    let lastSeen = (await this.ctx.storage.get<number>("lastSeen")) ?? null;
    for (const stale of this.ctx.getWebSockets()) {
      const ping = this.ctx.getWebSocketAutoResponseTimestamp(stale)?.getTime();
      if (ping && ping > (lastSeen ?? 0)) lastSeen = ping;
    }
    return { online: false, syncing: false, since: lastSeen };
  }

  /** Asks the PC to sync now. False if it isn't connected. */
  async syncNow(): Promise<boolean> {
    return this.#send({ type: "sync" });
  }

  /**
   * An upload finished: ask the PC to sync once the batch is done (see
   * sync-soon.ts). Each upload moves the ask later, up to a limit.
   */
  async uploaded(): Promise<void> {
    const now = Date.now();
    const first = (await this.ctx.storage.get<number>("batchStart")) ?? now;
    await this.ctx.storage.put("batchStart", first);
    await this.ctx.storage.setAlarm(syncAt(first, now));
  }

  /** The batch is done. A PC that's off syncs when it next connects anyway. */
  override async alarm(): Promise<void> {
    await this.ctx.storage.delete("batchStart");
    if (this.#send({ type: "sync" })) {
      console.log("home pc: asked to save new uploads");
    }
  }

  /**
   * Asks the PC to upload an original from its drive. A request already
   * sent isn't repeated for a while; a failure is reported once, so asking
   * again tries again.
   */
  async requestRestore(
    command: Extract<LiveCommand, { type: "restore" }>,
  ): Promise<RestoreAsk> {
    const key = `restore:${command.photoId}`;
    const now = Date.now();
    const earlier = await this.ctx.storage.get<RestoreRequest>(key);
    if (earlier?.failed) {
      await this.ctx.storage.delete(key);
      return { state: "failed", message: earlier.failed };
    }
    if (!this.#socket(now)) return { state: "offline" };
    if (earlier && now - earlier.at < RESTORE_RETRY_MS) {
      return { state: "fetching" };
    }
    await this.#pruneRestores(now);
    if (!this.#send(command)) return { state: "offline" };
    await this.ctx.storage.put<RestoreRequest>(key, { at: now, failed: null });
    return { state: "fetching" };
  }

  /** The original arrived: forget the request. */
  async restoreDone(photoId: string): Promise<void> {
    await this.ctx.storage.delete(`restore:${photoId}`);
  }

  async #pruneRestores(now: number) {
    const requests = await this.ctx.storage.list<RestoreRequest>({
      prefix: "restore:",
    });
    const old = [...requests]
      .filter(([, r]) => now - r.at > 24 * 60 * 60 * 1000)
      .map(([key]) => key);
    if (old.length > 0) await this.ctx.storage.delete(old);
  }

  #send(command: LiveCommand): boolean {
    const ws = this.#socket();
    if (!ws) return false;
    try {
      ws.send(JSON.stringify(command));
      return true;
    } catch {
      return false;
    }
  }

  override async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer,
  ) {
    if (typeof message !== "string") return;
    let parsed;
    try {
      parsed = LiveReport.safeParse(JSON.parse(message));
    } catch {
      return;
    }
    if (!parsed.success) return;
    const report = parsed.data;
    if (report.type === "syncing") {
      const attachment = ws.deserializeAttachment() as Attachment;
      ws.serializeAttachment({ ...attachment, syncing: report.syncing });
    } else {
      const key = `restore:${report.photoId}`;
      await this.ctx.storage.put<RestoreRequest>(key, {
        at: Date.now(),
        failed: report.message,
      });
    }
  }

  override async webSocketClose(ws: WebSocket) {
    await this.ctx.storage.put("lastSeen", Date.now());
    try {
      ws.close(1000, "Closed.");
    } catch {
      // already closed
    }
  }

  override async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }
}
