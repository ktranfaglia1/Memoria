import { useEffect, useRef, useState } from "react";
import { isVideoType } from "@memoria/shared";
import type { GalleryPhoto } from "@memoria/shared";
import CommentsSheet from "./CommentsSheet.tsx";
import Heart from "./Heart.tsx";

interface Props {
  photos: GalleryPhoto[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  onFavorite: (photo: GalleryPhoto, favorite: boolean) => void;
  onCommentCount: (photo: GalleryPhoto, count: number) => void;
  canDelete: (photo: GalleryPhoto) => boolean;
  onDelete: (photo: GalleryPhoto) => void;
}

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeStyle: "short",
});

/** Types every browser can show directly (HEIC only works in Safari). */
const DISPLAYABLE = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

/** The best image available without the home PC. */
function imageUrl(photo: GalleryPhoto): string | null {
  if (photo.hasPreview) return `/api/photos/${photo.id}/preview`;
  if (photo.originalInCloud && DISPLAYABLE.has(photo.contentType)) {
    return `/api/photos/${photo.id}/original`;
  }
  if (photo.hasThumb) return `/api/photos/${photo.id}/thumb`;
  return null;
}

/** Full-screen photo viewer: swipe or arrow keys to move, swipe down or Esc to close. */
export default function Viewer({
  photos,
  index,
  onIndex,
  onClose,
  onFavorite,
  onCommentCount,
  canDelete,
  onDelete,
}: Props) {
  const photo = photos[index]!;
  const [loaded, setLoaded] = useState(false);
  const [showInfo, setShowInfo] = useState(true);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const [commenting, setCommenting] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const infoRef = useRef<HTMLDivElement>(null);
  const [infoHeight, setInfoHeight] = useState(0);
  const isVideo = isVideoType(photo.contentType);

  const prev = () => index > 0 && onIndex(index - 1);
  const next = () => index < photos.length - 1 && onIndex(index + 1);

  useEffect(() => {
    setLoaded(false);
    setVideoFailed(false);
  }, [photo.id]);

  // Videos sit above the info panel, so it doesn't cover their controls.
  useEffect(() => {
    const panel = infoRef.current;
    if (!panel) {
      setInfoHeight(0);
      return;
    }
    const observer = new ResizeObserver(() =>
      setInfoHeight(panel.offsetHeight),
    );
    observer.observe(panel);
    return () => observer.disconnect();
  }, [showInfo]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // With comments open, keys belong to the comment box; Esc closes it.
      if (commenting) {
        if (event.key === "Escape") setCommenting(false);
        return;
      }
      if (event.key === "ArrowLeft") prev();
      else if (event.key === "ArrowRight") next();
      else if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  });

  // Fetch the neighbours' previews ahead of time, so swiping feels instant.
  useEffect(() => {
    for (const neighbour of [photos[index - 1], photos[index + 1]]) {
      const url = neighbour && imageUrl(neighbour);
      if (url) new Image().src = url;
    }
  }, [photos, index]);

  const url = imageUrl(photo);
  const date = `${photo.dateIsTaken ? "" : "Uploaded "}${dateFormat.format(photo.date)}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={photo.originalName}
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
      style={{ touchAction: "none" }}
      onPointerDown={(event) => {
        start.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerMove={(event) => {
        if (!start.current) return;
        setDrag({
          x: event.clientX - start.current.x,
          y: Math.max(0, event.clientY - start.current.y),
        });
      }}
      onPointerUp={() => {
        if (!start.current) return;
        const { x, y } = drag;
        start.current = null;
        setDrag({ x: 0, y: 0 });
        if (y > 100 && y > Math.abs(x)) onClose();
        else if (x < -50) next();
        else if (x > 50) prev();
        else if (Math.abs(x) < 8 && y < 8) setShowInfo((v) => !v);
      }}
      onPointerCancel={() => {
        start.current = null;
        setDrag({ x: 0, y: 0 });
      }}
    >
      <div className="relative min-h-0 flex-1">
        {isVideo && photo.originalInCloud && !videoFailed ? (
          // Family videos come without caption files.
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video
            key={photo.id}
            src={`/api/photos/${photo.id}/original`}
            poster={url ?? undefined}
            controls
            playsInline
            preload="metadata"
            onError={() => setVideoFailed(true)}
            // Taps and drags on the video belong to its controls.
            onPointerDown={(e) => e.stopPropagation()}
            onPointerMove={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            className="absolute inset-x-0 top-0 size-full object-contain"
            style={{ height: `calc(100% - ${showInfo ? infoHeight : 0}px)` }}
          />
        ) : url ? (
          <>
            {photo.hasThumb && !loaded && (
              <img
                src={`/api/photos/${photo.id}/thumb`}
                alt=""
                className="absolute inset-0 size-full object-contain blur-sm"
              />
            )}
            <img
              key={photo.id}
              src={url}
              alt={photo.originalName}
              draggable={false}
              onLoad={() => setLoaded(true)}
              className="absolute inset-0 size-full object-contain transition-opacity select-none"
              style={{
                opacity: loaded ? 1 : 0,
                transform: `translate(${drag.x}px, ${drag.y}px)`,
              }}
            />
            {isVideo && (
              <p className="absolute inset-x-6 top-1/2 -translate-y-1/2 rounded-xl bg-black/60 p-4 text-center text-sm">
                {videoFailed
                  ? "This browser can't play this video. Use Download to watch it."
                  : "This video is on the home PC, so it can't play here right now."}
              </p>
            )}
          </>
        ) : (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/70">
            No preview yet. The admin page can make one while the original is
            still in the cloud.
          </p>
        )}
      </div>

      {showInfo && (
        <>
          <div className="absolute inset-x-0 top-0 flex justify-between bg-gradient-to-b from-black/70 to-transparent p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={onClose}
              className="rounded-full px-3 py-1.5 text-sm font-medium hover:bg-white/10"
            >
              Close
            </button>
            <span className="self-center text-xs text-white/70">
              {index + 1} of {photos.length}
            </span>
          </div>

          <div
            ref={infoRef}
            className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <p className="font-serif text-lg font-medium">{date}</p>
              <div className="flex shrink-0 items-center gap-3">
                <button
                  type="button"
                  onClick={() => setCommenting(true)}
                  aria-label={
                    photo.commentCount === 0
                      ? "Comments"
                      : `${photo.commentCount} comment${photo.commentCount === 1 ? "" : "s"}`
                  }
                  className="-m-2 flex items-center gap-1 rounded-full p-2 text-white"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="size-7"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 18.5V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H8.5L5 18.5Z" />
                  </svg>
                  {photo.commentCount > 0 && (
                    <span className="text-sm font-semibold tabular-nums">
                      {photo.commentCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onFavorite(photo, !photo.favorite)}
                  aria-pressed={photo.favorite}
                  aria-label={
                    photo.favorite
                      ? "Remove from favorites"
                      : "Add to favorites"
                  }
                  className={`-m-2 rounded-full p-2 transition-transform active:scale-90 ${
                    photo.favorite ? "text-heart" : "text-white"
                  }`}
                >
                  <Heart filled={photo.favorite} className="size-7" />
                </button>
              </div>
            </div>
            <p className="text-white/70">
              {photo.uploadedBy ? `Added by ${photo.uploadedBy}` : ""}
              {photo.onDrive
                ? " · saved on the home drive"
                : " · waiting for the home PC"}
            </p>
            <div className="mt-3 flex gap-4">
              {photo.originalInCloud ? (
                <>
                  <a
                    href={`/api/photos/${photo.id}/original`}
                    target="_blank"
                    rel="noopener"
                    className="font-medium underline underline-offset-2"
                  >
                    View original
                  </a>
                  <a
                    href={`/api/photos/${photo.id}/original?download`}
                    className="font-medium underline underline-offset-2"
                  >
                    Download
                  </a>
                </>
              ) : (
                <span className="text-white/70">
                  The original is on the home PC.
                </span>
              )}
              {canDelete(photo) && (
                <button
                  type="button"
                  onClick={() => onDelete(photo)}
                  className="ml-auto font-medium text-white/80 underline underline-offset-2"
                >
                  Delete
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            aria-label="Previous photo"
            disabled={index === 0}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={prev}
            className="absolute top-1/2 left-2 hidden -translate-y-1/2 rounded-full bg-black/40 px-3 py-2 text-xl disabled:opacity-0 sm:block"
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Next photo"
            disabled={index === photos.length - 1}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={next}
            className="absolute top-1/2 right-2 hidden -translate-y-1/2 rounded-full bg-black/40 px-3 py-2 text-xl disabled:opacity-0 sm:block"
          >
            ›
          </button>
        </>
      )}
      {commenting && (
        <CommentsSheet
          photoId={photo.id}
          onClose={() => setCommenting(false)}
          onCount={(count) => onCommentCount(photo, count)}
        />
      )}
    </div>
  );
}
