import { useCallback, useEffect, useRef, useState } from "react";
import { GalleryPage, type GalleryPhoto } from "@memoria/shared";
import { changeAlbumPhotos, updateAlbum } from "../lib/client/albums.ts";
import AlbumPicker from "./AlbumPicker.tsx";
import Viewer from "./Viewer.tsx";

const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long" });

/** Photos grouped under month headings, in the order given (newest first). */
function byMonth(photos: GalleryPhoto[]) {
  const groups: {
    key: string;
    month: string;
    year: number;
    items: { photo: GalleryPhoto; index: number }[];
  }[] = [];
  photos.forEach((photo, index) => {
    const date = new Date(photo.date);
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    const group = groups.at(-1);
    if (group?.key === key) group.items.push({ photo, index });
    else {
      groups.push({
        key,
        month: monthFormat.format(date),
        year: date.getFullYear(),
        items: [{ photo, index }],
      });
    }
  });
  return groups;
}

interface Props {
  /** Show only this album's photos, with album actions instead of "Add to album". */
  albumId?: string;
  /** Photos from around this date in earlier years, shown above the grid. */
  memories?: GalleryPhoto[];
}

export default function Gallery({ albumId, memories = [] }: Props) {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [picking, setPicking] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{
    list: "all" | "memories";
    index: number;
  } | null>(null);
  const loadingRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(async () => {
    if (loadingRef.current || done) return;
    loadingRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams();
      if (cursor) query.set("cursor", cursor);
      if (albumId) query.set("album", albumId);
      const response = await fetch(`/api/photos?${query}`);
      if (response.status === 401) {
        window.location.href = "/sign-in";
        return;
      }
      if (!response.ok) throw new Error(response.statusText);
      const page = GalleryPage.parse(await response.json());
      setPhotos((all) => [...all, ...page.photos]);
      setCursor(page.nextCursor);
      setDone(page.nextCursor === null);
    } catch {
      setError("Couldn't load photos. Check your connection.");
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [cursor, done, albumId]);

  // Load the first page, then the next whenever the bottom comes into view.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || done || error) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: "1200px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMore, done, error]);

  // The back button closes the viewer.
  useEffect(() => {
    const onPop = () => setOpen(null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function openViewer(index: number, list: "all" | "memories" = "all") {
    history.pushState({ viewer: true }, "");
    setOpen({ list, index });
  }
  function closeViewer() {
    if (history.state?.viewer) history.back();
    else setOpen(null);
  }

  function toggle(id: string) {
    setSelected((all) => {
      const next = new Set(all);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }
  function flash(message: string) {
    setToast(message);
    setTimeout(() => setToast(null), 4000);
  }

  async function removeFromAlbum() {
    if (!albumId) return;
    const ids = [...selected];
    try {
      const removed = await changeAlbumPhotos(albumId, "remove", ids);
      setPhotos((all) => all.filter((p) => !selected.has(p.id)));
      // Lets the album header update its photo count.
      window.dispatchEvent(
        new CustomEvent("memoria:album-removed", { detail: removed }),
      );
      stopSelecting();
      flash(
        `Removed ${removed} photo${removed === 1 ? "" : "s"} from the album. They're still in Photos.`,
      );
    } catch {
      flash("Couldn't remove the photos. Try again.");
    }
  }

  async function setCover() {
    if (!albumId || selected.size !== 1) return;
    try {
      await updateAlbum(albumId, { coverPhotoId: [...selected][0]! });
      stopSelecting();
      flash("Album cover updated.");
    } catch {
      flash("Couldn't set the cover. Try again.");
    }
  }

  const viewing = open?.list === "memories" ? memories : photos;

  if (done && photos.length === 0) {
    return albumId ? (
      <div className="mt-16 text-center">
        <p className="font-serif text-xl">Nothing in this album yet.</p>
        <p className="mt-2 text-sm text-fg-muted">
          In Photos, tap Select, choose photos, then Add to album.
        </p>
        <a
          href="/"
          className="mt-4 inline-block rounded-xl bg-accent px-5 py-3 font-semibold text-on-accent"
        >
          Go to Photos
        </a>
      </div>
    ) : (
      <div className="mt-16 text-center">
        <p className="font-serif text-xl">The first photos go here.</p>
        <p className="mt-2 text-sm text-fg-muted">
          Add some from your phone and everyone will see them.
        </p>
        <a
          href="/upload"
          className="mt-4 inline-block rounded-xl bg-accent px-5 py-3 font-semibold text-on-accent"
        >
          Upload photos
        </a>
      </div>
    );
  }

  return (
    <>
      {memories.length > 0 && !albumId && (
        <Memories
          photos={memories}
          onOpen={(index) => openViewer(index, "memories")}
        />
      )}
      <div className="mt-4 flex items-center justify-end gap-4 px-1 text-sm">
        {selecting ? (
          <>
            <span className="mr-auto text-fg-muted" aria-live="polite">
              {selected.size === 0
                ? "Tap photos to select them"
                : `${selected.size} selected`}
            </span>
            <button
              type="button"
              onClick={stopSelecting}
              className="font-medium"
            >
              Done
            </button>
          </>
        ) : (
          photos.length > 0 && (
            <button
              type="button"
              onClick={() => setSelecting(true)}
              className="font-medium text-accent"
            >
              Select
            </button>
          )
        )}
      </div>
      {byMonth(photos).map((group) => (
        <section key={group.key} className="mt-4 first:mt-0">
          <h2 className="sticky top-0 z-10 bg-canvas/90 px-1 pt-3 pb-2 backdrop-blur">
            <span className="font-serif text-lg font-medium">
              {group.month}
            </span>{" "}
            <span className="text-sm text-fg-muted">{group.year}</span>
          </h2>
          <ul className="grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-6">
            {group.items.map(({ photo, index }) => (
              <li key={photo.id} className="relative">
                <button
                  type="button"
                  onClick={() =>
                    selecting ? toggle(photo.id) : openViewer(index)
                  }
                  className="block aspect-square w-full overflow-hidden rounded-[3px] bg-line"
                  aria-label={
                    selecting
                      ? `Select ${photo.originalName}`
                      : `Open ${photo.originalName}`
                  }
                  aria-pressed={selecting ? selected.has(photo.id) : undefined}
                >
                  {photo.hasThumb ? (
                    <img
                      src={`/api/photos/${photo.id}/thumb`}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover"
                    />
                  ) : (
                    <span
                      className="flex size-full items-center justify-center text-fg-muted/60"
                      title={photo.originalName}
                    >
                      <PhotoGlyph />
                    </span>
                  )}
                </button>
                {selecting && (
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-white ${
                      selected.has(photo.id) ? "bg-accent" : "bg-black/20"
                    }`}
                  >
                    {selected.has(photo.id) ? "✓" : ""}
                  </span>
                )}
                {selecting && selected.has(photo.id) && (
                  <span className="pointer-events-none absolute inset-0 rounded-[3px] bg-white/25 ring-2 ring-accent ring-inset" />
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}

      <div ref={sentinelRef} className="h-px" />
      {loading && (
        <p className="py-6 text-center text-sm text-fg-muted">Loading…</p>
      )}
      {error && (
        <p className="py-6 text-center text-sm">
          {error}{" "}
          <button
            type="button"
            onClick={() => void loadMore()}
            className="font-medium text-accent"
          >
            Try again
          </button>
        </p>
      )}

      {selecting && selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
          <div className="mx-auto flex max-w-5xl justify-center gap-6 text-sm font-medium">
            {albumId ? (
              <>
                {selected.size === 1 && (
                  <button type="button" onClick={() => void setCover()}>
                    Set as cover
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void removeFromAlbum()}
                  className="text-accent"
                >
                  Remove from album
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setPicking(true)}
                className="text-accent"
              >
                Add to album
              </button>
            )}
          </div>
        </div>
      )}

      {picking && (
        <AlbumPicker
          photoIds={[...selected]}
          onDone={(message) => {
            stopSelecting();
            flash(message);
          }}
          onClose={() => setPicking(false)}
        />
      )}

      {toast && (
        <p
          role="status"
          className="fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-sm rounded-lg bg-fg px-4 py-3 text-center text-sm text-canvas shadow-lg sm:bottom-8"
        >
          {toast}
        </p>
      )}

      {open !== null && viewing[open.index] && (
        <Viewer
          photos={viewing}
          index={open.index}
          onIndex={(index) => {
            setOpen({ list: open.list, index });
            if (open.list === "all" && index >= photos.length - 3 && !done) {
              void loadMore();
            }
          }}
          onClose={closeViewer}
        />
      )}
    </>
  );
}

function PhotoGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-7"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
      <path d="M3.5 16l4.5-4.5 4 4 2.5-2.5 6 6" />
      <circle cx="15.5" cy="9.5" r="1.5" />
    </svg>
  );
}

/** "This week, years ago": a row of small prints above the grid. */
function Memories({
  photos,
  onOpen,
}: {
  photos: GalleryPhoto[];
  onOpen: (index: number) => void;
}) {
  const thisYear = new Date().getFullYear();
  const yearsAgo = (photo: GalleryPhoto) => {
    const n = thisYear - new Date(photo.date).getFullYear();
    return n === 1 ? "A year ago" : `${n} years ago`;
  };
  return (
    <section className="mt-6" aria-labelledby="memories-heading">
      <h2 id="memories-heading" className="px-1 font-serif text-lg font-medium">
        On this day
      </h2>
      <ul className="-mx-2 mt-1 flex snap-x gap-4 overflow-x-auto px-3 pt-3 pb-4 sm:mx-0 sm:px-1">
        {photos.map((photo, index) => (
          <li
            key={photo.id}
            className="shrink-0 snap-start"
            style={{ rotate: `${index % 2 === 0 ? -1.2 : 1}deg` }}
          >
            <button
              type="button"
              onClick={() => onOpen(index)}
              className="block w-32 print sm:w-36"
              aria-label={`Open a photo from ${yearsAgo(photo).toLowerCase()}`}
            >
              <img
                src={`/api/photos/${photo.id}/thumb`}
                alt=""
                loading="lazy"
                decoding="async"
                className="aspect-square w-full rounded-[2px] object-cover"
              />
              <span className="block pt-1.5 pb-0.5 text-center text-xs text-fg-muted">
                {yearsAgo(photo)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
