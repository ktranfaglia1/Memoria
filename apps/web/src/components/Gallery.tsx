import { useCallback, useEffect, useRef, useState } from "react";
import { GalleryPage, type GalleryPhoto } from "@memoria/shared";
import { changeAlbumPhotos, updateAlbum } from "../lib/client/albums.ts";
import AlbumPicker from "./AlbumPicker.tsx";
import Viewer from "./Viewer.tsx";

const monthFormat = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
});

/** Photos grouped under month headings, in the order given (newest first). */
function byMonth(photos: GalleryPhoto[]) {
  const groups: {
    label: string;
    items: { photo: GalleryPhoto; index: number }[];
  }[] = [];
  photos.forEach((photo, index) => {
    const label = monthFormat.format(photo.date);
    const group = groups.at(-1);
    if (group?.label === label) group.items.push({ photo, index });
    else groups.push({ label, items: [{ photo, index }] });
  });
  return groups;
}

interface Props {
  /** Show only this album's photos, with album actions instead of "Add to album". */
  albumId?: string;
}

export default function Gallery({ albumId }: Props) {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [picking, setPicking] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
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

  function openViewer(index: number) {
    history.pushState({ viewer: true }, "");
    setOpen(index);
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

  if (done && photos.length === 0) {
    return albumId ? (
      <div className="mt-16 text-center">
        <p className="text-lg">This album is empty.</p>
        <p className="mt-2 text-sm text-fg-muted">
          In Photos, tap Select, choose photos, then Add to album.
        </p>
        <a
          href="/"
          className="mt-4 inline-block rounded-xl bg-accent px-5 py-3 font-semibold text-canvas"
        >
          Go to Photos
        </a>
      </div>
    ) : (
      <div className="mt-16 text-center">
        <p className="text-lg">No photos yet.</p>
        <a
          href="/upload"
          className="mt-4 inline-block rounded-xl bg-accent px-5 py-3 font-semibold text-canvas"
        >
          Upload photos
        </a>
      </div>
    );
  }

  return (
    <>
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
        <section key={group.label} className="mt-6 first:mt-2">
          <h2 className="sticky top-0 z-10 bg-canvas/90 px-1 py-2 text-sm font-semibold backdrop-blur">
            {group.label}
          </h2>
          <ul className="grid grid-cols-3 gap-0.5 sm:grid-cols-4 md:grid-cols-6">
            {group.items.map(({ photo, index }) => (
              <li key={photo.id} className="relative">
                <button
                  type="button"
                  onClick={() =>
                    selecting ? toggle(photo.id) : openViewer(index)
                  }
                  className="block aspect-square w-full overflow-hidden bg-line"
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
                    <span className="flex size-full items-center justify-center p-1 text-center text-[10px] break-all text-fg-muted">
                      {photo.originalName}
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
                  <span className="pointer-events-none absolute inset-0 bg-white/25" />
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
          className="fixed inset-x-4 bottom-20 z-50 mx-auto max-w-sm rounded-lg bg-fg px-4 py-3 text-center text-sm text-canvas shadow-lg"
        >
          {toast}
        </p>
      )}

      {open !== null && photos[open] && (
        <Viewer
          photos={photos}
          index={open}
          onIndex={(index) => {
            setOpen(index);
            if (index >= photos.length - 3 && !done) void loadMore();
          }}
          onClose={closeViewer}
        />
      )}
    </>
  );
}
