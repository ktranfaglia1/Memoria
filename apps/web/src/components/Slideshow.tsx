import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { SlideshowResponse, derivativeUrl, type Slide } from "@memoria/shared";
import { guestQuarters } from "../lib/client/guest-turns.ts";
import {
  DEFAULT_SETTINGS,
  SPEEDS,
  deck,
  parseSettings,
  runningTime,
  type SlideshowSettings,
} from "../lib/client/slideshow.ts";

const SETTINGS_KEY = "memoria:slideshow";
/** Longest a video plays before the slideshow moves on. */
const MAX_VIDEO_MS = 90_000;
/** Controls hide after this long without a touch, click or key. */
const CONTROLS_MS = 3000;
/** The start screen's preview changes this often at most. */
const PREVIEW_SECONDS = 5;

const previewUrl = (slide: Slide) =>
  derivativeUrl("preview", slide.id, slide.rotation);

const monthYear = (ms: number) =>
  new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(
    ms,
  );

/** Something to play: everything, favorites, an album, one person's photos. */
export interface SlideshowSource {
  label: string;
  /** This page, set to play it. */
  href: string;
  current: boolean;
}

/**
 * A full-screen slideshow for the TV (or any screen): a page to choose what
 * plays and how, with a small live preview, then the show itself.
 */
