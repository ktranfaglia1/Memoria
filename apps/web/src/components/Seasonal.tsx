import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  dayKey,
  easterSunday,
  MILESTONE_KEY,
  newYorkNow,
  SEASON_OFF_KEY,
  SEASON_PLAY_EVENT,
  seasonFor,
  SEASONS,
  thanksgivingDay,
  type Season,
  type SeasonDay,
} from "../lib/client/season.ts";

/**
 * Several seconds of something seasonal (snow, leaves, fireworks…) over the
 * page, the first time Memoria is opened each day on this device (unless
 * turned off in the account menu, whose Play button replays it any time).
 * Never blocks a tap, and stays away with Reduce Motion. `?season=halloween`
 * (any name in SEASONS) previews one.
 */

const PLAYED_KEY = "memoria:season-played";
const SHOW_MS = 9000;
const FADE_MS = 900;
/** One-off crossings (sleigh, bats…) were timed for a 5 s show. */
const PACE = SHOW_MS / 5000;

/** A date that shows each season at its fullest, for previews. */
function previewDay(season: Season, year: number): SeasonDay {
  const easter = easterSunday(year);
  const dates: Record<Season, [number, number]> = {
    christmas: [12, 24],
    winter: [1, 15],
    "new-year": [1, 1],
    valentines: [2, 14],
    "st-patricks": [3, 17],
    spring: [5, 10],
    easter: [easter.month, easter.day],
    summer: [7, 15],
    "july-4": [7, 4],
    autumn: [10, 5],
    halloween: [10, 31],
    "late-autumn": [11, 10],
    thanksgiving: [11, thanksgivingDay(year)],
  };
  const [month, day] = dates[season];
  return seasonFor({ year, month, day });
}

