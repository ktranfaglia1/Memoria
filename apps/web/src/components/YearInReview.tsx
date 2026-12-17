import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { derivativeUrl } from "@memoria/shared";
import type { ReviewPhoto, YearReview } from "../lib/server/review.ts";

/**
 * "Your year in photos": a story-style look back, a slide at a time. Tap the
 * right of the screen (or →) for the next, the left (or ←) for the one
 * before; hold to pause. Slides move on by themselves unless Reduce Motion
 * is on.
 */

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

interface Slide {
  key: string;
  /** Seconds before moving on; the last slide waits. */
  seconds: number;
  background: string;
  body: ReactNode;
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export default function YearInReview({
  review,
  busiest,
}: {
  review: YearReview;
  /** The busiest month (0 = January), worked out on the server. */
  busiest: number | null;
}) {
  const slides = useMemo(() => buildSlides(review, busiest), [review, busiest]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [still, setStill] = useState(false);
  const pressedAt = useRef(0);
  const slide = slides[index]!;
  const last = index === slides.length - 1;

  useEffect(() => {
    setStill(matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  const next = () => setIndex((i) => Math.min(i + 1, slides.length - 1));
  const prev = () => setIndex((i) => Math.max(i - 1, 0));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight" || event.key === " ") {
        event.preventDefault();
        next();
      } else if (event.key === "ArrowLeft") prev();
      else if (event.key === "Escape") window.location.href = "/";
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${review.year} in photos`}
      className={`fixed inset-0 z-50 flex flex-col overflow-hidden text-white select-none ${slide.background}`}
      style={{ transition: "background-color 0.6s" }}
      onPointerDown={() => {
        pressedAt.current = performance.now();
        setPaused(true);
      }}
      onPointerUp={(event) => {
        setPaused(false);
        // A long press only paused; it isn't a tap. Links handle their own.
        if (performance.now() - pressedAt.current > 350) return;
        if ((event.target as Element).closest("a")) return;
        if (event.clientX < window.innerWidth / 3) prev();
        else next();
      }}
      onPointerCancel={() => setPaused(false)}
    >
      {/* One bar per slide; the current one fills as it plays. */}
      <div className="flex gap-1.5 px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        {slides.map((s, i) => (
          <div
            key={s.key}
            className="h-1 flex-1 overflow-hidden rounded-full bg-white/25"
          >
            <div
              key={i === index ? `on-${index}` : "off"}
              className="h-full origin-left rounded-full bg-white"
              style={
                i < index || (i === index && (last || still))
                  ? undefined
                  : i > index
                    ? { transform: "scaleX(0)" }
                    : {
                        animation: `story-progress ${s.seconds}s linear both`,
                        animationPlayState: paused ? "paused" : "running",
                      }
              }
              onAnimationEnd={i === index ? next : undefined}
            />
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between px-4 pt-3">
        <p className="text-sm font-medium text-white/80">
          {review.year} in photos
        </p>
        <a
          href="/"
          aria-label="Close"
          className="-m-2 rounded-full p-2 text-white/90"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </a>
      </div>
      <div
        key={slide.key}
        className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 pb-[max(2rem,env(safe-area-inset-bottom))] text-center"
        aria-live="polite"
      >
        {slide.body}
      </div>
    </div>
  );
}

function buildSlides(review: YearReview, busiest: number | null): Slide[] {
  const { year } = review;
  const total = review.photos + review.videos;
  const slides: Slide[] = [];

  slides.push({
    key: "intro",
    seconds: 5,
    background: "bg-[#3b2a20]",
    body: (
      <>
        <Pile photos={review.picks.slice(0, 3)} small />
        <Rise delay={0.5}>
          <h1 className="mt-10 font-serif text-5xl font-medium sm:text-6xl">
            Your {year}
            <br />
            in photos
          </h1>
        </Rise>
        <Rise delay={1}>
          <p className="mt-4 text-white/70">Tap to continue</p>
        </Rise>
      </>
    ),
  });

  const change = total - review.lastYear;
  slides.push({
    key: "count",
    seconds: 5,
    background: "bg-[#24384a]",
    body: (
      <>
        <Rise>
          <p className="text-lg text-white/80">This year the family kept</p>
        </Rise>
        <p className="mt-2 font-serif text-7xl font-medium tabular-nums sm:text-8xl">
          <CountUp to={total} />
        </p>
        <Rise delay={0.3}>
          <p className="mt-2 text-xl">
            {review.videos > 0
              ? `${plural(review.photos, "photo")} and ${plural(review.videos, "video")}`
              : total === 1
                ? "photo"
                : "photos"}
          </p>
        </Rise>
        {review.lastYear > 0 && change !== 0 && (
          <Rise delay={1.2}>
            <p className="mt-6 rounded-full bg-white/10 px-4 py-1.5 text-sm text-white/85">
              {change > 0
                ? `${change.toLocaleString("en-US")} more than ${year - 1}`
                : `${(-change).toLocaleString("en-US")} fewer than ${year - 1}`}
            </p>
          </Rise>
        )}
      </>
    ),
  });

  if (busiest !== null) {
    const top = Math.max(...review.months);
    slides.push({
      key: "months",
      seconds: 6,
      background: "bg-[#2f4a37]",
      body: (
        <>
          <Rise>
            <p className="text-lg text-white/80">The busiest month was</p>
            <h2 className="mt-1 font-serif text-5xl font-medium">
              {MONTHS[busiest]}
            </h2>
            <p className="mt-1 text-white/80">
              {plural(review.months[busiest]!, "photo")}
            </p>
          </Rise>
          <div
            className="mt-10 flex h-40 w-full max-w-md items-end gap-1.5"
            aria-hidden="true"
          >
            {review.months.map((n, i) => (
              <div
                key={i}
                className="flex h-full flex-1 flex-col items-center justify-end gap-1"
              >
                <div
                  className={`w-full origin-bottom rounded-t-sm ${i === busiest ? "bg-[#f6c445]" : "bg-white/45"}`}
                  style={{
                    height: `${Math.max(n ? 4 : 1, (n / top) * 100)}%`,
                    minHeight: 2,
                    animation: `grow 0.8s cubic-bezier(0.2,0.8,0.3,1) ${0.4 + i * 0.06}s both`,
                  }}
                />
                <span className="text-[0.625rem] text-white/60">
                  {MONTHS[i]![0]}
                </span>
              </div>
            ))}
          </div>
        </>
      ),
    });
  }

  const [first, ...others] = review.people;
  if (first) {
    slides.push({
      key: "people",
      seconds: 6,
      background: "bg-[#4a2f45]",
      body:
        others.length === 0 ? (
          <Rise>
            <p className="text-lg text-white/80">Every one of them added by</p>
            <h2 className="mt-1 font-serif text-5xl font-medium">
              {first.name}
            </h2>
            <p className="mt-3 text-white/80">Thank you for keeping them.</p>
          </Rise>
        ) : (
          <>
            <Rise>
              <p className="text-lg text-white/80">Most added by</p>
              <h2 className="mt-1 font-serif text-5xl font-medium">
                {first.name}
              </h2>
              <p className="mt-1 text-white/80">
                {plural(first.count, "photo")}
              </p>
            </Rise>
            <ol className="mt-8 w-full max-w-sm space-y-2.5 text-left">
              {review.people.slice(0, 5).map((person, i) => (
                <li key={person.name}>
                  <Rise delay={0.6 + i * 0.15}>
                    <div className="flex justify-between text-sm">
                      <span>{person.name}</span>
                      <span className="text-white/70 tabular-nums">
                        {person.count.toLocaleString("en-US")}
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/15">
                      <div
                        className="h-full origin-left rounded-full bg-white/80"
                        style={{
                          width: `${(person.count / first.count) * 100}%`,
                          animation: `story-progress 0.9s cubic-bezier(0.2,0.8,0.3,1) ${0.8 + i * 0.15}s both`,
                        }}
                      />
                    </div>
                  </Rise>
                </li>
              ))}
            </ol>
          </>
        ),
    });
  }

  if (review.mostLoved) {
    const loved = review.mostLoved;
    slides.push({
      key: "loved",
      seconds: 6,
      background: "bg-[#5a2a2a]",
      body: (
        <>
          <Rise>
            <p className="text-lg text-white/80">The most-loved photo</p>
          </Rise>
          <div
            className="mt-6 w-60 max-w-full print text-left sm:w-72"
            style={
              {
                "--turn": "-3deg",
                animation:
                  "settle 0.8s cubic-bezier(0.2,0.8,0.3,1.15) 0.3s both",
              } as CSSProperties
            }
          >
            <img
              src={derivativeUrl("preview", loved.id, loved.rotation)}
              alt=""
              className="aspect-square w-full rounded-[2px] object-cover"
            />
          </div>
          <Rise delay={0.9}>
            <p className="mt-5 text-white/85">
              A favorite with {loved.comments.toLocaleString("en-US")}{" "}
              {loved.comments === 1 ? "comment" : "comments"}
            </p>
          </Rise>
        </>
      ),
    });
  }

  if (review.picks.length > 0) {
    slides.push({
      key: "picks",
      seconds: Math.max(6, review.picks.length * 0.8 + 3),
      background: "bg-[#3d3527]",
      body: (
        <>
          <Rise>
            <p className="text-lg text-white/80">A few to remember</p>
          </Rise>
          <div className="mt-6">
            <Pile photos={review.picks} />
          </div>
        </>
      ),
    });
  }

  slides.push({
    key: "end",
    seconds: 0,
    background: "bg-[#3b2a20]",
    body: (
      <>
        <Rise>
          <img
            src="/mark-light.svg?v=1"
            alt=""
            className="mx-auto mb-6 size-14 opacity-90"
          />
          <h2 className="font-serif text-5xl font-medium">
            Here's to {year + 1}
          </h2>
          <p className="mt-3 text-white/75">
            Keep adding them. Every one is worth keeping.
          </p>
        </Rise>
        <Rise delay={0.5}>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <a
              href={`/slideshow?year=${year}`}
              className="rounded-xl bg-white px-5 py-3 font-semibold text-[#2b241c]"
            >
              Watch all of {year}
            </a>
            <a
              href="/"
              className="rounded-xl border border-white/40 px-5 py-3 font-semibold"
            >
              Back to Photos
            </a>
          </div>
        </Rise>
      </>
    ),
  });

  return slides;
}

/** Fades and lifts its children in. */
function Rise({
  delay = 0,
  children,
}: {
  delay?: number;
  children: ReactNode;
}) {
  return (
    <div style={{ animation: `rise-in 0.7s ease-out ${delay}s both` }}>
      {children}
    </div>
  );
}

/** Counts up to `to`, quickly at first and settling on it. */
function CountUp({ to }: { to: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(to);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 1600);
      setShown(Math.round(to * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return <>{shown.toLocaleString("en-US")}</>;
}

const TURNS = [-8, 6, -3, 10, -11, 4, -6, 12, -2, 8, -9, 3];

/** Prints dropped one at a time onto a pile. */
function Pile({ photos, small }: { photos: ReviewPhoto[]; small?: boolean }) {
  const size = small ? "w-32 sm:w-36" : "w-52 sm:w-64";
  return (
    <div
      className={`relative ${small ? "h-40 w-56" : "h-64 w-72 sm:h-80 sm:w-96"}`}
    >
      {photos.map((photo, i) => {
        // Small piles fan out; the big one drifts a little each drop.
        const x = small ? (i - 1) * 56 : ((i * 37) % 60) - 30;
        const y = small ? Math.abs(i - 1) * 8 : ((i * 23) % 30) - 15;
        return (
          <div
            key={photo.id}
            className={`absolute top-1/2 left-1/2 print ${size}`}
            style={
              {
                "--turn": `${TURNS[i % TURNS.length]}deg`,
                marginLeft: x,
                marginTop: y,
                translate: "-50% -50%",
                animation: `settle 0.7s cubic-bezier(0.2,0.8,0.3,1.15) ${0.2 + i * (small ? 0.2 : 0.8)}s both`,
              } as CSSProperties
            }
          >
            <img
              src={derivativeUrl(
                small ? "thumb" : "preview",
                photo.id,
                photo.rotation,
              )}
              alt=""
              className="aspect-square w-full rounded-[2px] object-cover"
            />
          </div>
        );
      })}
    </div>
  );
}
