import { useEffect, useSyncExternalStore } from "react";
import type { PcStatus } from "@memoria/shared";
import { pcStatus, syncNow } from "./restore.ts";

/**
 * One shared view of the home PC for every part of the page (the header
 * pill, the status card): a single poller, and only while something on the
 * page wants live updates and the tab is visible.
 */

const IDLE_POLL_MS = 20_000;
const BUSY_POLL_MS = 3_000;
/** After Save now: check often for this long. */
const BUSY_FOR_MS = 2 * 60_000;

let current: PcStatus | null = null;
const listeners = new Set<() => void>();
let live = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let busyUntil = 0;
let watchingVisibility = false;

function set(next: PcStatus) {
  current = next;
  for (const listener of listeners) listener();
}

async function refresh() {
  try {
    set(await pcStatus());
  } catch {
    // Keep the last known state.
  }
}

function schedule(delay?: number) {
  clearTimeout(timer);
  // Save now keeps checking for a while, even after its panel is closed.
  if (live === 0 && Date.now() >= busyUntil) return;
  const wait = delay ?? (Date.now() < busyUntil ? BUSY_POLL_MS : IDLE_POLL_MS);
  timer = setTimeout(async () => {
    if (document.visibilityState === "visible") await refresh();
    if (current?.waiting === 0) busyUntil = 0;
    schedule();
  }, wait);
}

function watchVisibility() {
  if (watchingVisibility) return;
  watchingVisibility = true;
  // Coming back to the tab: one fresh look, then carry on polling if wanted.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || listeners.size === 0) return;
    void refresh().then(() => schedule());
  });
}

/**
 * The PC's state, starting from what the server rendered. `liveUpdates`:
 * keep it fresh while this component is on screen (otherwise it refreshes
 * only when the tab comes back into view, or when another part asks).
 */
export function usePcStatus(
  initial: PcStatus,
  liveUpdates: boolean,
  /** False: never ask the server (the demo's made-up PC). */
  enabled = true,
): PcStatus {
  current ??= initial;
  const status = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current ?? initial,
    () => initial,
  );

  useEffect(() => {
    if (!enabled) return;
    watchVisibility();
    if (!liveUpdates) return;
    live += 1;
    if (live === 1) schedule(); // first live watcher starts the clock
    return () => {
      live -= 1;
      if (live === 0) schedule(); // stops, unless photos are being saved
    };
  }, [liveUpdates, enabled]);

  return status;
}

/** Fetch now (e.g. when a panel opens). */
export function refreshPcStatus() {
  void refresh().then(() => schedule());
}

export type SaveResult = "sent" | "asleep" | "failed";

/** Asks the PC to save waiting photos now, and watches closely for a while. */
export async function savePhotosNow(): Promise<SaveResult> {
  try {
    const sent = await syncNow();
    if (!current) return sent ? "sent" : "asleep";
    if (!sent) {
      set({ ...current, online: false, syncing: false });
      return "asleep";
    }
    set({ ...current, syncing: true });
    busyUntil = Date.now() + BUSY_FOR_MS;
    schedule(BUSY_POLL_MS);
    return "sent";
  } catch {
    return "failed";
  }
}

export type PcTone = "ok" | "accent" | "neutral";

export interface PcSummary {
  tone: PcTone;
  /** Short, for the header pill: "PC on", "Saving", "PC asleep". */
  short: string;
  /** A sentence's worth: "The home PC is on". */
  headline: string;
  /** "Connected 2 hr ago", "Last on 3 days ago", or null if never seen. */
  since: string | null;
  /** Saving is possible right now. */
  canSave: boolean;
}

/** How to show the PC's state; `ago` formats a past time. */
export function describePc(
  { online, syncing, since, waiting }: PcStatus,
  ago: (time: number) => string,
): PcSummary {
  if (online && syncing && waiting > 0) {
    return {
      tone: "accent",
      short: "Saving",
      headline: "Saving to the home PC",
      since: since === null ? null : `Connected ${ago(since)}`,
      canSave: false,
    };
  }
  if (online) {
    return {
      tone: "ok",
      short: "PC on",
      headline: "The home PC is on",
      since: since === null ? null : `Connected ${ago(since)}`,
      canSave: waiting > 0 && !syncing,
    };
  }
  return {
    tone: "neutral",
    short: "PC asleep",
    headline: "The home PC is asleep",
    since: since === null ? null : `Last on ${ago(since)}`,
    canSave: false,
  };
}