export default function Seasonal() {
  const [show, setShow] = useState<{
    day: SeasonDay;
    night: boolean;
    /** A new one each play, so a replay starts its effects afresh. */
    run: number;
  } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const play = (day: SeasonDay) => {
      const now = newYorkNow();
      const night =
        matchMedia("(prefers-color-scheme: dark)").matches ||
        now.hour >= 20 ||
        now.hour < 6;
      timers.current.forEach((t) => window.clearTimeout(t));
      setLeaving(false);
      setShow((last) => ({ day, night, run: (last?.run ?? 0) + 1 }));
      timers.current = [
        window.setTimeout(() => setLeaving(true), SHOW_MS),
        window.setTimeout(() => setShow(null), SHOW_MS + FADE_MS),
      ];
    };

    // The account menu's Play button: today's show, or the season it names.
    const onPlay = (event: Event) => {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const asked = (event as CustomEvent<Season | undefined>).detail;
      const now = newYorkNow();
      play(
        asked && (SEASONS as string[]).includes(asked)
          ? previewDay(asked, now.year)
          : seasonFor(now),
      );
    };
    window.addEventListener(SEASON_PLAY_EVENT, onPlay);

    const now = newYorkNow();
    const asked = new URLSearchParams(window.location.search).get("season");
    if (asked && (SEASONS as string[]).includes(asked)) {
      play(previewDay(asked as Season, now.year));
    } else if (shouldPlayToday(now)) {
      play(seasonFor(now));
    }
    return () => {
      window.removeEventListener(SEASON_PLAY_EVENT, onPlay);
      timers.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  if (!show) return null;
  return (
    <div
      key={show.run}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
      style={{
        opacity: leaving ? 0 : 1,
        transition: `opacity ${FADE_MS}ms ease-out`,
        animation: "season-in 0.6s ease-out both",
      }}
    >
      {/* On phones the stage stops at the bottom tabs, so peeking pumpkins
          and hopping bunnies stand on them instead of covering them. */}
      <div className="absolute inset-x-0 top-0 bottom-0 overflow-hidden max-sm:bottom-[calc(4.5rem+env(safe-area-inset-bottom))]">
        <Show day={show.day} night={show.night} />
      </div>
    </div>
  );
}

/**
 * The first page of the day on this device plays the show, unless it's
 * turned off here, Reduce Motion is on, or a milestone is waiting to
 * celebrate first. Marks the day as played.
 */
function shouldPlayToday(now: ReturnType<typeof newYorkNow>): boolean {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  try {
    if (localStorage.getItem(SEASON_OFF_KEY) === "1") return false;
    if (localStorage.getItem(PLAYED_KEY) === dayKey(now)) return false;
    // A milestone celebration plays instead; the season can wait.
    const milestone =
      document.querySelector<HTMLElement>("[data-milestone]")?.dataset
        .milestone;
    if (
      milestone &&
      Number(localStorage.getItem(MILESTONE_KEY) ?? 0) < Number(milestone)
    )
      return false;
    localStorage.setItem(PLAYED_KEY, dayKey(now));
    return true;
  } catch {
    return false; // No storage: it would play on every page.
  }
}

function Show({ day, night }: { day: SeasonDay; night: boolean }) {
  switch (day.season) {
    case "christmas":
      return (
        <>
          <Snow count={34} />
          <Lights />
          {day.sleigh && <Sleigh />}
        </>
      );
    case "winter":
      return (
        <>
          <Frost />
          <Snow count={28} />
          {day.snowman && <Snowman />}
        </>
      );
    case "new-year":
      return (
        <>
          <Fireworks colors={["#f6c445", "#f2958a", "#8fcf9f", "#8ab8f0"]} />
          <Confetti />
          {day.message && <Message text={day.message} />}
        </>
      );
    case "valentines":
      return (
        <Particles
          count={18}
          motion="rise"
          seconds={[5, 8]}
          size={[14, 30]}
          sway={60}
          shape={(i) => (
            <HeartShape color={["#e0605a", "#f08a8a", "#f4b6c2"][i % 3]!} />
          )}
        />
      );
    case "st-patricks":
      return (
        <Particles
          count={22}
          motion="fall"
          seconds={[5, 8]}
          size={[16, 28]}
          sway={80}
          spin={240}
          shape={(i) => (
            <Shamrock color={["#3f9b5a", "#5cb26f", "#2f7d47"][i % 3]!} />
          )}
        />
      );
    case "spring":
      return (
        <>
          <Particles
            count={28}
            motion="fall"
            seconds={[5, 8]}
            size={[10, 18]}
            sway={140}
            spin={540}
            shape={(i) => (
              <Petal color={["#f6c1cf", "#f3a9bd", "#fbd9e1"][i % 3]!} />
            )}
          />
          <Butterfly />
        </>
      );
    case "easter":
      return (
        <>
          <Eggs />
          <Bunny />
        </>
      );
    case "summer":
      return night ? (
        <Fireflies />
      ) : (
        <Particles
          count={16}
          motion="rise"
          seconds={[6, 9]}
          size={[18, 44]}
          sway={80}
          shape={() => <Bubble />}
        />
      );
    case "july-4":
      return <Fireworks colors={["#d9483b", "#f4f1ea", "#3f6fd1"]} />;
    case "autumn":
      return <Leaves count={26} />;
    case "halloween":
      return (
        <>
          <Cobweb />
          <Pumpkins />
          <Bat top="18%" delay={0} />
          <Bat top="34%" delay={1.4} small />
        </>
      );
    case "late-autumn":
      return <Leaves count={20} acorns />;
    case "thanksgiving":
      return (
        <>
          <Leaves count={20} acorns />
          {day.message && <Message text={day.message} />}
        </>
      );
  }
}

/* ------------------------------------------------------------------ */
/* Things that fall or rise                                            */

const between = (min: number, max: number) => min + Math.random() * (max - min);

export function Particles({
  count,
  motion,
  seconds,
  size,
  sway = 40,
  spin = 0,
  wobble = 0,
  shape,
}: {
  count: number;
  motion: "fall" | "rise";
  seconds: [number, number];
  size: [number, number];
  /** How far (px) each drifts sideways on the way. */
  sway?: number;
  /** Up to how far (degrees) each turns on the way. */
  spin?: number;
  /** A side-to-side flutter (px), for snow. */
  wobble?: number;
  shape: (i: number) => ReactNode;
}) {
  // Made once, so a re-render doesn't scatter them again.
  const items = useMemo(
    () =>
      Array.from({ length: count }, () => {
        const duration = between(...seconds);
        return {
          left: between(-2, 98),
          size: between(...size),
          duration,
          // Some start partway, so the screen fills at once.
          delay: between(-duration * 0.6, 1.2),
          sway: between(-sway, sway),
          spin: between(-spin, spin),
        };
      }),
    [],
  );
  return (
    <>
      {items.map((item, i) => (
        <div
          key={i}
          className="absolute"
          style={
            {
              left: `${item.left}%`,
              top: motion === "fall" ? 0 : "100%",
              width: item.size,
              height: item.size,
              "--sway": `${item.sway}px`,
              "--spin": `${item.spin}deg`,
              // Round and round until the show fades.
              animation: `season-${motion} ${item.duration}s linear ${item.delay}s infinite both`,
            } as CSSProperties
          }
        >
          <div
            className="size-full"
            style={
              wobble
                ? ({
                    "--wobble": `${wobble}px`,
                    animation: `season-wobble ${between(1.6, 2.6)}s ease-in-out infinite`,
                  } as CSSProperties)
                : undefined
            }
          >
            {shape(i)}
          </div>
        </div>
      ))}
    </>
  );
}

/** Snow shows on the light page too: white with a soft grey edge. */
const snowEdge = { filter: "drop-shadow(0 0 1.5px rgb(70 90 120 / 0.45))" };

function Snow({ count }: { count: number }) {
  return (
    <Particles
      count={count}
      motion="fall"
      seconds={[5, 9]}
      size={[6, 18]}
      sway={50}
      spin={180}
      wobble={14}
      shape={(i) =>
        i % 3 === 0 ? (
          <svg viewBox="0 0 24 24" className="size-full" style={snowEdge}>
            <g stroke="#fff" strokeWidth="2" strokeLinecap="round">
              <path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7" />
              <path d="M9 4l3 3 3-3M9 20l3-3 3 3" />
            </g>
          </svg>
        ) : (
          <svg viewBox="0 0 10 10" className="size-full" style={snowEdge}>
            <circle cx="5" cy="5" r="3.2" fill="#fff" />
          </svg>
        )
      }
    />
  );
}

const LEAF_COLORS = ["#c8442f", "#e07a2e", "#e7a93a", "#a8361f", "#d9932b"];

function Leaves({ count, acorns }: { count: number; acorns?: boolean }) {
  return (
    <Particles
      count={count}
      motion="fall"
      seconds={[5, 8]}
      size={[18, 32]}
      sway={160}
      spin={720}
      shape={(i) =>
        acorns && i % 4 === 0 ? (
          <Acorn />
        ) : (
          <Leaf color={LEAF_COLORS[i % LEAF_COLORS.length]!} />
        )
      }
    />
  );
}

function Leaf({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 24 24" className="size-full">
      <path
        d="M12 2c-4 3-8 5-8 11 0 4 3 7 8 9 5-2 8-5 8-9 0-6-4-8-8-11Z"
        fill={color}
      />
      <path
        d="M12 5v17M12 11l-4-3M12 11l4-3M12 16l-5-3M12 16l5-3"
        stroke="rgb(0 0 0 / 0.22)"
        strokeWidth="1"
        fill="none"
      />
    </svg>
  );
}

function Acorn() {
  return (
    <svg viewBox="0 0 24 24" className="size-full">
      <path d="M6 10c0 6 3 11 6 12 3-1 6-6 6-12Z" fill="#b5793b" />
      <path d="M4 10c0-3 3-5 8-5s8 2 8 5Z" fill="#6f4a26" />
      <path
        d="M12 5V2"
        stroke="#6f4a26"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Petal({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 20 20" className="size-full">
      <path d="M10 1c5 4 6 10 0 18C4 11 5 5 10 1Z" fill={color} />
    </svg>
  );
}

function Shamrock({ color }: { color: string }) {
  const leaf = "M12 12c-1-3-5-5-6.5-2.5S8 15 12 12Z";
  return (
    <svg viewBox="0 0 24 24" className="size-full">
      <g fill={color}>
        {[0, 120, 240].map((turn) => (
          <path
            key={turn}
            d={leaf}
            transform={`rotate(${turn - 60} 12 12) scale(1.35) translate(-3.1 -3.1)`}
          />
        ))}
      </g>
      <path
        d="M12 13c1 4 2 6 4 8"
        stroke={color}
        strokeWidth="1.6"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}

function HeartShape({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 24 24" className="size-full">
      <path
        d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z"
        fill={color}
      />
    </svg>
  );
}

function Bubble() {
  return (
    <svg viewBox="0 0 24 24" className="size-full">
      <circle
        cx="12"
        cy="12"
        r="10.5"
        fill="rgb(160 210 240 / 0.18)"
        stroke="rgb(110 170 210 / 0.6)"
        strokeWidth="1"
      />
      <path
        d="M7 8.5A6 6 0 0 1 11 5.6"
        stroke="rgb(255 255 255 / 0.85)"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

function Confetti() {
  const colors = ["#f6c445", "#f2958a", "#8fcf9f", "#8ab8f0", "#c79bf2"];
  return (
    <Particles
      count={44}
      motion="fall"
      seconds={[4, 7]}
      size={[8, 13]}
      sway={90}
      spin={900}
      shape={(i) => (
        <div
          className="h-full w-1/2 rounded-[1px]"
          style={{ background: colors[i % colors.length] }}
        />
      )}
    />
  );
}

function Fireflies() {
  const items = useMemo(
    () =>
      Array.from({ length: 22 }, () => ({
        left: between(3, 97),
        top: between(25, 95),
        size: between(5, 9),
        blink: between(1.2, 2.4),
        delay: between(0, 2),
        drift: between(2.5, 4.5),
        dx: between(-40, 40),
        dy: between(-50, 10),
      })),
    [],
  );
  return (
    <>
      {items.map((fly, i) => (
        <div
          key={i}
          className="absolute"
          style={
            {
              left: `${fly.left}%`,
              top: `${fly.top}%`,
              "--dx": `${fly.dx}px`,
              "--dy": `${fly.dy}px`,
              animation: `season-drift ${fly.drift}s ease-in-out ${fly.delay}s infinite alternate both`,
            } as CSSProperties
          }
        >
          <div
            className="rounded-full"
            style={{
              width: fly.size,
              height: fly.size,
              background: "#f4f19a",
              boxShadow: "0 0 10px 4px rgb(226 240 120 / 0.65)",
              animation: `season-glow ${fly.blink}s ease-in-out ${fly.delay}s infinite both`,
            }}
          />
        </div>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Fireworks                                                           */

function Fireworks({ colors }: { colors: string[] }) {
  const bursts = useMemo(
    () =>
      // A burst about every 0.6 s, until a second before the fade.
      Array.from(
        { length: Math.floor((SHOW_MS / 1000 - 1.5) / 0.6) },
        (_, i) => ({
          left: between(12, 88),
          top: between(12, 48),
          delay: i * 0.6 + between(0, 0.3),
          color: colors[i % colors.length]!,
          // Bigger bursts on bigger screens.
          reach:
            between(60, 110) *
            Math.min(1.8, Math.max(1, window.innerWidth / 640)),
        }),
      ),
    [],
  );
  return (
    <>
      {bursts.map((burst, b) => (
        <div
          key={b}
          className="absolute"
          style={{ left: `${burst.left}%`, top: `${burst.top}%` }}
        >
          {Array.from({ length: 16 }, (_, i) => {
            const angle = (i / 16) * Math.PI * 2;
            const reach = burst.reach * (i % 2 ? 0.75 : 1);
            return (
              <span
                key={i}
                className="absolute size-2 rounded-full"
                style={
                  {
                    background: burst.color,
                    boxShadow: `0 0 8px 2px ${burst.color}`,
                    "--dx": `${(Math.cos(angle) * reach).toFixed(1)}px`,
                    "--dy": `${(Math.sin(angle) * reach).toFixed(1)}px`,
                    animation: `season-spark 1.3s cubic-bezier(0.1,0.7,0.3,1) ${burst.delay}s both`,
                  } as CSSProperties
                }
              />
            );
          })}
        </div>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Things that cross, peek, or sit in a corner                         */

function Crossing({
  top,
  seconds,
  delay = 0,
  bounce,
  children,
}: {
  top: string;
  seconds: number;
  delay?: number;
  /** The inner motion while crossing: a hop, or a gentle float. */
  bounce: string;
  children: ReactNode;
}) {
  return (
    <div
      className="absolute left-0"
      style={{
        top,
        animation: `season-cross ${seconds * PACE}s linear ${delay * PACE}s both`,
      }}
    >
      <div style={{ animation: bounce }}>{children}</div>
    </div>
  );
}

function Sleigh() {
  const deer = (x: number) => (
    <g transform={`translate(${x} 0)`} fill="#8a5a3a">
      <ellipse cx="14" cy="24" rx="11" ry="5.5" />
      <path d="M22 21l6-8 4 1-5 9Z" />
      <circle cx="31" cy="13" r="3.4" />
      <path
        d="M30 10l-2-6M29 7l-3-1M32 10l2-6M33 7l3-1"
        stroke="#6f4a26"
        strokeWidth="1.4"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M7 27l-3 8M11 28l1 8M18 28l3 7M22 27l1 8"
        stroke="#8a5a3a"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </g>
  );
  return (
    <Crossing
      top="10%"
      seconds={5.5}
      delay={0.6}
      bounce="season-float 1.6s ease-in-out infinite"
    >
      <svg viewBox="0 0 170 48" className="h-12 w-44 sm:h-16 sm:w-56">
        <path
          d="M8 22c0 10 6 16 18 16h34c6 0 9-4 9-10V16H44l-6 8H16c-4 0-8-2-8-2Z"
          fill="#c0392b"
        />
        <path
          d="M4 42h60c6 0 8-4 8-7"
          stroke="#d4a73a"
          strokeWidth="2.5"
          strokeLinecap="round"
          fill="none"
        />
        <path d="M30 16a8 8 0 0 1 14 0Z" fill="#2f7d47" />
        <path
          d="M69 24c12-2 26-2 40 0M100 24c14-2 28-2 40 0"
          stroke="#6f4a26"
          strokeWidth="1"
          fill="none"
        />
        {deer(92)}
        {deer(128)}
        <circle cx="163" cy="13" r="2.2" fill="#e0402f" />
      </svg>
    </Crossing>
  );
}

function Bat({
  top,
  delay,
  small,
}: {
  top: string;
  delay: number;
  small?: boolean;
}) {
  return (
    <Crossing
      top={top}
      seconds={small ? 4.2 : 4.8}
      delay={delay}
      bounce="season-float 0.9s ease-in-out infinite"
    >
      <svg
        viewBox="0 0 48 24"
        className={small ? "h-6 w-12" : "h-9 w-18"}
        style={{
          animation: "season-flap 0.22s ease-in-out infinite alternate",
        }}
      >
        <path
          d="M24 9c-2-3-6-6-12-6 2 2 2 5 1 7-3-1-7 0-11 3 4 0 7 2 9 5 2-2 6-3 9-1 1-2 3-3 4-3s3 1 4 3c3-2 7-1 9 1 2-3 5-5 9-5-4-3-8-4-11-3-1-2-1-5 1-7-6 0-10 3-12 6Z"
          fill="#2d2530"
        />
        <circle cx="22.5" cy="11" r="0.9" fill="#f6c445" />
        <circle cx="25.5" cy="11" r="0.9" fill="#f6c445" />
      </svg>
    </Crossing>
  );
}

function Butterfly() {
  return (
    <Crossing
      top="30%"
      seconds={5.2}
      delay={0.4}
      bounce="season-float 1.1s ease-in-out infinite"
    >
      <svg viewBox="0 0 32 28" className="h-11 w-12 sm:h-14 sm:w-16">
        <g
          style={{
            transformOrigin: "16px 14px",
            animation: "season-flutter 0.25s ease-in-out infinite alternate",
          }}
        >
          <ellipse cx="9" cy="9" rx="8" ry="7" fill="#f0a24a" />
          <ellipse cx="23" cy="9" rx="8" ry="7" fill="#f0a24a" />
          <ellipse cx="10" cy="20" rx="5.5" ry="5" fill="#e07a2e" />
          <ellipse cx="22" cy="20" rx="5.5" ry="5" fill="#e07a2e" />
          <circle cx="8" cy="8" r="2" fill="#fff4dc" />
          <circle cx="24" cy="8" r="2" fill="#fff4dc" />
        </g>
        <rect x="15" y="5" width="2" height="19" rx="1" fill="#3b2a22" />
      </svg>
    </Crossing>
  );
}

function Bunny() {
  return (
    <Crossing
      top="calc(100% - 10rem)"
      seconds={5.4}
      delay={0.3}
      bounce="season-hop 0.6s ease-in-out infinite"
    >
      <svg viewBox="0 0 64 56" className="h-20 w-22 sm:h-24 sm:w-28">
        <ellipse cx="28" cy="38" rx="18" ry="13" fill="#e9e1d6" />
        <circle cx="10" cy="38" r="5" fill="#fff" />
        <circle cx="46" cy="26" r="10" fill="#e9e1d6" />
        <ellipse
          cx="42"
          cy="9"
          rx="3.5"
          ry="10"
          fill="#e9e1d6"
          transform="rotate(-12 42 9)"
        />
        <ellipse
          cx="50"
          cy="9"
          rx="3.5"
          ry="10"
          fill="#e9e1d6"
          transform="rotate(10 50 9)"
        />
        <ellipse
          cx="50"
          cy="9"
          rx="1.6"
          ry="7"
          fill="#f4b6c2"
          transform="rotate(10 50 9)"
        />
        <circle cx="50" cy="24" r="1.4" fill="#3b2a22" />
        <circle cx="55.5" cy="28" r="1.3" fill="#f08a8a" />
        <path
          d="M20 50h8M34 50h8"
          stroke="#d7cdbf"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
    </Crossing>
  );
}

/** Rises from the bottom edge, stays a while, then ducks back down. */
function Peek({
  left,
  delay = 0,
  className,
  children,
}: {
  left: string;
  delay?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`absolute bottom-0 ${className ?? ""}`}
      style={{
        left,
        animation: `season-peek ${SHOW_MS / 1000}s ease-in-out ${delay}s both`,
      }}
    >
      {children}
    </div>
  );
}

function Snowman() {
  return (
    <Peek left="6%" delay={0.2}>
      <svg viewBox="0 0 60 96" className="h-28 w-18 sm:h-36 sm:w-22">
        <g style={snowEdge}>
          <circle cx="30" cy="76" r="22" fill="#fff" />
          <circle cx="30" cy="40" r="16" fill="#fff" />
        </g>
        <rect x="18" y="12" width="24" height="5" rx="1" fill="#2d2530" />
        <rect x="21" y="0" width="18" height="14" rx="1.5" fill="#2d2530" />
        <rect x="21" y="9" width="18" height="3" fill="#c0392b" />
        <circle cx="24.5" cy="36" r="1.8" fill="#2d2530" />
        <circle cx="35.5" cy="36" r="1.8" fill="#2d2530" />
        <path d="M30 40l10 3-10 1Z" fill="#e07a2e" />
        <path
          d="M17 53c6 4 20 4 26 0"
          stroke="#c0392b"
          strokeWidth="5"
          strokeLinecap="round"
          fill="none"
        />
        <circle cx="30" cy="66" r="1.8" fill="#2d2530" />
        <circle cx="30" cy="76" r="1.8" fill="#2d2530" />
      </svg>
    </Peek>
  );
}

function Pumpkins() {
  const pumpkin = (glow: boolean) => (
    <svg viewBox="0 0 48 40" className="h-14 w-16 sm:h-18 sm:w-20">
      <path
        d="M24 9V3"
        stroke="#4f6b2f"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <ellipse cx="15" cy="24" rx="12" ry="14" fill="#d9661f" />
      <ellipse cx="33" cy="24" rx="12" ry="14" fill="#d9661f" />
      <ellipse cx="24" cy="24" rx="11" ry="15" fill="#e87a2a" />
      <g
        fill="#ffd25a"
        style={
          glow
            ? {
                filter: "drop-shadow(0 0 4px #ffb43a)",
                animation: "season-glow 1.4s ease-in-out infinite",
              }
            : undefined
        }
      >
        <path d="M14 19l4-4 4 4Z" />
        <path d="M26 19l4-4 4 4Z" />
        <path d="M14 27c4 5 16 5 20 0l-3 1-2 2-2-2-2 2-2-2-2 2-2-2Z" />
      </g>
    </svg>
  );
  return (
    <>
      <Peek left="4%">{pumpkin(true)}</Peek>
      <Peek left="calc(4% + 4.5rem)" delay={0.25} className="max-sm:hidden">
        {pumpkin(false)}
      </Peek>
      <Peek left="calc(96% - 4rem)" delay={0.4}>
        {pumpkin(true)}
      </Peek>
    </>
  );
}

function Eggs() {
  const egg = (fill: string, stripe: string, i: number) => (
    <svg
      viewBox="0 0 30 38"
      className="h-12 w-10"
      style={{ rotate: `${[-8, 6, -3, 10, -6][i]}deg` }}
    >
      <path
        d="M15 1C7 1 1 14 1 24a14 14 0 0 0 28 0C29 14 23 1 15 1Z"
        fill={fill}
      />
      <path
        d="M2 20l4.5-3 4.5 3 4-3 4 3 4.5-3 4.5 3"
        stroke={stripe}
        strokeWidth="2.2"
        fill="none"
      />
      <circle cx="10" cy="29" r="2" fill={stripe} />
      <circle cx="20" cy="30" r="2" fill={stripe} />
    </svg>
  );
  const eggs: [string, string][] = [
    ["#f4b6c2", "#fff"],
    ["#a7d8c9", "#f6c445"],
    ["#c9b8f0", "#fff"],
    ["#f6d27a", "#e07a2e"],
    ["#9fc4f0", "#fff"],
  ];
  return (
    <div className="absolute inset-x-0 bottom-0 flex justify-around px-4">
      {eggs.map(([fill, stripe], i) => (
        <div
          key={i}
          className={i > 2 ? "max-sm:hidden" : undefined}
          style={{
            animation: `season-peek ${SHOW_MS / 1000}s ease-in-out ${i * 0.15}s both`,
          }}
        >
          {egg(fill, stripe, i)}
        </div>
      ))}
    </div>
  );
}

function Cobweb() {
  return (
    <svg
      viewBox="0 0 100 100"
      className="absolute top-0 right-0 size-32 sm:size-44"
      style={{
        transformOrigin: "top right",
        animation: "season-frost 1.2s ease-out both",
      }}
    >
      <g
        stroke="rgb(140 130 140 / 0.7)"
        strokeWidth="0.8"
        fill="none"
        strokeLinecap="round"
      >
        {[180, 202, 225, 248, 270].map((deg) => {
          const rad = (deg * Math.PI) / 180;
          return (
            <path
              key={deg}
              d={`M100 0L${100 + Math.cos(rad) * 110} ${-Math.sin(rad) * 110}`}
            />
          );
        })}
        {[22, 40, 58, 76].map((r) => (
          <path
            key={r}
            d={[180, 202, 225, 248, 270]
              .map((deg, i) => {
                const rad = (deg * Math.PI) / 180;
                return `${i ? "Q" + (100 + Math.cos(rad - 0.2) * r * 0.82).toFixed(1) + " " + (-Math.sin(rad - 0.2) * r * 0.82).toFixed(1) + " " : "M"}${(100 + Math.cos(rad) * r).toFixed(1)} ${(-Math.sin(rad) * r).toFixed(1)}`;
              })
              .join(" ")}
          />
        ))}
      </g>
      <g
        style={{
          animation: "season-dangle 2.4s ease-in-out infinite alternate",
          transformOrigin: "62px 0",
        }}
      >
        <path d="M62 0v44" stroke="rgb(140 130 140 / 0.7)" strokeWidth="0.6" />
        <circle cx="62" cy="47" r="3.5" fill="#2d2530" />
        <path
          d="M58 45l-4-2M58 48l-4 1M66 45l4-2M66 48l4 1"
          stroke="#2d2530"
          strokeWidth="0.9"
        />
      </g>
    </svg>
  );
}

function Frost() {
  // On the dark page, a dim blue haze; full frost would glare.
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const ice = dark ? "120 150 190" : "214 232 250";
  const [inner, outer] = dark ? [0.28, 0.12] : [0.8, 0.35];
  const corner = (position: string, origin: string) => (
    <div
      className={`absolute ${position} size-[45vmin]`}
      style={{
        background: `radial-gradient(circle at ${origin}, rgb(${ice} / ${inner}), rgb(${ice} / ${outer}) 35%, transparent 70%)`,
        transformOrigin: origin,
        animation: "season-frost 2.2s ease-out both",
      }}
    />
  );
  return (
    <>
      {corner("top-0 left-0", "top left")}
      {corner("top-0 right-0", "top right")}
      {corner("bottom-0 left-0", "bottom left")}
      {corner("bottom-0 right-0", "bottom right")}
    </>
  );
}

/** A string of lights hung along the top of the page. */
function Lights() {
  const colors = ["#e0402f", "#f6c445", "#3fa45a", "#4a8be0"];
  const spacing = 44;
  const count = Math.ceil(window.innerWidth / spacing) + 1;
  // Hung under the demo's banner, if there is one, not across its words.
  const top = Math.max(
    0,
    document.querySelector("[data-demo-banner]")?.getBoundingClientRect()
      .bottom ?? 0,
  );
  const wire = Array.from(
    { length: count },
    (_, i) =>
      `${i ? "" : "M0 3 "}Q${i * spacing + spacing / 2} 16 ${(i + 1) * spacing} 3`,
  ).join(" ");
  return (
    <svg
      className="absolute left-0 h-8"
      style={{ top }}
      width={count * spacing}
      viewBox={`0 0 ${count * spacing} 32`}
    >
      <path d={wire} stroke="#4b5a3c" strokeWidth="1.5" fill="none" />
      {Array.from({ length: count }, (_, i) => {
        const x = i * spacing + spacing / 2;
        const color = colors[i % colors.length]!;
        return (
          <g key={i}>
            <rect
              x={x - 2.5}
              y="8"
              width="5"
              height="3.5"
              rx="1"
              fill="#4b5a3c"
            />
            <ellipse
              cx={x}
              cy="16.5"
              rx="4"
              ry="5.5"
              fill={color}
              style={{
                filter: `drop-shadow(0 0 4px ${color})`,
                animation: `season-twinkle ${1 + (i % 3) * 0.35}s ease-in-out ${(i % 5) * 0.2}s infinite`,
              }}
            />
          </g>
        );
      })}
    </svg>
  );
}

function Message({ text }: { text: string }) {
  return (
    <div className="absolute inset-x-0 top-[38%] flex justify-center px-6">
      <p
        className="rounded-2xl border border-line bg-surface/90 px-6 py-3 text-center font-serif text-2xl font-medium shadow-lg sm:text-3xl"
        style={{
          animation: `season-message ${SHOW_MS / 1000}s ease-out 0.4s both`,
        }}
      >
        {text}
      </p>
    </div>
  );
}
