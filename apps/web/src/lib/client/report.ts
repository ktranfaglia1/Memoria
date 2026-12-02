import { MAX_CLIENT_EVENTS, type ClientEvent } from "@memoria/shared";

/**
 * Automatic problem reports. Events are queued in localStorage first, so a
 * report made while the connection is down is sent the next time it works
 * (or the next time the page opens).
 */
const STORAGE_KEY = "memoria.pendingReports";
const MAX_QUEUED = 100;

let memoryQueue: ClientEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let flushing = false;

function load(): ClientEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ClientEvent[]) : memoryQueue;
  } catch {
    return memoryQueue;
  }
}

function save(queue: ClientEvent[]): void {
  memoryQueue = queue.slice(-MAX_QUEUED);
  try {
    if (memoryQueue.length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryQueue));
  } catch {
    // Private browsing or storage full: the in-memory queue still works.
  }
}

export function report(event: Omit<ClientEvent, "at" | "online">): void {
  save([...load(), { ...event, at: Date.now(), online: navigator.onLine }]);
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => void flushReports(), 2000);
}

/** Sends queued reports. Safe to call at any time; failures keep them queued. */
export async function flushReports(): Promise<void> {
  if (flushing || !navigator.onLine) return;
  flushing = true;
  try {
    for (;;) {
      const queue = load();
      if (queue.length === 0) return;
      const batch = queue.slice(0, MAX_CLIENT_EVENTS);
      const response = await fetch("/api/client-events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ events: batch }),
        keepalive: true,
      });
      // 400: something in the batch is invalid and never will be; drop it.
      if (!response.ok && response.status !== 400) return;
      save(load().slice(batch.length));
    }
  } catch {
    // Offline or the server is unreachable: try again later.
  } finally {
    flushing = false;
  }
}
