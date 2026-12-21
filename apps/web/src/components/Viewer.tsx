import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { derivativeUrl, isVideoType } from "@memoria/shared";
import type { GalleryPhoto } from "@memoria/shared";
import {
  queueTurn,
  sidewaysFit,
  unsavedTurns,
  type Turned,
} from "../lib/client/rotate.ts";
import { guestQuarters, turnForGuest } from "../lib/client/guest-turns.ts";
import {
  originalFile,
  savesWithShareSheet,
  shareFiles,
} from "../lib/client/save-photo.ts";
import { restoreOriginal } from "../lib/client/restore.ts";
import { showToast } from "../lib/client/dialogs.ts";
import {
  NO_ZOOM,
  panned,
  pinched,
  settled,
  type Stage,
  type Zoom,
} from "../lib/client/zoom.ts";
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
  canRotate: (photo: GalleryPhoto) => boolean;
  /** Opens the box that corrects its date; null if this person can't. */
  onFixDate: ((photo: GalleryPhoto) => void) | null;
  /** Open with its comments showing (from a new comment on Photos). */
  withComments?: boolean;
  onDelete: (photo: GalleryPhoto) => void;
  /** The original came back from the home PC and is in the cloud again. */
  onRestored: (photo: GalleryPhoto) => void;
  /** Turned and saved: its new rotation and preview size. */
  onRotated: (photo: GalleryPhoto, turned: Turned) => void;
  /** The demo: a turn stays in this guest's browser (guest-turns.ts). */
  demo?: boolean;
}

type Restore =
  | { state: "idle" | "asking" | "fetching" | "offline" }
  | { state: "failed"; message: string };

const dayFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "long" });
const timeFormat = new Intl.DateTimeFormat("en-US", { timeStyle: "short" });

/** Types every browser can show directly (HEIC only works in Safari). */
const DISPLAYABLE = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

/** The best image available without the home PC. */
function imageUrl(
  photo: GalleryPhoto,
  rotation = photo.rotation,
): string | null {
  if (photo.hasPreview) {
    return derivativeUrl("preview", photo.id, rotation);
  }
  if (photo.originalInCloud && DISPLAYABLE.has(photo.contentType)) {
    return `/api/photos/${photo.id}/original`;
  }
  if (photo.hasThumb) return derivativeUrl("thumb", photo.id, photo.rotation);
  return null;
}

type Point = { x: number; y: number };

/**
 * Full-screen photo viewer: swipe or arrow keys to move, swipe down or Esc to
 * close, pinch to zoom (then drag to look around).
 */
