import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { TRASH_DAYS, derivativeUrl, type TrashedPhoto } from "@memoria/shared";
import { changeTrash } from "../lib/client/trash.ts";
import { confirmDialog } from "../lib/client/dialogs.ts";
import { useDragSelect, withRange } from "../lib/client/drag-select.ts";
import { tileGrid } from "../lib/client/layout.ts";
import { theseItems } from "../lib/counts.ts";
import EmptyArt from "./Doodle.tsx";
import SelectBar, {
  SelectMark,
  selectedFrame,
  selectedPhoto,
} from "./SelectBar.tsx";

const DAY = 24 * 60 * 60 * 1000;

function daysLeft(photo: TrashedPhoto, now = Date.now()): string {
  const days = Math.ceil((photo.purgeAt - now) / DAY);
  if (days <= 0) return "Soon";
  return days === 1 ? "1 day" : `${days} days`;
}

/** Recently deleted: select photos to restore, or (admins) remove permanently. */
export default function RecentlyDeleted({
  items: initialItems,
  isAdmin,
  demo = false,
}: {
  items: TrashedPhoto[];
  isAdmin: boolean;
  /** The demo puts deleted photos back when it resets overnight. */
  demo?: boolean;
}) {
  const left = (photo: TrashedPhoto) =>
    demo ? "Back overnight" : daysLeft(photo);
  const [items, setItems] = useState(initialItems);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const gridRef = useRef<HTMLDivElement>(null);
  const lastToggled = useRef<string | null>(null);
  const order = useMemo(() => items.map((photo) => photo.id), [items]);
  useDragSelect({
    container: gridRef,
    order,
    selecting: true,
    selected,
    onSelect: setSelected,
  });
  const allSelected = selected.size > 0 && selected.size === items.length;

  /** A tap switches one photo; Shift-click, everything since the last one. */
  function toggle(id: string, event: MouseEvent) {
    const from = event.shiftKey ? lastToggled.current : null;
    setSelected(withRange(selected, order, from ?? id, id, !selected.has(id)));
    lastToggled.current = id;
  }

  // Esc lets go of the selection; Ctrl/⌘+A takes everything.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (event.key === "Escape") setSelected(new Set());
      else if (event.key === "a" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setSelected(new Set(order));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [order]);

  async function act(action: "restore" | "purge") {
    const ids = [...selected];
    const n = ids.length;
    const what = theseItems(items.filter((p) => selected.has(p.id)));
    if (
      action === "purge" &&
      !(await confirmDialog({
        title: `Permanently remove ${what}?`,
        message: `${n === 1 ? "It" : "They"} can't be restored. Originals already on the home PC are moved to its “Removed from Memoria” folder, not deleted.`,
        confirmLabel: "Remove permanently",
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
          : `Permanently removed ${what}.`,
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
            ? "Photos you delete wait here. Other guests still see them, and they come back when the demo resets overnight."
            : `Deleted photos wait here for ${TRASH_DAYS} days, in case you change your mind.`}
        </p>
      </div>
    );
  }

  return (
    <div ref={gridRef} className={selected.size > 0 ? "pb-20" : undefined}>
      <p className="mt-1 text-sm text-fg-muted">
        {demo
          ? "Only you see these as deleted. They come back by themselves when the demo resets overnight."
          : `Photos are permanently removed ${TRASH_DAYS} days after they're deleted.`}{" "}
        Tap photos to choose them, or drag across several.{" "}
        {selected.size === 0 && (
          <button
            type="button"
            onClick={() => setSelected(new Set(order))}
            className="hit-area font-medium text-accent"
          >
            Select all
          </button>
        )}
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
            <li
              key={photo.id}
              data-tile={photo.id}
              className={`relative touch-pan-y rounded-[4px] transition-colors select-none [-webkit-touch-callout:none] ${
                isSelected ? selectedFrame : ""
              }`}
            >
              <button
                type="button"
                onClick={(event) => toggle(photo.id, event)}
                aria-pressed={isSelected}
                aria-label={`${photo.originalName}, deleted${photo.deletedBy ? ` by ${photo.deletedBy}` : ""}, ${demo ? "back overnight" : `${daysLeft(photo)} left`}`}
                className={`relative block aspect-square w-full overflow-hidden rounded-[3px] bg-line transition-transform duration-150 ${
                  isSelected ? selectedPhoto : ""
                }`}
              >
                {photo.hasThumb && (
                  <img
                    src={derivativeUrl("thumb", photo.id, photo.rotation)}
                    data-develop=""
                    alt=""
                    draggable={false}
                    loading="lazy"
                    decoding="async"
                    className="size-full object-cover"
                  />
                )}
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-1.5 pt-4 pb-1 text-left text-[0.6875rem] font-medium text-white">
                  {left(photo)}
                </span>
              </button>
              <SelectMark on={isSelected} />
            </li>
          );
        })}
      </ul>

      {selected.size > 0 && (
        <SelectBar
          count={selected.size}
          allSelected={allSelected}
          onAll={() => setSelected(allSelected ? new Set() : new Set(order))}
          onClose={() => setSelected(new Set())}
          busy={busy}
          actions={[
            {
              label: "Restore",
              icon: (
                <>
                  <path d="M5 12a7 7 0 1 0 2.05-4.95" />
                  <path d="M4.5 4.5v3.5H8" />
                </>
              ),
              onClick: () => void act("restore"),
            },
            ...(isAdmin
              ? [
                  {
                    label: "Remove permanently",
                    short: "Remove",
                    icon: (
                      <path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l.8 11.2a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.5 7M10 11l4 5M14 11l-4 5" />
                    ),
                    danger: true,
                    onClick: () => void act("purge"),
                  },
                ]
              : []),
          ]}
        />
      )}
    </div>
  );
}
