import { useEffect, useId, useRef, useState } from "react";
import type { PcStatus } from "@memoria/shared";
import {
  describePc,
  refreshPcStatus,
  usePcStatus,
} from "../lib/client/pc-status.ts";
import PcDetails from "./PcDetails.tsx";
import type { PcTone } from "../lib/client/pc-status.ts";

const windowTone: Record<PcTone, string> = {
  ok: "fill-ok stroke-ok",
  accent: "fill-accent stroke-accent animate-pulse motion-reduce:animate-none",
  neutral: "fill-none",
};

/** A little house whose window is lit while the PC is on. */
function House({ tone }: { tone: PcTone }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 11.5 12 5l8 6.5" />
      <path d="M6 10v8.5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V10" />
      <rect
        x="10"
        y="12"
        width="4"
        height="4"
        rx="0.5"
        className={windowTone[tone]}
      />
    </svg>
  );
}

/**
 * The header's home PC indicator: a dot and a word, with the number of
 * photos waiting. Tap for the details and Save now.
 */
export default function PcPill({
  initial,
  renderedAt,
  sample = false,
}: {
  initial: PcStatus;
  renderedAt: number;
  /** The demo: a made-up PC that never asks the server for anything. */
  sample?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // Live updates only while the panel is open; otherwise a fresh look when
  // the tab comes back into view.
  const live = usePcStatus(initial, open, !sample);
  const status = sample ? initial : live;
  const pc = describePc(status, () => "");
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    if (!sample) refreshPcStatus();
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, sample]);

  const { waiting } = status;
  const label = `Home PC: ${pc.short}${waiting > 0 ? `, ${waiting} waiting` : ""}`;

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={label}
        title={label}
        className={`flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-medium whitespace-nowrap sm:px-2.5 ${
          open
            ? "border-fg-muted bg-surface text-fg"
            : "border-line bg-surface/60 text-fg-muted hover:text-fg"
        }`}
      >
        <House tone={pc.tone} />
        {/* Large text on a phone: the house alone, so the header fits. */}
        <span className="@max-[14rem]:hidden">{pc.short}</span>
        {waiting > 0 && (
          <span
            className={`rounded-full px-1.5 text-[0.6875rem] leading-4 font-semibold ${
              pc.tone === "accent"
                ? "bg-accent-soft text-accent"
                : "bg-warn-soft text-warn"
            }`}
          >
            {waiting > 999 ? "999+" : waiting}
          </span>
        )}
      </button>
      {open && (
        <div
          id={panelId}
          role="region"
          aria-label="Home PC"
          className="fixed inset-x-4 top-16 z-40 rounded-xl border border-line bg-surface p-4 shadow-lg sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-72"
        >
          <PcDetails status={status} renderedAt={renderedAt} sample={sample} />
        </div>
      )}
    </div>
  );
}
