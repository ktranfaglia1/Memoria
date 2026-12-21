import { useEffect, useRef, useState } from "react";
import { fromFields, toFields, type DateChange } from "../lib/client/dates.ts";

const long = new Intl.DateTimeFormat("en-US", { dateStyle: "long" });
const DAY = 24 * 60 * 60 * 1000;

/**
 * Corrects when photos were taken. Several at once either keep the time
 * between them (a camera whose clock was wrong) or all get one date (a pile
 * of scans).
 */
export default function DateDialog({
  photos,
  fixed,
  onSave,
  onClose,
}: {
  photos: { date: number }[];
  /** Some of them were corrected before, so can go back. */
  fixed: boolean;
  /** Resolves once saved; false if it didn't work. */
  onSave: (change: DateChange) => Promise<boolean>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const earliest = photos.reduce((min, p) => Math.min(min, p.date), Infinity);
  const newest = photos.reduce((max, p) => Math.max(max, p.date), -Infinity);
  const [fields, setFields] = useState(() => toFields(earliest));
  const [together, setTogether] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const many = photos.length > 1;

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  async function save(change: DateChange) {
    setSaving(true);
    setError(null);
    if (await onSave(change)) return;
    setSaving(false);
    setError("Couldn't save the date. Check your connection and try again.");
  }

  function submit() {
    const time = fromFields(fields.day, fields.clock);
    if (time === null || time < new Date(1800, 0, 1).getTime())
      return setError("That isn't a date. Check the year.");
    const shift = time - earliest;
    const moving = many && together;
    if ((moving ? newest + shift : time) > Date.now() + DAY)
      return setError(
        moving
          ? "That would put some of them in the future."
          : "That's in the future. Check the year.",
      );
    if (moving && shift === 0) return onClose();
    void save(
      moving ? { to: "shift", by: shift } : { to: "date", takenAt: time },
    );
  }

  const choice = (value: boolean, title: string, text: string) => {
    const id = value ? "date-together" : "date-same";
    return (
      <div className="flex items-start gap-2.5 py-1.5">
        <input
          type="radio"
          name="how"
          id={id}
          aria-describedby={`${id}-text`}
          checked={together === value}
          onChange={() => setTogether(value)}
          className="mt-1"
        />
        <div>
          <label htmlFor={id} className="font-medium">
            {title}
          </label>
          <p id={`${id}-text`} className="text-fg-muted">
            {text}
          </p>
        </div>
      </div>
    );
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="date-title"
      onClose={onClose}
      className="m-auto w-[min(25rem,calc(100%-2rem))] rounded-xl border border-line bg-surface p-5 text-fg backdrop:bg-black/50"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <h2 id="date-title" className="font-serif text-xl font-medium">
          {many
            ? `When were these ${photos.length.toLocaleString("en-US")} taken?`
            : "When was this taken?"}
        </h2>
        {many && (
          <fieldset className="mt-3 text-sm">
            <legend className="sr-only">How to change them</legend>
            {choice(
              true,
              "Keep the time between them",
              "For a camera whose clock was wrong. Set the earliest one; the rest move with it.",
            )}
            {choice(
              false,
              "Give them all one date",
              "For scans of old photos from the same day.",
            )}
          </fieldset>
        )}
        {many && together && (
          <p className="mt-2 text-sm text-fg-muted">
            The earliest is dated {long.format(earliest)}. It was really taken:
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <label className="min-w-40 flex-1 text-sm">
            <span className="text-fg-muted">Date</span>
            <input
              type="date"
              required
              min="1800-01-01"
              value={fields.day}
              onChange={(event) =>
                setFields({ ...fields, day: event.target.value })
              }
              className="mt-1 block w-full min-w-0 rounded-lg border border-line bg-canvas px-3 py-2 text-base"
            />
          </label>
          <label className="min-w-38 flex-1 text-sm sm:flex-none">
            <span className="text-fg-muted">Time</span>
            <input
              type="time"
              value={fields.clock}
              onChange={(event) =>
                setFields({ ...fields, clock: event.target.value })
              }
              className="mt-1 block w-full min-w-0 rounded-lg border border-line bg-canvas px-3 py-2 text-base"
            />
          </label>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        )}
        <p className="mt-3 text-xs text-fg-muted">
          Changes the date in Memoria for everyone. The original file stays as
          it is.
        </p>
        {fixed && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void save({ to: "file" })}
            className="hit-area mt-3 text-sm font-medium text-accent disabled:opacity-60"
          >
            Use the date in the file{many ? "s" : ""}
          </button>
        )}
        <div className="mt-5 flex justify-end gap-3 text-sm">
          <button
            type="button"
            disabled={saving}
            onClick={() => ref.current?.close()}
            className="rounded-lg px-3 py-2"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
