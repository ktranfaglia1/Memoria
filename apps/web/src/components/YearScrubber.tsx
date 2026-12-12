import { useEffect, useRef, useState } from "react";

interface Props {
  /** Years with photos, newest first. */
  years: number[];
  /** The year at the top of the screen. */
  current: number | null;
  onJump: (year: number) => void;
}

/** Above this many years, only some are labelled; the rest are dots. */
const LABEL_ALL_UP_TO = 14;

/**
 * A slim strip of years down the right edge: tap a year, or drag along the
 * strip and let go, to jump there. On phones it shows while scrolling and
 * fades away after, so it doesn't sit over photos.
 */
export default function YearScrubber({ years, current, onJump }: Props) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [dragYear, setDragYear] = useState<number | null>(null);
  const [scrolling, setScrolling] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      setScrolling(true);
      clearTimeout(timer);
      timer = setTimeout(() => setScrolling(false), 1800);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      clearTimeout(timer);
    };
  }, []);

  /** The year under a finger or pointer at height `clientY`. */
  function yearAt(clientY: number): number {
    const rect = stripRef.current!.getBoundingClientRect();
    const fraction = (clientY - rect.top) / rect.height;
    const index = Math.min(
      years.length - 1,
      Math.max(0, Math.floor(fraction * years.length)),
    );
    return years[index]!;
  }

  const showLabel = (year: number, index: number) =>
    years.length <= LABEL_ALL_UP_TO ||
    index === 0 ||
    index === years.length - 1 ||
    year % 5 === 0 ||
    year === current;

  const visible = scrolling || dragYear !== null;

  return (
    <div
      className={`fixed top-1/2 right-1 z-20 -translate-y-1/2 transition-opacity duration-300 sm:pointer-events-auto sm:right-[calc(max(0px,(100%_-_1600px)/2)_+_var(--gutter)_+_0.375rem)] sm:opacity-100 ${
        visible ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
    >
      {dragYear !== null && (
        <span
          aria-hidden="true"
          className="absolute top-1/2 right-full mr-3 -translate-y-1/2 rounded-xl bg-fg px-3 py-1.5 font-serif text-2xl font-medium text-canvas shadow-lg"
        >
          {dragYear}
        </span>
      )}
      <div
        ref={stripRef}
        role="navigation"
        aria-label="Jump to a year"
        className="flex touch-none flex-col rounded-full border border-line bg-surface/90 px-1 py-2 shadow-sm backdrop-blur select-none"
        style={{ height: `min(${years.length * 1.625}rem, 60dvh)` }}
        onPointerDown={(event) => {
          if (event.pointerType === "mouse" && event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragYear(yearAt(event.clientY));
        }}
        onPointerMove={(event) => {
          if (dragYear !== null) setDragYear(yearAt(event.clientY));
        }}
        onPointerUp={(event) => {
          if (dragYear === null) return;
          setDragYear(null);
          onJump(yearAt(event.clientY));
        }}
        onPointerCancel={() => setDragYear(null)}
      >
        {years.map((year, index) => {
          const active = year === (dragYear ?? current);
          return (
            <button
              key={year}
              type="button"
              aria-label={`Jump to ${year}`}
              aria-current={year === current ? "true" : undefined}
              // Pointer taps are handled by the strip; this is for keyboards.
              onClick={(event) => {
                if (event.detail === 0) onJump(year);
              }}
              className={`flex min-h-0 flex-1 items-center justify-center px-1 text-[0.6875rem] leading-none tabular-nums ${
                active ? "font-bold text-accent" : "font-medium text-fg-muted"
              }`}
            >
              {showLabel(year, index) ? (
                year
              ) : (
                <span className="size-1 rounded-full bg-current opacity-60" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
