/**
 * Little drawn prints for empty states, sign-in and the 404 page: a paper
 * border around a simple scene, in the app's colours (so they follow dark
 * mode). Decorative only; they render on the server too.
 */

export type Scene = "sun" | "sea" | "tree" | "heart" | "blank";

/** The picture inside a print, drawn in a 48×40 box. */
function SceneArt({ scene }: { scene: Scene }) {
  switch (scene) {
    case "sun":
      return (
        <>
          <circle cx="34" cy="12" r="6" className="fill-warn/55" />
          <path d="M0 40V28l12-9 10 8 9-6 17 12v7Z" className="fill-ok/45" />
        </>
      );
    case "sea":
      return (
        <>
          <circle cx="14" cy="11" r="5" className="fill-warn/50" />
          <path
            d="M0 26c4-3 8-3 12 0s8 3 12 0 8-3 12 0 8 3 12 0v14H0Z"
            className="fill-accent/35"
          />
          <path
            d="M0 32c4-3 8-3 12 0s8 3 12 0 8-3 12 0 8 3 12 0v8H0Z"
            className="fill-accent/45"
          />
        </>
      );
    case "tree":
      return (
        <>
          <path d="M0 40V33h48v7Z" className="fill-ok/40" />
          <path d="M23 34v-9h3v9Z" className="fill-fg-muted/60" />
          <circle cx="24.5" cy="18" r="9" className="fill-ok/55" />
        </>
      );
    case "heart":
      return (
        <path
          d="M24 33s-11-6.6-11-14.2A6.2 6.2 0 0 1 24 15a6.2 6.2 0 0 1 11 3.8C35 26.4 24 33 24 33Z"
          className="fill-heart/80"
        />
      );
    case "blank":
      return null;
  }
}

/** One print: 64 wide, 76 tall, with its scene. Place it with `x`, `y`, `rotate`. */
export function Print({
  scene = "sun",
  x = 0,
  y = 0,
  rotate = 0,
}: {
  scene?: Scene;
  x?: number;
  y?: number;
  rotate?: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate} 32 38)`}>
      <rect
        width="64"
        height="76"
        rx="2.5"
        className="fill-surface stroke-line"
        strokeWidth="1.5"
      />
      <svg x="8" y="8" width="48" height="40" viewBox="0 0 48 40">
        <rect width="48" height="40" rx="1" className="fill-accent-soft" />
        <SceneArt scene={scene} />
      </svg>
    </g>
  );
}

/** A single print as its own picture, for sign-in and the 404 page. */
export function PrintArt({
  scene,
  className,
}: {
  scene: Scene;
  className?: string;
}) {
  return (
    <svg
      viewBox="-4 -4 72 84"
      className={className}
      aria-hidden="true"
      style={{ filter: "drop-shadow(0 4px 10px rgb(43 36 28 / 0.12))" }}
    >
      <Print scene={scene} />
    </svg>
  );
}

const EMPTY: Record<
  "photos" | "favorites" | "albums" | "trash" | "filtered",
  { scenes: [Scene, Scene, Scene]; extra?: "dashed" | "tape" }
> = {
  photos: { scenes: ["sea", "tree", "sun"] },
  favorites: { scenes: ["blank", "sun", "heart"] },
  albums: { scenes: ["tree", "sea", "sun"], extra: "tape" },
  trash: { scenes: ["blank", "blank", "blank"], extra: "dashed" },
  filtered: { scenes: ["blank", "blank", "tree"] },
};

/** A small fan of prints above an empty state's words. */
export default function EmptyArt({
  kind,
  className = "mx-auto h-24 w-32",
}: {
  kind: keyof typeof EMPTY;
  className?: string;
}) {
  const { scenes, extra } = EMPTY[kind];
  return (
    <svg viewBox="0 0 160 120" className={className} aria-hidden="true">
      {extra === "dashed" ? (
        // Nothing deleted: an empty, dashed spot where prints would wait.
        <rect
          x="44"
          y="20"
          width="72"
          height="84"
          rx="4"
          fill="none"
          className="stroke-fg-muted/50"
          strokeWidth="2"
          strokeDasharray="6 5"
        />
      ) : (
        <>
          <Print scene={scenes[0]} x={22} y={24} rotate={-12} />
          <Print scene={scenes[1]} x={74} y={22} rotate={10} />
          <Print scene={scenes[2]} x={48} y={16} rotate={-2} />
          {extra === "tape" && (
            <rect
              x="68"
              y="10"
              width="24"
              height="9"
              rx="1"
              transform="rotate(-6 80 14)"
              className="fill-warn-soft"
              opacity="0.9"
            />
          )}
        </>
      )}
    </svg>
  );
}
