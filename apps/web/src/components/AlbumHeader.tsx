import { useEffect, useRef, useState } from "react";
import type { Album } from "@memoria/shared";
import { deleteAlbum, updateAlbum } from "../lib/client/albums.ts";
import { confirmDialog, showToast } from "../lib/client/dialogs.ts";
import { countMedia, type splitMedia } from "../lib/counts.ts";
import NameDialog from "./NameDialog.tsx";
import { ToolIcon, toolClass } from "./Tool.tsx";

/**
 * An album's name and count, with Slideshow and Select beside it, and Rename
 * and Delete tucked into a ⋯ menu.
 */
export default function AlbumHeader({ album }: { album: Album }) {
  const [name, setName] = useState(album.name);
  const [renaming, setRenaming] = useState(false);
  const [count, setCount] = useState({
    photos: album.photoCount - album.videoCount,
    videos: album.videoCount,
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // The menu closes on a tap elsewhere, or Esc.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // The gallery below reports photos removed from this album.
  useEffect(() => {
    const onRemoved = (event: Event) => {
      const gone = (event as CustomEvent<ReturnType<typeof splitMedia>>).detail;
      setCount((was) => ({
        photos: Math.max(0, was.photos - gone.photos),
        videos: Math.max(0, was.videos - gone.videos),
      }));
    };
    window.addEventListener("memoria:album-removed", onRemoved);
    return () => window.removeEventListener("memoria:album-removed", onRemoved);
  }, []);

  async function remove() {
    if (
      !(await confirmDialog({
        title: `Delete the album "${name}"?`,
        message: "Its photos stay in Photos; only the album goes.",
        confirmLabel: "Delete album",
        danger: true,
      }))
    ) {
      return;
    }
    try {
      await deleteAlbum(album.id);
      window.location.href = "/albums";
    } catch {
      showToast("Couldn't delete the album. Try again.", { tone: "error" });
    }
  }

  return (
    <div className="mt-7 px-1">
      <a
        href="/albums"
        className="hit-area text-sm text-fg-muted hover:text-fg"
      >
        ‹ Albums
      </a>
      <div className="mt-1 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-serif text-3xl font-medium break-words">
            {name}
          </h1>
          <p className="text-sm text-fg-muted">
            {countMedia(count.photos, count.videos)}
          </p>
        </div>
        <div className="mt-1.5 flex shrink-0 items-center gap-1 text-sm sm:gap-2">
          {count.photos + count.videos > 0 && (
            <>
              <a
                href={`/slideshow?album=${album.id}`}
                className={toolClass}
                title="Slideshow"
              >
                <ToolIcon>
                  <rect x="3.5" y="5" width="17" height="12" rx="2" />
                  <path d="m10.5 8.5 4 2.5-4 2.5Z" />
                  <path d="M8.5 20h7" />
                </ToolIcon>
                <span className="max-sm:sr-only">Slideshow</span>
              </a>
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(new CustomEvent("memoria:select"))
                }
                className={toolClass}
                title="Select"
              >
                <ToolIcon>
                  <circle cx="12" cy="12" r="8.5" />
                  <path d="m8.5 12.5 2.5 2.5 4.5-5" />
                </ToolIcon>
                <span className="max-sm:sr-only">Select</span>
              </button>
            </>
          )}
          {!album.sample && (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Album options"
                className={`${toolClass} text-fg-muted`}
              >
                <ToolIcon>
                  <circle cx="6" cy="12" r="1.2" fill="currentColor" />
                  <circle cx="12" cy="12" r="1.2" fill="currentColor" />
                  <circle cx="18" cy="12" r="1.2" fill="currentColor" />
                </ToolIcon>
              </button>
              {menuOpen && (
                <div
                  role="menu"
                  className="absolute top-full right-0 z-40 mt-2 w-48 rounded-xl border border-line bg-surface py-1 text-sm shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setRenaming(true);
                    }}
                    className="w-full px-4 py-2.5 text-left hover:bg-canvas"
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      void remove();
                    }}
                    className="w-full border-t border-line px-4 py-2.5 text-left text-danger hover:bg-canvas"
                  >
                    Delete album
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {renaming && (
        <NameDialog
          title="Rename album"
          initial={name}
          submitLabel="Save"
          onSubmit={async (newName) => {
            const updated = await updateAlbum(album.id, { name: newName });
            setName(updated.name);
          }}
          onClose={() => setRenaming(false)}
        />
      )}
    </div>
  );
}
