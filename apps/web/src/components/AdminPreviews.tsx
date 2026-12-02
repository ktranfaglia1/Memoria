import { useState } from "react";
import { addDerivatives } from "../lib/client/derivatives.ts";
import { report } from "../lib/client/report.ts";

interface Missing {
  id: string;
  originalName: string;
}

/**
 * Makes thumbnails and previews for photos that have none, in this browser,
 * from their cloud originals (photos uploaded before the gallery existed, or
 * whose preview failed). HEIC originals need Safari.
 */
export default function AdminPreviews({ missing }: { missing: number }) {
  const [state, setState] = useState<
    | { phase: "idle" }
    | { phase: "running"; done: number; total: number }
    | { phase: "finished"; made: number; failed: number; unavailable: number }
  >({ phase: "idle" });

  async function run() {
    const response = await fetch("/api/admin/missing-previews");
    if (!response.ok) return;
    const { photos } = (await response.json()) as { photos: Missing[] };
    let made = 0;
    let failed = 0;
    setState({ phase: "running", done: 0, total: photos.length });
    for (const [i, photo] of photos.entries()) {
      try {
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
      setState({ phase: "running", done: i + 1, total: photos.length });
    }
    setState({
      phase: "finished",
      made,
      failed,
      unavailable: Math.max(0, missing - photos.length),
    });
  }

  if (state.phase === "running") {
    return (
      <span className="text-sm" aria-live="polite">
        Making previews… {state.done} of {state.total}. Keep this page open.
      </span>
    );
  }
  if (state.phase === "finished") {
    return (
      <span className="text-sm" aria-live="polite">
        Made {state.made}
        {state.failed > 0 && `, ${state.failed} failed (see Upload problems)`}
        {state.unavailable > 0 &&
          `; ${state.unavailable} have no cloud original left`}
        .
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => void run()}
      className="text-sm font-medium text-accent"
    >
      Make {missing} missing preview{missing === 1 ? "" : "s"}
    </button>
  );
}