export default function Viewer({
  photos,
  index,
  onIndex,
  onClose,
  onFavorite,
  onCommentCount,
  canDelete,
  canRotate,
  onFixDate,
  withComments = false,
  onDelete,
  onRestored,
  onRotated,
  demo = false,
}: Props) {
  const photo = photos[index]!;
  const [loaded, setLoaded] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  const [showInfo, setShowInfo] = useState(true);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  // Fingers on the screen, and pinch to zoom (lib/client/zoom.ts).
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const stageRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoomState] = useState<Zoom>(NO_ZOOM);
  const zoomRef = useRef<Zoom>(NO_ZOOM);
  const gesture = useRef<
    | { kind: "pinch"; from: Zoom; start: [Point, Point] }
    | { kind: "pan"; from: Zoom; start: Point; moved: boolean }
    | null
  >(null);
  function setZoom(next: Zoom) {
    zoomRef.current = next;
    setZoomState(next);
  }
  function stage(): Stage {
    const rect = stageRef.current!.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      width: rect.width,
      height: rect.height,
    };
  }
  /** The first two fingers down. */
  function fingers(): [Point, Point] {
    const [a, b] = [...pointers.current.values()];
    return [a!, b!];
  }
  const [commenting, setCommenting] = useState(withComments);
  const [videoFailed, setVideoFailed] = useState(false);
  // Turned here: the same image stays, turned on screen by this many quarters
  // from how it was loaded, while (and after) the new one is saved.
  const [turns, setTurns] = useState<{
    id: string;
    loadedAt: number;
    quarters: number;
  } | null>(null);
  const turned = turns?.id === photo.id ? turns : null;
  const [box, setBox] = useState({ width: 0, height: 0 });
  // iPhone: the original on its way to the share sheet.
  const [saving, setSaving] = useState<"fetching" | File | null>(null);
  const savingPhoto = useRef<AbortController | null>(null);
  const infoRef = useRef<HTMLDivElement>(null);
  const [infoHeight, setInfoHeight] = useState(0);
  const isVideo = isVideoType(photo.contentType);
  const [restore, setRestore] = useState<Restore>({ state: "idle" });
  const restoring = useRef<AbortController | null>(null);
  // Each favorite bursts hearts; a double tap also pops a big one where it landed.
  const [bursts, setBursts] = useState(0);
  const [pop, setPop] = useState<{ x: number; y: number; key: number } | null>(
    null,
  );
  const lastTap = useRef<{ at: number; x: number; y: number } | null>(null);
  const tapTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(tapTimer.current), []);

  function favorite(on: boolean) {
    onFavorite(photo, on);
    if (on) setBursts((n) => n + 1);
  }

  /** A tap toggles the info; two quick taps favorite (never unfavorite). */
  function tapped(x: number, y: number) {
    const now = performance.now();
    const last = lastTap.current;
    if (
      last &&
      now - last.at < 300 &&
      Math.hypot(x - last.x, y - last.y) < 30
    ) {
      lastTap.current = null;
      window.clearTimeout(tapTimer.current);
      if (!photo.favorite) favorite(true);
      setPop({ x, y, key: now });
      return;
    }
    lastTap.current = { at: now, x, y };
    tapTimer.current = window.setTimeout(() => setShowInfo((v) => !v), 250);
  }

  const prev = () => index > 0 && onIndex(index - 1);
  const next = () => index < photos.length - 1 && onIndex(index + 1);

  useEffect(() => {
    // Already there: a cached image can finish loading before onLoad is
    // attached, which would leave it hidden behind the blurred thumbnail.
    const img = image.current;
    setLoaded(Boolean(img?.complete && img.naturalWidth > 0));
    setZoom(NO_ZOOM);
    setVideoFailed(false);
    setRestore({ state: "idle" });
    setSaving(null);
    return () => {
      restoring.current?.abort();
      savingPhoto.current?.abort();
    };
  }, [photo.id]);

  // Back on a photo whose turn is still being saved, or that this demo guest
  // turned: show it turned.
  useLayoutEffect(() => {
    const quarters = demo ? guestQuarters(photo.id) : unsavedTurns(photo.id);
    setTurns(
      quarters > 0
        ? { id: photo.id, loadedAt: photo.rotation, quarters }
        : null,
    );
    // Only for a new photo: saving changes the rotation, not what's shown.
  }, [photo.id, demo]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setBox({ width: el.clientWidth, height: el.clientHeight }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /** Asks the home PC to send the original, and waits for it. */
  async function bringBack() {
    restoring.current?.abort();
    const controller = new AbortController();
    restoring.current = controller;
    setRestore({ state: "asking" });
    try {
      const outcome = await restoreOriginal(photo.id, controller.signal, () =>
        setRestore({ state: "fetching" }),
      );
      if (controller.signal.aborted) return;
      if (outcome.state === "ready") {
        setRestore({ state: "idle" });
        onRestored(photo);
      } else {
        setRestore(outcome);
      }
    } catch {
      if (!controller.signal.aborted) {
        setRestore({
          state: "failed",
          message: "Couldn't reach Memoria. Check your connection.",
        });
      }
    }
  }

  /**
   * Turns the photo a quarter clockwise at once, and saves it in the
   * background (its thumbnail and preview; never the original).
   */
  function turn() {
    const { id, rotation } = photo;
    setZoom(NO_ZOOM);
    const add = (quarters: number) =>
      setTurns((now) =>
        now?.id === id
          ? { ...now, quarters: now.quarters + quarters }
          : quarters > 0
            ? { id, loadedAt: rotation, quarters }
            : now,
      );
    add(1);
    if (demo) return turnForGuest(id);
    queueTurn(photo, {
      onSaved: (saved) => onRotated(photo, saved),
      onFailed: (quarters) => {
        add(-quarters);
        showToast(
          "Couldn't rotate the photo. Check your connection and try again.",
          { tone: "error" },
        );
      },
    });
  }

  /** iPhone and iPad: Download opens the share sheet, which can save to Photos. */
  async function download(event: MouseEvent<HTMLAnchorElement>) {
    if (!savesWithShareSheet()) return; // A plain download.
    event.preventDefault();
    if (saving === "fetching") return;
    const plain = event.currentTarget.href;
    const controller = new AbortController();
    savingPhoto.current = controller;
    try {
      let file = saving;
      if (!file) {
        setSaving("fetching");
        file = await originalFile(photo, controller.signal);
        if (controller.signal.aborted) return;
      }
      const result = file ? await shareFiles([file]) : "failed";
      if (controller.signal.aborted) return;
      setSaving(result === "again" ? file : null);
      if (result === "failed") window.location.href = plain;
    } catch {
      if (controller.signal.aborted) return;
      setSaving(null);
      showToast("Couldn't download it. Check your connection and try again.", {
        tone: "error",
      });
    }
  }

  /** Where the original is, and a way to bring it here. */
  function restoreNote(what: "photo" | "video") {
    const button = (label: string) => (
      <button
        type="button"
        onClick={() => void bringBack()}
        className="font-medium underline underline-offset-2"
      >
        {label}
      </button>
    );
    switch (restore.state) {
      case "idle":
        return (
          <>
            <span className="text-white/70">
              {what === "video"
                ? "This video is kept on the home PC."
                : "The original is on the home PC."}
            </span>{" "}
            {button(what === "video" ? "Play it here" : "Get the original")}
          </>
        );
      case "asking":
        return <span className="text-white/70">Asking the home PC…</span>;
      case "fetching":
        return (
          <span className="text-white/70">
            The home PC is sending it
            {what === "video" ? "; a long video can take a few minutes" : ""}…
          </span>
        );
      case "offline":
        return (
          <>
            <span className="text-white/70">
              The home PC is off or asleep right now.
            </span>{" "}
            {button("Try again")}
          </>
        );
      case "failed":
        return (
          <>
            <span className="text-white/70">
              The home PC couldn't send it
              {restore.message ? ` (${restore.message})` : ""}.
            </span>{" "}
            {button("Try again")}
          </>
        );
    }
  }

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

  // The keyboard goes with the viewer: into it as it opens, and back to the
  // photo's tile (or whatever opened it) as it closes.
  const rootRef = useRef<HTMLDivElement>(null);
  const lastId = useRef(photo.id);
  useEffect(() => {
    lastId.current = photo.id;
  });
  useEffect(() => {
    const opener = document.activeElement;
    rootRef.current?.focus({ preventScroll: true });
    return () => {
      const tile = document.querySelector<HTMLElement>(
        `[data-tile="${lastId.current}"] button`,
      );
      const back = tile ?? (opener instanceof HTMLElement ? opener : null);
      back?.focus({ preventScroll: true });
    };
  }, []);

  function closeComments() {
    setCommenting(false);
    rootRef.current?.focus({ preventScroll: true });
  }

  /** Tab goes round what's open, not the page behind it. */
  function keepTabInside(event: KeyboardEvent) {
    // A confirmation box keeps its own.
    const root = rootRef.current;
    if (!root || document.querySelector("dialog[open]")) return;
    const inside = root.querySelector<HTMLElement>('[role="dialog"]') ?? root;
    const stops = [
      ...inside.querySelectorAll<HTMLElement>(
        "a[href], button:not(:disabled), textarea, video",
      ),
    ].filter((el) => el.checkVisibility());
    const first = stops[0];
    const last = stops.at(-1);
    const now = document.activeElement;
    if (!first || !last) {
      event.preventDefault();
      root.focus({ preventScroll: true });
    } else if (
      !inside.contains(now) ||
      now === root ||
      now === (event.shiftKey ? first : last)
    ) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") return keepTabInside(event);
      // A box over the photo has the keys.
      if (document.querySelector("dialog[open]")) return;
      // With comments open, keys belong to the comment box; Esc closes it.
      if (commenting) {
        if (event.key === "Escape") closeComments();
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

  const url = imageUrl(photo, turned?.loadedAt);
  // On its side, it's scaled to fit the screen again.
  const fit =
    turned && turned.quarters % 2 !== 0 && image.current
      ? sidewaysFit(
          {
            width: image.current.naturalWidth,
            height: image.current.naturalHeight,
          },
          box,
        )
      : 1;
  // The day is the headline; the time (and whether it's only the upload
  // time) goes on the small line under it.
  const day = dayFormat.format(photo.date);
  const time = `${photo.dateIsTaken ? "" : "Uploaded at "}${timeFormat.format(photo.date)}`;

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={photo.originalName}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col bg-black text-white outline-none"
      style={{ touchAction: "none" }}
      onPointerDown={(event) => {
        const at = { x: event.clientX, y: event.clientY };
        pointers.current.set(event.pointerId, at);
        if (pointers.current.size === 2 && !isVideo && url) {
          // A second finger: a pinch, never a swipe.
          start.current = null;
          setDrag({ x: 0, y: 0 });
          gesture.current = {
            kind: "pinch",
            from: zoomRef.current,
            start: fingers(),
          };
        } else if (pointers.current.size === 1) {
          if (zoomRef.current.s > 1) {
            gesture.current = {
              kind: "pan",
              from: zoomRef.current,
              start: at,
              moved: false,
            };
          } else {
            gesture.current = null;
            start.current = at;
          }
        }
      }}
      onPointerMove={(event) => {
        if (!pointers.current.has(event.pointerId)) return;
        const at = { x: event.clientX, y: event.clientY };
        pointers.current.set(event.pointerId, at);
        const g = gesture.current;
        if (g?.kind === "pinch" && pointers.current.size >= 2) {
          setZoom(pinched(g.from, stage(), g.start, fingers()));
        } else if (g?.kind === "pan") {
          if (Math.hypot(at.x - g.start.x, at.y - g.start.y) > 8) {
            g.moved = true;
          }
          setZoom(panned(g.from, stage(), g.start, at));
        } else if (start.current) {
          setDrag({
            x: at.x - start.current.x,
            y: Math.max(0, at.y - start.current.y),
          });
        }
      }}
      onPointerUp={(event) => {
        pointers.current.delete(event.pointerId);
        const g = gesture.current;
        if (g) {
          const left = [...pointers.current.values()][0];
          if (left) {
            // One finger still down after a pinch: it carries on panning.
            gesture.current = {
              kind: "pan",
              from: zoomRef.current,
              start: left,
              moved: true,
            };
          } else {
            gesture.current = null;
            setZoom(settled(zoomRef.current));
            if (g.kind === "pan" && !g.moved) {
              tapped(event.clientX, event.clientY);
            }
          }
          return;
        }
        if (!start.current) return;
        const { x, y } = drag;
        start.current = null;
        setDrag({ x: 0, y: 0 });
        if (y > 100 && y > Math.abs(x)) onClose();
        else if (x < -50) next();
        else if (x > 50) prev();
        else if (Math.abs(x) < 8 && y < 8) tapped(event.clientX, event.clientY);
      }}
      onPointerCancel={(event) => {
        pointers.current.delete(event.pointerId);
        if (pointers.current.size > 0) return;
        start.current = null;
        gesture.current = null;
        setDrag({ x: 0, y: 0 });
        setZoom(settled(zoomRef.current));
      }}
    >
      {pop && (
        <Heart
          key={pop.key}
          filled
          className="pointer-events-none fixed z-10 size-24 text-heart drop-shadow-lg"
          style={{
            left: pop.x,
            top: pop.y,
            animation: "heart-pop 0.9s ease-out both",
          }}
          onAnimationEnd={() => setPop(null)}
        />
      )}
      <div ref={stageRef} className="relative min-h-0 flex-1">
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
                src={derivativeUrl("thumb", photo.id, photo.rotation)}
                alt=""
                className="absolute inset-0 size-full object-contain blur-sm"
                // Not turned twice (guest-turns.ts): it's hidden meanwhile.
                style={
                  demo && turned ? { rotate: "none", opacity: 0 } : undefined
                }
              />
            )}
            <img
              key={photo.id}
              ref={image}
              src={url}
              alt={photo.originalName}
              draggable={false}
              onLoad={() => setLoaded(true)}
              className="absolute inset-0 size-full object-contain transition-opacity select-none"
              style={{
                // A guest's turn is in the transform, with the fit.
                ...(demo ? { rotate: "none" } : {}),
                opacity: loaded ? 1 : 0,
                transform: `translate(${drag.x + zoom.x}px, ${drag.y + zoom.y}px) scale(${zoom.s * fit}) rotate(${(turned?.quarters ?? 0) * 90}deg)`,
                ...(turned && zoom.s === 1 && drag.x === 0 && drag.y === 0
                  ? { transition: "opacity 150ms, transform 220ms ease-out" }
                  : {}),
              }}
            />
            {isVideo && (
              <p
                className="absolute inset-x-6 top-1/2 -translate-y-1/2 rounded-xl bg-black/60 p-4 text-center text-sm"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
              >
                {videoFailed
                  ? "This browser can't play this video. Use Download to watch it."
                  : photo.onDrive
                    ? restoreNote("video")
                    : photo.importing
                      ? "This video is being saved on the home PC. You can play it here once that's done."
                      : "This video isn't in the cloud right now."}
              </p>
            )}
          </>
        ) : (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/70">
            No preview yet.
            {photo.originalInCloud
              ? " An admin can make one from the Admin page."
              : " The original is on the home PC; tap Get the original below, or an admin can make a preview from the Admin page."}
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
              aria-label="Close"
              className="flex size-10 items-center justify-center rounded-full bg-black/45 backdrop-blur-sm hover:bg-black/70"
            >
              <svg
                viewBox="0 0 24 24"
                className="size-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
              </svg>
            </button>
            <span className="self-center rounded-full bg-black/45 px-3 py-1 text-xs text-white/85 tabular-nums backdrop-blur-sm">
              {index + 1} of {photos.length}
            </span>
          </div>

          <div
            ref={infoRef}
            className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/65 to-transparent p-4 pt-12 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              {onFixDate && canRotate(photo) ? (
                <button
                  type="button"
                  onClick={() => onFixDate(photo)}
                  title="Fix the date"
                  aria-label={`${day}. Fix the date`}
                  className="-my-1 flex items-center gap-2 py-1 text-left font-serif text-lg font-medium"
                >
                  {day}
                  <svg
                    viewBox="0 0 24 24"
                    className="size-4 shrink-0 text-white/70"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M4.5 19.5l1-4L16 5a1.8 1.8 0 0 1 2.5 0l.5.5A1.8 1.8 0 0 1 19 8L8.5 18.5Z" />
                  </svg>
                </button>
              ) : (
                <p className="font-serif text-lg font-medium">{day}</p>
              )}
              <div className="flex shrink-0 items-center gap-3">
                <button
                  type="button"
                  // Shown before the tap ends: an iPhone only opens its
                  // keyboard for a box focused during the tap itself.
                  onClick={() => flushSync(() => setCommenting(true))}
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
                  onClick={() => favorite(!photo.favorite)}
                  aria-pressed={photo.favorite}
                  aria-label={
                    photo.favorite
                      ? "Remove from favorites"
                      : "Add to favorites"
                  }
                  className={`relative -m-2 rounded-full p-2 transition-transform active:scale-90 ${
                    photo.favorite ? "text-heart" : "text-white"
                  }`}
                >
                  <Heart filled={photo.favorite} className="size-7" />
                  {bursts > 0 && <HeartBurst key={bursts} />}
                </button>
              </div>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-white/70">
              <span>
                {time}
                {photo.uploadedBy && ` · Added by ${photo.uploadedBy}`}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2 py-0.5 text-xs text-white/85">
                <span
                  aria-hidden="true"
                  className={`size-1.5 rounded-full ${photo.onDrive ? "bg-ok-on-dark" : "bg-warn-on-dark"}`}
                />
                {photo.onDrive
                  ? "Saved on the home PC"
                  : photo.importing
                    ? "Being saved on the home PC"
                    : "Waiting for the home PC"}
              </span>
            </div>
            {!photo.originalInCloud && !(isVideo && url) && (
              <p className="mt-2">
                {photo.importing ? (
                  <span className="text-white/70">
                    Being saved on the home PC from its import folder.
                  </span>
                ) : (
                  // (A video's note sits over its poster frame instead.)
                  restoreNote(isVideo ? "video" : "photo")
                )}
              </p>
            )}
            {(photo.originalInCloud || canDelete(photo)) && (
              // On its own dark backing, so every label reads over any photo.
              <div className="mt-3 flex justify-around gap-1 rounded-xl bg-black/55 p-1 backdrop-blur-sm sm:inline-flex sm:justify-start sm:gap-2">
                {photo.originalInCloud && (
                  <>
                    <a
                      href={`/api/photos/${photo.id}/original`}
                      target="_blank"
                      rel="noopener"
                      className={`${actionClass} text-white/90`}
                    >
                      <ActionIcon>
                        <path d="M13.5 4.5h6v6M19.5 4.5l-8 8" />
                        <path d="M18 14v4a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 18V7.5A1.5 1.5 0 0 1 6.5 6H10" />
                      </ActionIcon>
                      Original
                    </a>
                    <a
                      href={`/api/photos/${photo.id}/original?download`}
                      onClick={(event) => void download(event)}
                      className={`${actionClass} ${
                        saving instanceof File
                          ? "bg-white text-black hover:bg-white/90"
                          : "text-white/90"
                      }`}
                    >
                      <ActionIcon>
                        <path d="M12 4.5v10M7.5 10 12 14.5 16.5 10" />
                        <path d="M5 17.5v1a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-1" />
                      </ActionIcon>
                      {saving === "fetching"
                        ? "Getting it…"
                        : saving
                          ? "Tap to save"
                          : "Download"}
                    </a>
                  </>
                )}
                {canRotate(photo) && !isVideo && photo.hasPreview && (
                  <button
                    type="button"
                    onClick={turn}
                    className={`${actionClass} text-white/90`}
                  >
                    <ActionIcon>
                      <path d="M19 12a7 7 0 1 1-2.05-4.95" />
                      <path d="M19.5 4.5v3.5H16" />
                    </ActionIcon>
                    Rotate
                  </button>
                )}
                {canDelete(photo) && (
                  <button
                    type="button"
                    onClick={() => onDelete(photo)}
                    className={`${actionClass} text-danger-on-dark`}
                  >
                    <ActionIcon>
                      <path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l.8 11.2a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.5 7" />
                    </ActionIcon>
                    Delete
                  </button>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            aria-label="Previous photo"
            disabled={index === 0}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={prev}
            className="absolute top-1/2 left-4 hidden size-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 backdrop-blur-sm hover:bg-black/70 disabled:opacity-0 sm:flex"
          >
            <Chevron d="m14.5 6-6 6 6 6" />
          </button>
          <button
            type="button"
            aria-label="Next photo"
            disabled={index === photos.length - 1}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={next}
            className="absolute top-1/2 right-4 hidden size-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 backdrop-blur-sm hover:bg-black/70 disabled:opacity-0 sm:flex"
          >
            <Chevron d="m9.5 6 6 6-6 6" />
          </button>
        </>
      )}
      {commenting && (
        <CommentsSheet
          photoId={photo.id}
          onClose={closeComments}
          onCount={(count) => onCommentCount(photo, count)}
        />
      )}
    </div>
  );
}

/** The viewer's actions: an icon over a short label, easy to tap. */
const actionClass =
  "flex min-w-16 flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-xs font-medium hover:bg-white/10 disabled:opacity-60";

function ActionIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function Chevron({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

/** Little hearts flying out of the favorite button. */
const BURST = [-90, -40, 0, 40, 90, 140, 220].map((deg, i) => {
  const rad = ((deg - 90) * Math.PI) / 180;
  const far = 26 + (i % 3) * 6;
  return { dx: Math.cos(rad) * far, dy: Math.sin(rad) * far };
});

function HeartBurst() {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      {BURST.map(({ dx, dy }, i) => (
        <Heart
          key={i}
          filled
          className="absolute top-1/2 left-1/2 size-3 text-heart"
          style={
            {
              "--dx": `${dx.toFixed(1)}px`,
              "--dy": `${dy.toFixed(1)}px`,
              animation: `heart-burst 0.7s ease-out ${i * 15}ms both`,
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}
