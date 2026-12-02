import { useCallback, useEffect, useRef, useState } from "react";
import { GalleryPage, type GalleryPhoto } from "@memoria/shared";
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

export default function Gallery() {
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
      const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const response = await fetch(`/api/photos${query}`);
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
  }, [cursor, done]);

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

  if (done && photos.length === 0) {
    return (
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
      {byMonth(photos).map((group) => (
        <section key={group.label} className="mt-6 first:mt-2">
          <h2 className="sticky top-0 z-10 bg-canvas/90 px-1 py-2 text-sm font-semibold backdrop-blur">
            {group.label}
          </h2>
          <ul className="grid grid-cols-3 gap-0.5 sm:grid-cols-4 md:grid-cols-6">
            {group.items.map(({ photo, index }) => (
              <li key={photo.id}>
                <button
                  type="button"
                  onClick={() => openViewer(index)}
                  className="block aspect-square w-full overflow-hidden bg-line"
                  aria-label={`Open ${photo.originalName}`}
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
