import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** How long a press lasts before it starts selecting. */
const HOLD_MS = 400;
/** Moving further than this is a drag (or a scroll), not a press. */
const SLOP = 10;
/** Dragging this close to the top or bottom of the screen scrolls. */
const EDGE = 110;
const MAX_SCROLL = 20;

/**
 * `base` with everything from `anchor` to `current` (in the order shown)
 * switched on or off: what a drag, or a Shift-click, selects.
 */
export function withRange(
  base: ReadonlySet<string>,
  order: readonly string[],
  anchor: string,
  current: string,
  on: boolean,
): Set<string> {
  const next = new Set(base);
  const a = order.indexOf(anchor);
  const b = order.indexOf(current);
  if (a < 0 || b < 0) return next;
  for (const id of order.slice(Math.min(a, b), Math.max(a, b) + 1)) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
}

interface Options {
  /** Holds the tiles, each marked `data-tile="<id>"`. */
  container: RefObject<HTMLElement | null>;
  /** Every tile's id, in the order shown. */
  order: string[];
  /** Taps select already (otherwise only press-and-hold starts here). */
  selecting: boolean;
  selected: ReadonlySet<string>;
  onSelect: (next: Set<string>) => void;
  /** A press-and-hold began selecting. */
  onStart?: () => void;
}

/**
 * Selecting many tiles in one go: drag across them with a mouse, or with a
 * finger press and hold (or start sideways) and then drag. Everything from
 * the first tile to the one under the pointer is selected, or unselected if
 * the first one was; near the top or bottom edge the page scrolls along.
 */
export function useDragSelect(options: Options) {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });

  const { container } = options;
  useEffect(() => {
    const root = container.current;
    if (!root) return;
    let press: {
      pointer: number;
      touch: boolean;
      id: string;
      x: number;
      y: number;
    } | null = null;
    let hold: ReturnType<typeof setTimeout> | undefined;
    let drag: {
      anchor: string;
      on: boolean;
      base: Set<string>;
      at: string;
    } | null = null;
    let x = 0;
    let y = 0;
    let frame = 0;
    /** The click that ends a drag or a hold isn't a tap. */
    let swallow = false;

    const tileAt = (target: Element | null) =>
      target && root.contains(target)
        ? (target.closest<HTMLElement>("[data-tile]")?.dataset.tile ?? null)
        : null;

    function extend() {
      if (!drag) return;
      const id = tileAt(document.elementFromPoint(x, y));
      if (!id || id === drag.at) return;
      drag.at = id;
      const { order, onSelect } = latest.current;
      onSelect(withRange(drag.base, order, drag.anchor, id, drag.on));
    }

    function scroll() {
      if (!drag) return;
      const up = EDGE - y;
      const down = y - (window.innerHeight - EDGE);
      const near = up > 0 ? -up : down > 0 ? down : 0;
      if (near !== 0) {
        window.scrollBy(0, Math.round((near / EDGE) * MAX_SCROLL));
        extend();
      }
      frame = requestAnimationFrame(scroll);
    }

    function begin() {
      if (!press || drag) return;
      clearTimeout(hold);
      const { selecting, selected, onSelect, onStart } = latest.current;
      const base = new Set(selecting ? selected : []);
      const on = !base.has(press.id);
      drag = { anchor: press.id, on, base, at: press.id };
      if (!selecting) onStart?.();
      onSelect(withRange(base, latest.current.order, press.id, press.id, on));
      if (press.touch) navigator.vibrate?.(10);
      frame = requestAnimationFrame(scroll);
    }

    function end() {
      clearTimeout(hold);
      cancelAnimationFrame(frame);
      if (drag) {
        swallow = true;
        setTimeout(() => (swallow = false), 60);
      }
      press = null;
      drag = null;
    }

    const onDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (press) return end(); // A second finger: not a selection.
      if (event.shiftKey) return;
      const id = tileAt(event.target as Element);
      if (!id) return;
      ({ clientX: x, clientY: y } = event);
      const touch = event.pointerType !== "mouse";
      press = { pointer: event.pointerId, touch, id, x, y };
      hold = setTimeout(begin, HOLD_MS);
    };
    const onMove = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.pointer) return;
      ({ clientX: x, clientY: y } = event);
      if (drag) return extend();
      const dx = Math.abs(x - press.x);
      const dy = Math.abs(y - press.y);
      if (Math.max(dx, dy) < SLOP) return;
      // Up and down scrolls on a touch screen; sideways can only select.
      if (latest.current.selecting && (!press.touch || dx > dy)) {
        begin();
        extend();
      } else end();
    };
    const onUp = (event: PointerEvent) => {
      if (press && event.pointerId === press.pointer) end();
    };
    // Once selecting has begun, the finger selects instead of scrolling.
    const onTouchMove = (event: TouchEvent) => {
      if (drag && event.cancelable) event.preventDefault();
    };
    const onClick = (event: MouseEvent) => {
      if (!swallow) return;
      swallow = false;
      event.preventDefault();
      event.stopPropagation();
    };
    // Android's long-press menu would cut the hold short.
    const onMenu = (event: Event) => {
      if (press?.touch) event.preventDefault();
    };

    root.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    root.addEventListener("touchmove", onTouchMove, { passive: false });
    root.addEventListener("click", onClick, true);
    root.addEventListener("contextmenu", onMenu);
    return () => {
      end();
      root.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      root.removeEventListener("touchmove", onTouchMove);
      root.removeEventListener("click", onClick, true);
      root.removeEventListener("contextmenu", onMenu);
    };
  }, [container]);
}