export default function Slideshow({
  query,
  sources,
  back,
  years,
  initialYear,
}: {
  /** The gallery filter, as URL parameters for /api/slideshow. */
  query: string;
  sources: { group: string; items: SlideshowSource[] }[];
  /** Where "Back" goes. */
  back: string;
  /** Years with photos, newest first; empty for On this day. */
  years: number[];
  initialYear: number | null;
}) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [year, setYear] = useState<number | null>(initialYear);
  const [slides, setSlides] = useState<Slide[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<Slide[] | null>(null);

  useEffect(() => {
    try {
      setSettings(parseSettings(localStorage.getItem(SETTINGS_KEY)));
    } catch {
      // Storage unavailable: the defaults.
    }
  }, []);
  const change = (patch: Partial<SlideshowSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // Kept for this visit only.
    }
  };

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
            "Couldn't load the photos. Check your connection and try again.",
          );
      });
    return () => {
      stale = true;
    };
  }, [query, year]);

  const { videos, order } = settings;
  const chosen = useMemo(
    () => deck(slides ?? [], { videos, order }),
    [slides, videos, order],
  );
  const count = chosen.length;

  function start() {
    if (count === 0) return;
    // Full screen needs this click; some browsers (iPhone Safari) don't offer it.
    void document.documentElement.requestFullscreen?.().catch(() => {});
    setPlaying(chosen);
  }

  const stop = useCallback(() => {
    if (document.fullscreenElement)
      void document.exitFullscreen().catch(() => {});
    setPlaying(null);
  }, []);

  if (playing) {
    return (
      <Player
        slides={playing}
        settings={settings}
        onSettings={change}
        onExit={stop}
      />
    );
  }

  const hasVideos = slides?.some((slide) => slide.video) ?? false;
  const selectClass =
    "min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 py-2 sm:max-w-64";
  return (
    <main className="shell py-6 [--shell-max:76rem] sm:py-8">
      <a href={back} className="hit-area text-sm text-fg-muted hover:text-fg">
        ‹ Back
      </a>
      <h1 className="mt-2 font-serif text-3xl font-medium">Slideshow</h1>
      <p className="mt-1 text-sm text-fg-muted">
        Choose what plays and how it looks, then press Start.
      </p>

      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-start lg:gap-10">
        <div>
          <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
            {count > 0 ? (
              <Preview slides={chosen} settings={settings} />
            ) : (
              <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/75">
                {error ??
                  (slides === null
                    ? "Gathering photos…"
                    : "No photos with previews here yet.")}
              </p>
            )}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <p className="text-sm text-fg-muted" aria-live="polite">
              {count > 0 &&
                `${countLabel(chosen)}${(slides?.length ?? 0) >= 5000 ? " (the first 5,000)" : ""}, ${runningTime(count, settings.seconds)}`}
            </p>
            <button
              type="button"
              disabled={count === 0}
              onClick={start}
              className="flex items-center justify-center gap-2 rounded-xl bg-accent px-8 py-3 text-lg font-semibold text-on-accent disabled:opacity-60 max-sm:w-full"
            >
              <svg
                viewBox="0 0 24 24"
                className="size-5"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M7.5 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8a.8.8 0 0 0-1.2.7Z" />
              </svg>
              Start
            </button>
          </div>
        </div>

        <div className="space-y-5 text-sm">
          <Panel title="What plays">
            <label className="flex items-center justify-between gap-4">
              <span className="shrink-0 font-medium">Photos from</span>
              <select
                className={selectClass}
                value={
                  sources.flatMap((s) => s.items).find((s) => s.current)?.href
                }
                onChange={(e) => window.location.replace(e.currentTarget.value)}
              >
                {sources.map(({ group, items }) => (
                  <optgroup key={group} label={group}>
                    {items.map((item) => (
                      <option key={item.href} value={item.href}>
                        {item.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            {years.length > 1 && (
              <label className="flex items-center justify-between gap-4">
                <span className="shrink-0 font-medium">Year</span>
                <select
                  value={year ?? ""}
                  onChange={(e) =>
                    setYear(
                      e.currentTarget.value
                        ? Number(e.currentTarget.value)
                        : null,
                    )
                  }
                  className={selectClass}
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
              label="Order"
              options={[
                { value: "oldest", label: "Oldest first" },
                { value: "newest", label: "Newest first" },
                { value: "shuffled", label: "Shuffled" },
              ]}
              value={settings.order}
              onChange={(order) => change({ order })}
            />
            {hasVideos && (
              <>
                <Switch
                  label="Include videos"
                  on={settings.videos}
                  onChange={(videos) => change({ videos })}
                />
                {settings.videos && (
                  <Switch
                    label="Play video sound"
                    on={settings.sound}
                    onChange={(sound) => change({ sound })}
                  />
                )}
              </>
            )}
          </Panel>

          <Panel title="How it looks">
            <Choice
              label="Seconds per photo"
              options={SPEEDS.map((s) => ({ value: s, label: String(s) }))}
              value={settings.seconds}
              onChange={(seconds) => change({ seconds })}
            />
            <Choice
              label="Between photos"
              options={[
                { value: "fade", label: "Fade" },
                { value: "zoom", label: "Fade and slow zoom" },
                { value: "cut", label: "Cut" },
              ]}
              value={settings.transition}
              onChange={(transition) => change({ transition })}
            />
            <Choice
              label="Around the photo"
              options={[
                { value: "blur", label: "Blurred photo" },
                { value: "black", label: "Black" },
              ]}
              value={settings.backdrop}
              onChange={(backdrop) => change({ backdrop })}
            />
            <Switch
              label="Show the month and year"
              on={settings.dates}
              onChange={(dates) => change({ dates })}
            />
          </Panel>

          <p className="text-xs text-fg-muted">
            Arrow keys or a swipe go back and forward, the space bar pauses, and
            Esc stops. For the TV, cast a Chrome tab or mirror an iPhone.
          </p>
        </div>
      </div>
    </main>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-4">
      <h2 className="font-serif text-lg font-medium">{title}</h2>
      <div className="mt-3 space-y-4">{children}</div>
    </section>
  );
}

function Choice<T extends string | number>({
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
    <fieldset>
      <legend className="font-medium">{label}</legend>
      <div className="mt-1.5 flex rounded-lg bg-canvas p-1">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
            className={`flex-auto rounded-md px-2 py-1.5 ${
              option.value === value
                ? "bg-accent-soft font-medium text-fg"
                : "text-fg-muted hover:text-fg"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Switch({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex w-full items-center justify-between gap-4 font-medium"
    >
      {label}
      <span
        aria-hidden="true"
        className={`flex h-6 w-10 shrink-0 rounded-full p-0.5 transition-colors ${on ? "bg-accent" : "bg-fg-muted/40"}`}
      >
        <span
          className={`size-5 rounded-full bg-white shadow-sm transition-transform ${on ? "translate-x-4" : ""}`}
        />
      </span>
    </button>
  );
}

/** Where the show is: the slide on screen, and the one it replaced. */
interface Position {
  index: number;
  /** Counts every change, so each showing of a slide is its own layer. */
  turn: number;
  previous: { slide: Slide; turn: number } | null;
}
const START: Position = { index: 0, turn: 0, previous: null };

function moved(at: Position, slides: Slide[], step: number): Position {
  return {
    index: (at.index + step + slides.length) % slides.length,
    turn: at.turn + 1,
    previous: { slide: slides[at.index]!, turn: at.turn },
  };
}

/** The photo on screen, over the last one while it appears. */
function Stage({
  slides,
  at,
  settings,
  paused = false,
  videos = true,
  onEnded,
}: {
  slides: Slide[];
  at: Position;
  settings: SlideshowSettings;
  paused?: boolean;
  videos?: boolean;
  onEnded?: () => void;
}) {
  const layers = [
    ...(at.previous ? [{ ...at.previous, leaving: true }] : []),
    { slide: slides[at.index]!, turn: at.turn, leaving: false },
  ];
  return layers.map(({ slide, turn, leaving }) => (
    <SlideView
      key={turn}
      slide={slide}
      settings={settings}
      appear={turn > 0}
      paused={paused || leaving}
      playVideo={videos}
      onEnded={leaving ? undefined : onEnded}
    />
  ));
}

/** The start screen's small show, with the settings as they're chosen. */
function Preview({
  slides,
  settings,
}: {
  slides: Slide[];
  settings: SlideshowSettings;
}) {
  const [at, setAt] = useState(START);
  const seconds = Math.min(settings.seconds, PREVIEW_SECONDS);
  useEffect(() => setAt(START), [slides]);
  // A new look is shown straight away.
  const { transition, backdrop } = settings;
  useEffect(() => {
    setAt((now) => (now.turn === 0 ? now : moved(now, slides, 1)));
  }, [transition, backdrop, slides]);
  useEffect(() => {
    if (slides.length < 2) return;
    const timer = setTimeout(
      () => setAt((now) => moved(now, slides, 1)),
      seconds * 1000,
    );
    return () => clearTimeout(timer);
  }, [at, slides, seconds]);

  // The list just got shorter: the effect above is about to start over.
  if (at.index >= slides.length) return null;
  return (
    <div aria-hidden="true">
      <Stage slides={slides} at={at} settings={settings} videos={false} />
      {settings.dates && (
        <p className="absolute bottom-3 left-4 font-serif text-lg text-white [text-shadow:0_1px_4px_rgb(0_0_0/0.8)]">
          {monthYear(slides[at.index]!.date)}
        </p>
      )}
    </div>
  );
}

function Player({
  slides,
  settings,
  onSettings,
  onExit,
}: {
  slides: Slide[];
  settings: SlideshowSettings;
  onSettings: (patch: Partial<SlideshowSettings>) => void;
  onExit: () => void;
}) {
  const [at, setAt] = useState(START);
  const [paused, setPaused] = useState(false);
  const [controls, setControls] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const press = useRef<{ x: number; y: number } | null>(null);
  const { index } = at;
  const slide = slides[index]!;
  const playsVideo = slide.video && slide.inCloud;

  const go = useCallback(
    (step: number) => setAt((now) => moved(now, slides, step)),
    [slides],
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
  }, [at, go, paused, playsVideo, settings.seconds]);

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

  const shown = controls || paused;
  return (
    <div
      className={`fixed inset-0 z-50 touch-none overflow-hidden bg-black text-white select-none ${shown ? "" : "cursor-none"}`}
      role="dialog"
      aria-modal="true"
      aria-label="Slideshow"
      onPointerMove={showControls}
      onPointerDown={(event) => {
        showControls();
        press.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerUp={(event) => {
        const from = press.current;
        press.current = null;
        if (!from) return;
        const x = event.clientX - from.x;
        if (Math.abs(x) < 50 || Math.abs(x) < Math.abs(event.clientY - from.y))
          return;
        go(x < 0 ? 1 : -1);
      }}
      onPointerCancel={() => (press.current = null)}
    >
      <Stage
        slides={slides}
        at={at}
        settings={settings}
        paused={paused}
        onEnded={() => go(1)}
      />

      {settings.dates && (
        <p
          aria-hidden="true"
          className={`absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-6 font-serif text-2xl transition-opacity duration-500 [text-shadow:0_1px_5px_rgb(0_0_0/0.8)] ${shown ? "opacity-0" : ""}`}
        >
          {monthYear(slide.date)}
        </p>
      )}

      <div
        className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-6 pt-24 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-sm transition-opacity duration-500 ${
          shown ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <p className="font-serif text-xl">
            {monthYear(slide.date)}
            <span className="ml-3 font-sans text-sm text-white/70 tabular-nums">
              {index + 1} of {slides.length.toLocaleString("en-US")}
              {paused ? " · paused" : ""}
            </span>
          </p>
          <div className="flex items-center gap-2 max-sm:mx-auto">
            <Control label="Previous" onClick={() => go(-1)}>
              <path d="m14.5 6-6 6 6 6" />
            </Control>
            <Control
              label={paused ? "Play" : "Pause"}
              onClick={() => setPaused((p) => !p)}
              big
            >
              {paused ? (
                <path d="M8.5 6v12l9.5-6Z" fill="currentColor" />
              ) : (
                <path d="M9 6.5v11M15 6.5v11" />
              )}
            </Control>
            <Control label="Next" onClick={() => go(1)}>
              <path d="m9.5 6 6 6-6 6" />
            </Control>
            {playsVideo && (
              <Control
                label={settings.sound ? "Sound off" : "Sound on"}
                onClick={() => onSettings({ sound: !settings.sound })}
              >
                <path d="M4.5 9.5v5h3l4.5 4v-13l-4.5 4Z" />
                {settings.sound ? (
                  <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />
                ) : (
                  <path d="m16 10 4 4M20 10l-4 4" />
                )}
              </Control>
            )}
            <Control label="Stop" onClick={onExit}>
              <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
            </Control>
          </div>
        </div>
        <div className="mt-4 h-1 overflow-hidden rounded-full bg-white/25">
          <div
            className="h-full rounded-full bg-white/90 transition-[width]"
            style={{ width: `${((index + 1) / slides.length) * 100}%` }}
          />
        </div>
      </div>
    </div>
  );
}

function Control({
  label,
  onClick,
  big = false,
  children,
}: {
  label: string;
  onClick: () => void;
  big?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      // A tap here isn't the start of a swipe.
      onPointerUp={(event) => event.stopPropagation()}
      className={`flex items-center justify-center rounded-full bg-white/15 backdrop-blur hover:bg-white/30 ${big ? "size-14" : "size-11"}`}
    >
      <svg
        viewBox="0 0 24 24"
        className={big ? "size-7" : "size-6"}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {children}
      </svg>
    </button>
  );
}

/**
 * One slide, filling its box and hiding what's behind it. Videos in the
 * cloud play; others show their preview.
 */
function SlideView({
  slide,
  settings,
  appear,
  paused,
  playVideo,
  onEnded,
}: {
  slide: Slide;
  settings: SlideshowSettings;
  /** Fades in (the first slide is just there). */
  appear: boolean;
  paused: boolean;
  playVideo: boolean;
  onEnded?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const plays = playVideo && slide.video && slide.inCloud && !videoFailed;
  const { transition, backdrop, seconds, sound } = settings;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (paused) video.pause();
    else void video.play().catch(() => {});
  }, [paused, plays]);

  const className = "absolute inset-0 size-full object-contain";
  // Turned by this demo guest: on its side, the image's box swaps the stage's
  // width and height, so the photo still fits once it's turned.
  const quarters = guestQuarters(slide.id);
  const turned = {
    rotate: `${quarters * 90}deg`,
    ...(quarters % 2 === 0
      ? {}
      : {
          inset: "auto",
          top: "50%",
          left: "50%",
          width: "100cqh",
          height: "100cqw",
          maxWidth: "none",
          translate: "-50% -50%",
        }),
  };
  return (
    <div
      className={`@container-size absolute inset-0 overflow-hidden bg-black ${
        appear && transition !== "cut"
          ? "animate-[slide-in_1.2s_ease-in-out]"
          : ""
      }`}
    >
      {backdrop === "blur" && (
        <img
          src={derivativeUrl("thumb", slide.id, slide.rotation)}
          alt=""
          onError={(event) => (event.currentTarget.hidden = true)}
          className="absolute inset-0 size-full scale-110 object-cover opacity-45 blur-2xl"
          style={quarters ? { rotate: "none" } : undefined}
        />
      )}
      {plays ? (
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
          draggable={false}
          // Reduce Motion: no zoom at all, not a jump to its end.
          className={`${className} motion-reduce:animate-none!`}
          style={{
            ...(quarters ? turned : {}),
            ...(transition === "zoom"
              ? {
                  animation: `slide-zoom ${seconds + 1.5}s linear both`,
                  animationPlayState: paused ? "paused" : "running",
                }
              : {}),
          }}
          decoding="async"
        />
      )}
    </div>
  );
}

/** "65 photos and 2 videos", as Photos puts it. */
function countLabel(slides: Slide[]): string {
  const videos = slides.filter((slide) => slide.video).length;
  const photos = slides.length - videos;
  const n = (k: number, one: string) =>
    `${k.toLocaleString("en-US")} ${one}${k === 1 ? "" : "s"}`;
  if (videos === 0) return n(photos, "photo");
  if (photos === 0) return n(videos, "video");
  return `${n(photos, "photo")} and ${n(videos, "video")}`;
}
