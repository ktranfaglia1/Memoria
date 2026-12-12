import { useState } from "react";
import { TRASH_DAYS, derivativeUrl, type TrashedPhoto } from "@memoria/shared";
import { changeTrash } from "../lib/client/trash.ts";
import { confirmDialog } from "../lib/client/dialogs.ts";
import { tileGrid } from "../lib/client/layout.ts";
import EmptyArt from "./Doodle.tsx";

const DAY = 24 * 60 * 60 * 1000;

function daysLeft(photo: TrashedPhoto, now = Date.now()): string {
  const days = Math.ceil((photo.purgeAt - now) / DAY);
  if (days <= 0) return "Soon";
  return days === 1 ? "1 day" : `${days} days`;
}

/** Recently deleted: select photos to restore, or (admins) remove them now. */
export default function RecentlyDeleted({
  items: initialItems,
  isAdmin,
  demo = false,
}: {
  items: TrashedPhoto[];
  isAdmin: boolean;
  /** The demo puts deleted photos back within the hour. */
  demo?: boolean;
}) {
  const left = (photo: TrashedPhoto) => (demo ? "Back soon" : daysLeft(photo));
  const [items, setItems] = useState(initialItems);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  function toggle(id: string) {
    setSelected((all) => {
      const next = new Set(all);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function act(action: "restore" | "purge") {
    const ids = [...selected];
    const n = ids.length;
    const what = n === 1 ? "this photo" : `${n} photos`;
    if (
      action === "purge" &&
      !(await confirmDialog({
        title: `Remove ${what} for good?`,
        message: `${n === 1 ? "It" : "They"} can't be restored. Originals already on the home PC are moved to its "Removed from Memoria" folder, not deleted.`,
        confirmLabel: "Remove for good",
        danger: true,
      }))
    ) {
      return;
    }
    setBusy(true);
    try {
      await changeTrash(action, ids);
      setItems((all) => all.filter((p) => !selected.has(p.id)));
      setSelected(new Set());
      setMessage(
        action === "restore"
          ? `Restored ${what}. ${n === 1 ? "It's" : "They're"} back in Photos.`
          : `Removed ${what} for good.`,
      );
    } catch {
      setMessage("That didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (items.length === 0) {
    return (
      <div className="mt-14 text-center">
        {message && <p className="mb-6 text-sm">{message}</p>}
        <EmptyArt kind="trash" />
        <p className="mt-4 font-serif text-xl">Nothing here.</p>
        <p className="mx-auto mt-2 max-w-xs text-sm text-fg-muted">
          {demo
            ? "Deleted photos wait here, and in the demo they come back by themselves within the hour."
            : `Deleted photos wait here for ${TRASH_DAYS} days, in case you change your mind.`}
        </p>
      </div>
    );
  }

  return (
    <>
      <p className="mt-1 text-sm text-fg-muted">
        {demo
          ? "In the demo, deleted photos come back by themselves within the hour."
          : `Photos are removed for good ${TRASH_DAYS} days after they're deleted.`}{" "}
        Tap photos to choose them.
      </p>
      {message && (
        <p role="status" className="mt-3 text-sm">
          {message}
        </p>
      )}
      <ul className={`mt-4 max-sm:-mx-2 ${tileGrid}`}>
        {items.map((photo) => {
          const isSelected = selected.has(photo.id);
          return (
            <li key={photo.id} className="relative">
              <button
                type="button"
                onClick={() => toggle(photo.id)}
                aria-pressed={isSelected}
                aria-label={`${photo.originalName}, deleted${photo.deletedBy ? ` by ${photo.deletedBy}` : ""}, ${demo ? "back within the hour" : `${daysLeft(photo)} left`}`}
                className="block aspect-square w-full overflow-hidden rounded-[3px] bg-line"
              >
                {photo.hasThumb && (
                  <img
                    src={derivativeUrl("thumb", photo.id, photo.rotation)}
                    data-develop=""
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="size-full object-cover opacity-80"
                  />
                )}
              </button>
              <span className="pointer-events-none absolute inset-x-0 bottom-0 rounded-b-[3px] bg-gradient-to-t from-black/60 to-transparent px-1.5 pt-4 pb-1 text-[0.6875rem] font-medium text-white">
                {left(photo)}
              </span>
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-white ${
                  isSelected ? "bg-accent" : "bg-black/20"
                }`}
              >
                {isSelected ? "✓" : ""}
              </span>
              {isSelected && (
                <span className="pointer-events-none absolute inset-0 rounded-[3px] ring-2 ring-accent ring-inset" />
              )}
            </li>
          );
        })}
      </ul>

      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-center gap-6 text-sm font-medium">
            <span className="text-fg-muted">{selected.size} selected</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void act("restore")}
              className="text-accent disabled:opacity-50"
            >
              Restore
            </button>
            {isAdmin && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void act("purge")}
                className="text-danger disabled:opacity-50"
              >
                Remove now
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
