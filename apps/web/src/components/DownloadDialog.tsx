import { useEffect, useRef, useState } from "react";
import { showToast } from "../lib/client/dialogs.ts";
import {
  downloadFiles,
  gather,
  leftOut,
  sharesFiles,
  type Gathered,
} from "../lib/client/save-many.ts";
import { countItems, nameItems, type Item } from "../lib/counts.ts";
import { shareFiles } from "../lib/client/save-photo.ts";

const asItems = (files: File[]): Item[] =>
  files.map((file) => ({ contentType: file.type }));

/**
 * Gets several photos' originals and saves them: a .zip on a computer, the
 * share sheet (Save to Photos) on an iPhone, which needs a tap of its own
 * once they're here.
 */
export default function DownloadDialog({
  photos,
  onClose,
}: {
  photos: ({ id: string; date: number } & Item)[];
  /** `saved` is false if it was cancelled, or there was nothing to save. */
  onClose: (saved: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [progress, setProgress] = useState({ done: 0, pc: false });
  const [ready, setReady] = useState<Gathered | null>(null);
  const saved = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    ref.current?.showModal();
    void (async () => {
      try {
        const got = await gather(photos, controller.signal, (done, pc) =>
          setProgress({ done, pc }),
        );
        if (got.files.length === 0 || sharesFiles(got.files))
          return setReady(got);
        await downloadFiles(got.files);
        if (controller.signal.aborted) return;
        showToast(
          [
            `${nameItems(asItems(got.files))} downloaded${got.files.length === 1 ? "" : " as a .zip"}.`,
            leftOut(got),
          ]
            .filter(Boolean)
            .join(" "),
        );
        saved.current = true;
        ref.current?.close();
      } catch {
        if (controller.signal.aborted) return;
        setReady({ files: [], pcOff: 0, tooMany: 0, failed: photos.length });
      }
    })();
    return () => controller.abort();
    // The photos are the ones it was opened with.
  }, []);

  async function share() {
    const result = await shareFiles(ready!.files);
    if (result === "again") return; // Wants another tap.
    if (result === "failed") await downloadFiles(ready!.files);
    saved.current = true;
    ref.current?.close();
  }

  const n = ready?.files.length ?? 0;
  const missing = ready && leftOut(ready);
  return (
    <dialog
      ref={ref}
      aria-labelledby="download-title"
      onClose={() => onClose(saved.current)}
      className="m-auto w-[min(24rem,calc(100%-2rem))] rounded-xl border border-line bg-surface p-5 text-fg backdrop:bg-black/50"
    >
      <h2 id="download-title" className="font-serif text-xl font-medium">
        {!ready
          ? `Getting ${countItems(photos)}…`
          : n === 0
            ? "Nothing to download"
            : n === 1
              ? `Your ${nameItems(asItems(ready.files)).toLowerCase()} is ready`
              : `Your ${countItems(asItems(ready.files))} are ready`}
      </h2>
      {!ready && (
        <>
          <progress
            max={photos.length}
            value={progress.done}
            aria-label="Fetched"
            className="mt-4 h-2 w-full accent-accent"
          />
          <p className="mt-2 text-sm text-fg-muted" aria-live="polite">
            {progress.done} of {photos.length}
            {progress.pc &&
              ". Some are only on the home PC, which is sending them; this can take a few minutes."}
          </p>
        </>
      )}
      {missing && <p className="mt-2 text-sm text-fg-muted">{missing}</p>}
      <div className="mt-5 flex justify-end gap-3 text-sm">
        <button
          type="button"
          onClick={() => ref.current?.close()}
          className="rounded-lg px-3 py-2"
        >
          {ready && n === 0 ? "Close" : "Cancel"}
        </button>
        {n > 0 && (
          <button
            type="button"
            onClick={() => void share()}
            className="rounded-lg bg-accent px-4 py-2 font-semibold text-on-accent"
          >
            Save {n === 1 ? "it" : "them"}
          </button>
        )}
      </div>
    </dialog>
  );
}
