/**
 * The agent's live mode: keeps one outgoing WebSocket open to the site, so
 * the site shows the home PC as online, can ask for a sync now, and can ask
 * for an original that is only on the drive. Syncs on every (re)connection,
 * which covers startup and waking from sleep. Nothing on the PC listens for
 * incoming connections.
 *
 *   node src/live.ts   runs until stopped
 */
import { setTimeout as sleep } from "node:timers/promises";
import {
  LIVE_PING,
  LIVE_PONG,
  LiveCommand,
  PING_INTERVAL_MS,
  type LiveReport,
} from "@memoria/shared";
import { HttpAgentApi } from "./api.ts";
import { restoreOriginal, type RestoreCommand } from "./restore.ts";
import { agentConfig, log, runSync } from "./run.ts";

/** How often the connection is checked (pings still go every 30 s). */
const TICK_MS = 5_000;

/** Waits between reconnection attempts, growing while the site is unreachable. */
const RECONNECT_DELAYS_MS = [2_000, 5_000, 15_000, 30_000, 60_000, 300_000];

const config = agentConfig();
const api = new HttpAgentApi(config.apiUrl, config.token);

let socket: WebSocket | null = null;

function report(message: LiveReport) {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

// Sync passes: one at a time; a request during a pass runs one more after it.
let syncing = false;
let syncAgain = false;

async function syncNow() {
  if (syncing) {
    syncAgain = true;
    return;
  }
  syncing = true;
  try {
    do {
      syncAgain = false;
      report({ type: "syncing", syncing: true });
      try {
        await runSync(config, api);
      } catch (error) {
        log(`sync error: ${(error as Error).message}`);
      }
    } while (syncAgain);
  } finally {
    syncing = false;
    report({ type: "syncing", syncing: false });
  }
}

// Restores: one at a time, in the order asked; repeats are dropped.
const restores: RestoreCommand[] = [];
let restoring = false;

async function restoreNext() {
  if (restoring) return;
  restoring = true;
  try {
    for (let next = restores[0]; next; next = restores[0]) {
      try {
        await restoreOriginal(api, config.libraryDir, next, log);
      } catch (error) {
        const message = (error as Error).message;
        log(`couldn't restore ${next.drivePath}: ${message}`);
        report({
          type: "restoreFailed",
          photoId: next.photoId,
          message: message.slice(0, 500),
        });
      }
      restores.shift();
    }
  } finally {
    restoring = false;
  }
}

function onCommand(data: unknown) {
  if (typeof data !== "string") return;
  let parsed;
  try {
    parsed = LiveCommand.safeParse(JSON.parse(data));
  } catch {
    return;
  }
  if (!parsed.success) return;
  const command = parsed.data;
  if (command.type === "sync") {
    log("sync requested from the site");
    void syncNow();
  } else if (!restores.some((r) => r.photoId === command.photoId)) {
    log(`original requested: ${command.drivePath}`);
    restores.push(command);
    void restoreNext();
  }
}

/** Connects once; resolves when the connection closes or goes quiet. */
function connect(): Promise<boolean> {
  return new Promise((resolve) => {
    let opened = false;
    let lastPong = Date.now();
    const ws = new WebSocket(api.liveUrl(), {
      headers: { Authorization: api.authorization },
    });
    socket = ws;
    // A sleeping PC's connection dies silently. Waking shows up as a jump in
    // the clock between ticks, so reconnect (and sync) straight away; missing
    // pongs catch any other dead connection.
    let lastTick = Date.now();
    let lastPing = 0;
    const pinger = setInterval(() => {
      const now = Date.now();
      const woke = now - lastTick > TICK_MS * 4;
      lastTick = now;
      if (woke || now - lastPong > PING_INTERVAL_MS * 2.5) {
        log(
          woke
            ? "woke from sleep; reconnecting"
            : "connection went quiet; reconnecting",
        );
        ws.close();
        finish();
        return;
      }
      if (
        ws.readyState === WebSocket.OPEN &&
        now - lastPing >= PING_INTERVAL_MS
      ) {
        lastPing = now;
        ws.send(LIVE_PING);
      }
    }, TICK_MS);

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearInterval(pinger);
      if (socket === ws) socket = null;
      resolve(opened);
    };
    ws.addEventListener("open", () => {
      opened = true;
      lastPong = Date.now();
      lastPing = Date.now();
      log(`connected to ${config.apiUrl}`);
      ws.send(LIVE_PING);
      if (syncing) report({ type: "syncing", syncing: true });
      void syncNow();
    });
    ws.addEventListener("message", (event) => {
      lastPong = Date.now();
      if (event.data !== LIVE_PONG) onCommand(event.data);
    });
    ws.addEventListener("close", (event) => {
      if (opened) log(`disconnected (${event.code} ${event.reason})`.trim());
      finish();
    });
    ws.addEventListener("error", () => {
      // "close" follows with the details.
    });
  });
}

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    stopping = true;
    socket?.close(1000, "Agent stopping.");
    process.exit(0);
  });
}

log(`live mode: API ${config.apiUrl}, library ${config.libraryDir}`);
for (let failures = 0; !stopping;) {
  const wasOpen = await connect();
  failures = wasOpen ? 0 : failures + 1;
  const delay =
    RECONNECT_DELAYS_MS[Math.min(failures, RECONNECT_DELAYS_MS.length - 1)]!;
  if (failures === 1) log("can't reach the site; will keep trying");
  await sleep(delay);
}
