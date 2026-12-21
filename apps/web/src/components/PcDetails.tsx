import { useEffect, useState } from "react";
import type { PcStatus } from "@memoria/shared";
import { describePc, savePhotosNow } from "../lib/client/pc-status.ts";
import { ago } from "../lib/client/when.ts";
import Badge from "./Badge.tsx";
import StatusDot from "./StatusDot.tsx";

/** "Now", kept roughly current so "2 min ago" doesn't go stale. */
function useNow(initial: number) {
  const [now, setNow] = useState(initial);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Photos and videos alike. */
const items = (n: number) =>
  `${n.toLocaleString("en-US")} item${n === 1 ? "" : "s"}`;

/**
 * The home PC in a few lines: on or asleep (and since when), how many items
 * are waiting to be saved on it, and Save now when it can.
 */
export default function PcDetails({
  status,
  renderedAt,
  sample = false,
}: {
  status: PcStatus;
  /** The server's clock when the page was made, for the first render. */
  renderedAt: number;
  /** The demo's made-up PC. */
  sample?: boolean;
}) {
  const now = useNow(renderedAt);
  const pc = describePc(status, (time) => ago(time, now));
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const { waiting } = status;

  async function save() {
    setAsking(true);
    setNote(null);
    const result = await savePhotosNow();
    if (result === "asleep") {
      setNote("The home PC just went to sleep. Try again later.");
    } else if (result === "failed") {
      setNote("Couldn't reach Memoria. Check your connection and try again.");
    }
    setAsking(false);
  }

  return (
    <div className="text-sm" aria-live="polite">
      <div className="flex items-center gap-2">
        <StatusDot tone={pc.tone} pulse={pc.tone === "accent"} />
        <p className="font-medium text-fg">{pc.headline}</p>
      </div>
      {pc.since && <p className="mt-0.5 pl-4 text-fg-muted">{pc.since}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {waiting > 0 ? (
          <Badge tone={pc.tone === "accent" ? "accent" : "warn"}>
            {items(waiting)} waiting
          </Badge>
        ) : (
          <Badge tone="ok">All saved</Badge>
        )}
      </div>
      <p className="mt-2 text-fg-muted">
        {waiting === 0
          ? "Everything is saved on the home PC."
          : pc.tone === "accent"
            ? `Copying ${waiting === 1 ? "it" : "them"} to the home PC now.`
            : `${waiting === 1 ? "It's" : "They're"} safe in the cloud until the home PC saves ${waiting === 1 ? "it" : "them"}${status.online ? "" : ", next time it's on"}.`}
      </p>

      {sample && (
        <p className="mt-2 border-t border-line pt-2 text-xs text-fg-muted">
          Simulated in the demo. In the real Memoria, this shows the family's
          home PC, live.
        </p>
      )}
      {pc.canSave && !sample && (
        <button
          type="button"
          onClick={() => void save()}
          disabled={asking}
          className="mt-3 rounded-lg bg-accent px-3 py-1.5 font-semibold text-on-accent disabled:opacity-60"
        >
          Save {waiting === 1 ? "it" : "them"} now
        </button>
      )}
      {note && (
        <p role="alert" className="mt-2 text-danger">
          {note}
        </p>
      )}
    </div>
  );
}
