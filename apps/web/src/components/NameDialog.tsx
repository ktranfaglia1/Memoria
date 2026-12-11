import { useEffect, useRef, useState } from "react";

interface Props {
  title: string;
  initial?: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<void>;
  onClose: () => void;
}

/** A small modal asking for an album name. */
export default function NameDialog({
  title,
  initial = "",
  submitLabel,
  onSubmit,
  onClose,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto w-[min(24rem,calc(100%-2rem))] rounded-xl border border-line bg-surface p-5 text-fg backdrop:bg-black/50"
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const trimmed = name.trim();
          if (!trimmed) return;
          setBusy(true);
          setError(null);
          try {
            await onSubmit(trimmed);
            ref.current?.close();
          } catch (e) {
            setError(e instanceof Error ? e.message : "Something went wrong.");
            setBusy(false);
          }
        }}
      >
        <h2 className="font-serif text-xl font-medium">{title}</h2>
        <label className="mt-4 block text-sm">
          <span className="sr-only">Album name</span>
          <input
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder="Album name"
            className="w-full rounded-lg border border-line bg-canvas px-3 py-2"
          />
        </label>
        {error && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-3 text-sm">
          <button
            type="button"
            onClick={() => ref.current?.close()}
            className="px-3 py-2"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="rounded-lg bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-60"
          >
            {submitLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
