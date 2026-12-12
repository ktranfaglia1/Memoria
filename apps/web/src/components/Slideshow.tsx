import { useCallback, useEffect, useRef, useState } from "react";
import { SlideshowResponse, derivativeUrl, type Slide } from "@memoria/shared";

const SPEEDS = [5, 8, 15] as const;
type Speed = (typeof SPEEDS)[number];

interface Settings {
  seconds: Speed;
  shuffle: boolean;
  sound: boolean;
}

const DEFAULTS: Settings = { seconds: 8, shuffle: false, sound: false };
const SETTINGS_KEY = "memoria:slideshow";
/** Longest a video plays before the slideshow moves on. */
const MAX_VIDEO_MS = 90_000;
/** Controls hide after this long without a touch, click or key. */
const CONTROLS_MS = 3000;

function loadSettings(): Settings {
  try {
    const saved = JSON.parse(
      localStorage.getItem(SETTINGS_KEY) ?? "{}",
    ) as Partial<Settings>;
    return {
      seconds: SPEEDS.includes(saved.seconds as Speed)
        ? (saved.seconds as Speed)
        : DEFAULTS.seconds,
      shuffle: saved.shuffle === true,
      sound: saved.sound === true,
    };
  } catch {
    return DEFAULTS;
  }
}

/** A shuffled copy (Fisher–Yates). */
function shuffled<T>(items: T[], random = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const previewUrl = (slide: Slide) =>
  derivativeUrl("preview", slide.id, slide.rotation);

const monthYear = (ms: number) =>
  new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(
    ms,
  );

/**
 * A full-screen slideshow for the TV (or any screen): a start screen with
 * the year, speed and order, then the photos with a slow crossfade.
 */
export default function Slideshow({
  query,
  title,
  back,
  years,
  initialYear,
}: {
  /** The gallery filter, as URL parameters for /api/slideshow. */
  query: string;
  title: string;
  /** Where "Back" goes. */
  back: string;
  /** Years with photos, newest first; empty for On this day. */
  years: number[];
  initialYear: number | null;
}) {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [year, setYear] = useState<number | null>(initialYear);
  const [slides, setSlides] = useState<Slide[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<Slide[] | null>(null);

  useEffect(() => setSettings(loadSettings()), []);
  const change = (patch: Partial<Settings>) =>
    setSettings((current) => {
      const next = { ...current, ...patch };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });

  useEffect(() => {
    let stale = false;
    setSlides(null);
    setError(null);
    const params = new URLSearchParams(query);
    if (year !== null) params.set("year", String(year));
    fetch(`/api/slideshow?${params}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(response.statusText);
        const { slides } = SlideshowResponse.parse(await response.json());
        if (!stale) setSlides(slides);
      })
      .catch(() => {
        if (!stale)
          setError(
            "Couldn't load the photos. Check the connection and try again.",
          );
      });
    return () => {
      stale = true;
    };
  }, [query, year]);

  function start() {
    if (!slides || slides.length === 0) return;
    // Full screen needs this click; some browsers (iPhone Safari) don't offer it.
    void document.documentElement.requestFullscreen?.().catch(() => {});
    setOrder(settings.shuffle ? shuffled(slides) : slides);
  }

  function stop() {
    if (document.fullscreenElement)
      void document.exitFullscreen().catch(() => {});
    setOrder(null);
  }

  if (order) {
    return (
      <Player
        slides={order}
        settings={settings}
        onSettings={change}
        onExit={stop}
      />
    );
  }

  const count = slides?.length ?? 0;
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-6 py-10">
      <a href={back} className="hit-area text-sm text-fg-muted hover:text-fg">
        ‹ Back
      </a>
      <p className="mt-6 text-sm text-fg-muted">Slideshow</p>
      <h1 className="font-serif text-4xl font-medium break-words">{title}</h1>
      <p className="mt-2 text-fg-muted" aria-live="polite">
        {error ??
          (slides === null
            ? "Gathering photos…"
            : count === 0
              ? "No photos with previews here yet."
              : `${countLabel(slides)}${count >= 5000 ? " (the first 5,000)" : ""}`)}
      </p>

      <div className="mt-8 space-y-5 text-sm">
        {years.length > 1 && (
          <label className="flex items-center justify-between gap-4">
            <span className="font-medium">Which photos</span>
            <select
              value={year ?? ""}
              onChange={(e) =>
                setYear(
                  e.currentTarget.value ? Number(e.currentTarget.value) : null,
                )
              }
              className="rounded-lg border border-line bg-surface px-3 py-2"
            >
              <option value="">All years</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
        )}
        <Choice
          label="Each photo for"
          options={SPEEDS.map((s) => ({ value: s, label: `${s} sec` }))}
          value={settings.seconds}
          onChange={(seconds) => change({ seconds })}
        />
        <Choice
          label="Order"
          options={[
            { value: false, label: "Oldest first" },
            { value: true, label: "Shuffled" },
          ]}
          value={settings.shuffle}
          onChange={(shuffle) => change({ shuffle })}
        />
        <Choice
          label="Video sound"
          options={[
            { value: false, label: "Off" },
            { value: true, label: "On" },
          ]}
          value={settings.sound}
          onChange={(sound) => change({ sound })}
        />
      </div>

      <button
        type="button"
        disabled={count === 0}
        onClick={start}
        className="mt-10 w-full rounded-xl bg-accent px-5 py-4 text-lg font-semibold text-on-accent disabled:opacity-60"
      >
        Start
      </button>
      <p className="mt-4 text-xs text-fg-muted">
        On the TV: arrow keys go back and forward, the space bar pauses, and Esc
        stops. Casting a Chrome tab or mirroring an iPhone works too.
      </p>
    </main>
  );
}

function Choice<T extends string | number | boolean>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <legend className="float-left font-medium">{label}</legend>
      <div className="flex gap-1.5">
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
            className={`rounded-full border px-3 py-1.5 whitespace-nowrap ${
              option.value === value
                ? "border-transparent bg-accent-soft font-medium text-fg"
                : "border-line text-fg-muted hover:text-fg"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Player({
  slides,
  settings,
  onSettings,
  onExit,
}: {
  slides: Slide[];
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  onExit: () => void;
}) {
  const [index, setIndex] = useState(0);
  // The slide fading out under the new one.
  const [previous, setPrevious] = useState<Slide | null>(null);
  const [paused, setPaused] = useState(false);
  const [controls, setControls] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const slide = slides[index % slides.length]!;
  const playsVideo = slide.video && slide.inCloud;

  const go = useCallback(
    (step: number) => {
      setPrevious(slides[index % slides.length]!);
      setIndex((i) => (i + step + slides.length) % slides.length);
    },
    [index, slides],
  );

  const showControls = useCallback(() => {
    setControls(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setControls(false), CONTROLS_MS);
  }, []);

  // Next slide after the chosen time (videos move on when they end).
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(
      () => go(1),
      playsVideo ? MAX_VIDEO_MS : settings.seconds * 1000,
    );
    return () => clearTimeout(timer);
  }, [go, paused, playsVideo, settings.seconds]);

  // Load the next two ahead, so each fades in already decoded.
  useEffect(() => {
    for (const step of [1, 2]) {
      const next = slides[(index + step) % slides.length]!;
      const image = new Image();
      image.src = previewUrl(next);
    }
  }, [index, slides]);

  // Keep the screen on, and take it again after the tab comes back.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const take = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock
        ?.request("screen")
        .then((sentinel) => (lock = sentinel))
        .catch(() => {});
    };
    take();
    document.addEventListener("visibilitychange", take);
    return () => {
      document.removeEventListener("visibilitychange", take);
      void lock?.release();
    };
  }, []);

  useEffect(() => {
    showControls();
    return () => clearTimeout(hideTimer.current);
  }, [showControls]);

  // Leaving full screen (Esc on most TVs and computers) ends the slideshow.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) onExit();
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [onExit]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      showControls();
      if (event.key === "ArrowRight" || event.key === "MediaTrackNext") go(1);
      else if (event.key === "ArrowLeft" || event.key === "MediaTrackPrevious")
        go(-1);
      else if (event.key === " " || event.key === "MediaPlayPause") {
        event.preventDefault();
        setPaused((p) => !p);
      } else if (event.key === "Escape") onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onExit, showControls]);

  const button =
    "rounded-full bg-white/15 px-4 py-2 font-medium text-white backdrop-blur hover:bg-white/25";
  return (
    <div
      className={`fixed inset-0 z-50 overflow-hidden bg-black select-none ${controls ? "" : "cursor-none"}`}
      role="dialog"
      aria-modal="true"
      aria-label="Slideshow"
      onPointerMove={showControls}
      onPointerDown={showControls}
    >
      {previous && previous.id !== slide.id && (
        <SlideView key={`prev-${previous.id}`} slide={previous} still />
      )}
      <SlideView
        key={`${index}-${slide.id}`}
        slide={slide}
        fadeIn
        sound={settings.sound}
        paused={paused}
        onEnded={() => go(1)}
      />

      <div
        className={`absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-4 bg-gradient-to-t from-black/70 to-transparent p-6 pt-24 text-sm text-white transition-opacity duration-500 ${
          controls || paused ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <p className="font-serif text-xl">
          {monthYear(slide.date)}
          <span className="ml-3 font-sans text-sm text-white/70">
            {(index % slides.length) + 1} of {slides.length.toLocaleString()}
            {paused ? " · paused" : ""}
          </span>
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={button}
            onClick={() => go(-1)}
            aria-label="Previous"
          >
            ‹
          </button>
          <button
            type="button"
            className={button}
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? "Play" : "Pause"}
          </button>
          <button
            type="button"
            className={button}
            onClick={() => go(1)}
            aria-label="Next"
          >
            ›
          </button>
          {slide.video && slide.inCloud && (
            <button
              type="button"
              className={button}
              onClick={() => onSettings({ sound: !settings.sound })}
            >
              {settings.sound ? "Sound off" : "Sound on"}
            </button>
          )}
          <button type="button" className={button} onClick={onExit}>
            Stop
          </button>
        </div>
      </div>
    </div>
  );
}

/** One slide, filling the screen. Videos in the cloud play; others show their preview. */
function SlideView({
  slide,
  fadeIn = false,
  still = false,
  sound = false,
  paused = false,
  onEnded,
}: {
  slide: Slide;
  fadeIn?: boolean;
  still?: boolean;
  sound?: boolean;
  paused?: boolean;
  onEnded?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const plays = !still && slide.video && slide.inCloud && !videoFailed;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (paused) video.pause();
    else void video.play().catch(() => {});
  }, [paused, plays]);

  const className = `absolute inset-0 h-full w-full object-contain ${
    fadeIn ? "animate-[slide-in_1.2s_ease-in-out]" : ""
  }`;
  return plays ? (
    // Family videos have no captions to offer.
    // eslint-disable-next-line jsx-a11y/media-has-caption
    <video
      ref={videoRef}
      src={`/api/photos/${slide.id}/original`}
      poster={previewUrl(slide)}
      className={className}
      autoPlay
      playsInline
      muted={!sound}
      onEnded={onEnded}
      onError={() => {
        // Can't play here (or not in the cloud after all): move on.
        setVideoFailed(true);
        onEnded?.();
      }}
    />
  ) : (
    <img
      src={previewUrl(slide)}
      alt=""
      className={className}
      decoding="async"
    />
  );
}

/** "65 photos and 2 videos", as Photos puts it. */
function countLabel(slides: Slide[]): string {
  const videos = slides.filter((slide) => slide.video).length;
  const photos = slides.length - videos;
  const n = (k: number, one: string) =>
    `${k.toLocaleString()} ${one}${k === 1 ? "" : "s"}`;
  if (videos === 0) return n(photos, "photo");
  if (photos === 0) return n(videos, "video");
  return `${n(photos, "photo")} and ${n(videos, "video")}`;
}
