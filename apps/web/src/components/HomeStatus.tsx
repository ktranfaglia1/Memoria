import { useEffect, useRef, useState } from "react";
import type { PcStatus } from "@memoria/shared";
import { pcStatus, syncNow } from "../lib/client/restore.ts";

interface Props {
  initial: PcStatus;
  /** When the PC was last heard from ("Tuesday 9:14 PM", "Nov 27"). */
  lastSaved: string | null;
  className?: string;
}

/** How often to check while the page is open, and while a sync runs. */
const IDLE_POLL_MS = 20_000;
const BUSY_POLL_MS = 3_000;

/**
 * Where the photos stand with the home computer: how many are waiting,
 * whether it's on, and (when it is) a button to save them now.
 */
export default function HomeStatus({
  initial,
  lastSaved,
  className = "border-line mt-10 border-t pt-5",
}: Props) {
  const [status, setStatus] = useState(initial);
  const [asked, setAsked] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const busyUntil = useRef(0);
  const checkSoon = useRef<() => void>(() => {});

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const tick = async () => {
      if (document.visibilityState === "visible") {
        try {
          const next = await pcStatus();
          if (!stopped) setStatus(next);
        } catch {
          // keep the last known state
        }
      }
      if (stopped) return;
      const busy = Date.now() < busyUntil.current;
      timer = setTimeout(tick, busy ? BUSY_POLL_MS : IDLE_POLL_MS);
    };
    timer = setTimeout(tick, IDLE_POLL_MS);
    checkSoon.current = () => {
      clearTimeout(timer);
      timer = setTimeout(tick, BUSY_POLL_MS);
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  async function saveNow() {
    setAsked(true);
    setNote(null);
    try {
      const sent = await syncNow();
      if (!sent) {
        setStatus((s) => ({ ...s, online: false, syncing: false }));
        setNote("The home computer just went to sleep. Try again later.");
        setAsked(false);
        return;
      }
      setStatus((s) => ({ ...s, syncing: true }));
      busyUntil.current = Date.now() + 2 * 60 * 1000;
      checkSoon.current();
    } catch {
      setNote("Couldn't reach Memoria. Try again.");
    }
    setAsked(false);
  }

  const { waiting, online, syncing } = status;
  const photos = `${waiting} photo${waiting === 1 ? "" : "s"}`;
  const summary =
    waiting > 0
      ? `${photos} ${waiting === 1 ? "is" : "are"} waiting to be saved on the home computer. ${waiting === 1 ? "It's" : "They're"} safe here until then.`
      : "Every photo is saved on the home computer.";

  return (
    <div className={`flex gap-3 text-sm text-fg-muted ${className}`}>
      <svg
        viewBox="0 0 24 24"
        className="mt-0.5 size-5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 11.5 12 5l8 6.5" />
        <path d="M6 10v8.5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V10" />
        {online && (
          // A lit window while the computer is on.
          <rect
            x="10"
            y="12"
            width="4"
            height="4"
            rx="0.5"
            className="fill-accent stroke-accent"
          />
        )}
      </svg>
      <div aria-live="polite">
        <p>{summary}</p>
        <p className="mt-1">
          {online ? (
            syncing && waiting > 0 ? (
              `The home computer is on and saving ${waiting === 1 ? "it" : "them"} now.`
            ) : (
              <>
                The home computer is on.
                {waiting > 0 && !syncing && (
                  <>
                    {" "}
                    <button
                      type="button"
                      onClick={() => void saveNow()}
                      disabled={asked}
                      className="font-medium text-accent underline underline-offset-2 disabled:opacity-60"
                    >
                      Save {waiting === 1 ? "it" : "them"} now
                    </button>
                  </>
                )}
              </>
            )
          ) : (
            <>
              The home computer is asleep
              {lastSaved ? `; last on ${lastSaved}` : ""}.
            </>
          )}
        </p>
        {note && <p className="mt-1">{note}</p>}
      </div>
    </div>
  );
}
