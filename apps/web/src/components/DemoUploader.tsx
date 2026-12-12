import { useState } from "react";
import { isVideoType } from "@memoria/shared";
import { makeDemoImages, readTakenAt } from "../lib/client/derivatives.ts";
import { detectType } from "../lib/client/upload.ts";
import Alert from "./Alert.tsx";

interface Row {
  name: string;
  state: "waiting" | "working" | "added" | "failed";
  note?: string;
}

/**
 * Admin → Demo: adds photos to the public demo. Each photo is redrawn here
 * at three sizes as new JPEGs, so nothing of the file's metadata (location,
 * camera, names) leaves this device; only the date it was taken is sent.
 */
export default function DemoUploader({
  originalEdge,
}: {
  originalEdge: number;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(0);
  const set = (i: number, row: Partial<Row>) =>
    setRows((all) => all.map((r, j) => (j === i ? { ...r, ...row } : r)));

  async function add(files: File[]) {
    setBusy(true);
    setRows(files.map((f) => ({ name: f.name, state: "waiting" })));
    let added = 0;
    let failed = 0;
    for (const [i, file] of files.entries()) {
      const type = detectType(file.name, file.type) ?? file.type;
      if (isVideoType(type) || !type.startsWith("image/")) {
        failed += 1;
        set(i, { state: "failed", note: "Only photos can go in the demo" });
        continue;
      }
      set(i, { state: "working" });
      try {
        const [takenAt, images] = await Promise.all([
          readTakenAt(file, type),
          makeDemoImages(file, originalEdge, type),
        ]);
        const form = new FormData();
        form.set("original", images.original, "original.jpg");
        form.set("preview", images.preview, "preview.jpg");
        form.set("thumb", images.thumb, "thumb.jpg");
        form.set("takenAt", String(takenAt ?? file.lastModified));
        const response = await fetch("/api/admin/demo/photos", {
          method: "POST",
          body: form,
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(body?.error ?? `Error ${response.status}`);
        }
        added += 1;
        set(i, { state: "added" });
      } catch (error) {
        failed += 1;
        set(i, {
          state: "failed",
          note:
            error instanceof Error && error.message
              ? error.message
              : "Couldn't add it",
        });
      }
    }
    setBusy(false);
    setAdded(added);
    // Show the new photos in the grid below, unless there are failures to read.
    if (added > 0 && failed === 0) window.location.reload();
  }

  return (
    <div className="mt-4">
      <label
        className={`inline-block cursor-pointer rounded-lg bg-accent px-4 py-2 font-semibold text-on-accent ${busy ? "pointer-events-none opacity-60" : ""}`}
      >
        {busy ? "Adding…" : "Choose photos"}
        <input
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          className="sr-only"
          disabled={busy}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = "";
            if (files.length > 0) void add(files);
          }}
        />
      </label>
      {rows.length > 0 && (
        <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface text-sm">
          {rows.map((row, i) => (
            <li key={i} className="flex justify-between gap-3 px-3 py-2">
              <span className="min-w-0 truncate">{row.name}</span>
              <span
                className={
                  row.state === "failed"
                    ? "text-right text-danger"
                    : row.state === "added"
                      ? "text-ok"
                      : "text-fg-muted"
                }
              >
                {row.state === "waiting"
                  ? "Waiting"
                  : row.state === "working"
                    ? "Adding…"
                    : row.state === "added"
                      ? "Added"
                      : row.note}
              </span>
            </li>
          ))}
        </ul>
      )}
      {rows.some((r) => r.state === "failed") && !busy && (
        <Alert tone="warning" className="mt-3">
          {added > 0 ? (
            <>
              Some photos weren't added; the others are in the demo.{" "}
              <button
                type="button"
                className="font-semibold underline underline-offset-2"
                onClick={() => window.location.reload()}
              >
                Show them
              </button>
            </>
          ) : (
            "No photos were added."
          )}
        </Alert>
      )}
    </div>
  );
}
