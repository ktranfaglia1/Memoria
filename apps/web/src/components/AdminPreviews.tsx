import { useState } from "react";
import { addDerivatives } from "../lib/client/derivatives.ts";
import { report } from "../lib/client/report.ts";
import { restoreOriginal } from "../lib/client/restore.ts";

interface Missing {
  id: string;
  originalName: string;
  /** False when the original is only on the home PC. */
  inCloud: boolean;
}

type State =
  | { phase: "idle" }
  | { phase: "running"; done: number; total: number; fetching: boolean }
  | { phase: "finished"; made: number; failed: number }
  | { phase: "asleep" };

/**
 * Makes thumbnails and previews for photos that have none, in this browser,
 * from their originals (photos uploaded before the gallery existed, or whose
 * preview failed). Originals only on the home PC are asked for over its live
 * connection first; they leave the cloud again a day later. HEIC originals
 * need Safari.
 */
export default function AdminPreviews({ missing }: { missing: number }) {
  const [state, setState] = useState<State>({ phase: "idle" });

  async function run() {
    const response = await fetch("/api/admin/missing-previews");
    if (!response.ok) return;
    const { photos } = (await response.json()) as { photos: Missing[] };
    let made = 0;
    let failed = 0;
    const signal = new AbortController().signal;
    setState({
      phase: "running",
      done: 0,
      total: photos.length,
      fetching: false,
    });
    for (const [i, photo] of photos.entries()) {
      try {
        if (!photo.inCloud) {
          setState({
            phase: "running",
            done: i,
            total: photos.length,
            fetching: true,
          });
          const outcome = await restoreOriginal(photo.id, signal, () => {});
          if (outcome.state === "offline") {
            setState({ phase: "asleep" });
            return;
          }
          if (outcome.state === "failed") {
            throw new Error(`home PC: ${outcome.message}`);
          }
        }
        const original = await fetch(`/api/photos/${photo.id}/original`);
        if (!original.ok) throw new Error(`original: ${original.status}`);
        await addDerivatives(photo.id, await original.blob());
        made++;
      } catch (error) {
        failed++;
        report({
          kind: "preview_failed",
          photoId: photo.id,
          message: `admin backfill: ${error instanceof Error ? error.message : "failed"}`,
        });
      }
      setState({
        phase: "running",
        done: i + 1,
        total: photos.length,
        fetching: false,
      });
    }
    setState({ phase: "finished", made, failed });
  }

  if (state.phase === "running") {
    return (
      <span className="text-sm" aria-live="polite">
        Making previews… {state.done} of {state.total}
        {state.fetching ? " (getting the original from the home PC)" : ""}. Keep
        this page open.
      </span>
    );
  }
  if (state.phase === "finished") {
    return (
      <span className="text-sm" aria-live="polite">
        Made {state.made} preview{state.made === 1 ? "" : "s"}{" "}
        {state.failed > 0 && `, ${state.failed} failed (see Upload problems)`}.
      </span>
    );
  }
  if (state.phase === "asleep") {
    return (
      <span className="text-sm" aria-live="polite">
        Some originals are only on the home PC, which isn&apos;t connected. Wake
        it or start its agent, then{" "}
        <button
          type="button"
          onClick={() => void run()}
          className="font-medium text-accent"
        >
          try again
        </button>
        .
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => void run()}
      className="hit-area text-left text-sm font-medium text-accent"
    >
      Make {missing} missing preview{missing === 1 ? "" : "s"}
    </button>
  );
}
