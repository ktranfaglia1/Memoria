import { z } from "./zod.ts";
import { PhotoId, Sha256Hex } from "./photos.ts";

/**
 * The live connection between the home PC agent and the site. The agent keeps
 * one outgoing WebSocket open to /api/agent/live (a Durable Object holds the
 * other end), so the site knows exactly when the PC is on, and can ask it to
 * sync now or to bring back an original that is only on its drive. Nothing on
 * the PC accepts incoming connections.
 */

/** Sent by the agent every PING_INTERVAL_MS; answered with "pong". */
export const LIVE_PING = "ping";
export const LIVE_PONG = "pong";
export const PING_INTERVAL_MS = 30_000;

/** Originals brought back from the PC are removed from the cloud after this. */
export const RESTORE_HOURS = 24;

/** Messages from the site to the agent. */
export const LiveCommand = z.discriminatedUnion("type", [
  /** Run a sync pass now (the agent ignores it if one is already running). */
  z.object({ type: z.literal("sync") }),
  /** Upload this original from the drive for a day. */
  z.object({
    type: z.literal("restore"),
    photoId: PhotoId,
    drivePath: z.string().min(1).max(500),
    sha256: Sha256Hex,
    size: z.int().positive(),
  }),
]);
export type LiveCommand = z.infer<typeof LiveCommand>;

/** Messages from the agent to the site. */
export const LiveReport = z.discriminatedUnion("type", [
  z.object({ type: z.literal("syncing"), syncing: z.boolean() }),
  z.object({
    type: z.literal("restoreFailed"),
    photoId: PhotoId,
    message: z.string().max(500),
  }),
]);
export type LiveReport = z.infer<typeof LiveReport>;

/** The live connection's state, as the Durable Object knows it. */
export const PcConnection = z.object({
  online: z.boolean(),
  syncing: z.boolean(),
  /** While online: connected since. Otherwise: last seen (null if never). */
  since: z.int().nullable(),
});
export type PcConnection = z.infer<typeof PcConnection>;

/** GET /api/pc */
export const PcStatus = PcConnection.extend({
  /** Photos in the cloud waiting to be saved on the PC. */
  waiting: z.int(),
});
export type PcStatus = z.infer<typeof PcStatus>;

/** POST /api/pc/sync */
export const SyncNowResponse = z.object({ sent: z.boolean() });
export type SyncNowResponse = z.infer<typeof SyncNowResponse>;

/**
 * POST /api/photos/<id>/restore: asks the PC for the original, or reports on
 * a request already made. Called again every few seconds until it settles.
 */
export const RestoreResponse = z.object({
  state: z.enum(["ready", "fetching", "offline", "failed"]),
  message: z.string().optional(),
});
export type RestoreResponse = z.infer<typeof RestoreResponse>;
