import { memo, type MouseEvent as ReactMouseEvent } from "react";
import { derivativeUrl, isVideoType, type GalleryPhoto } from "@memoria/shared";
import { formatDuration } from "../lib/client/duration.ts";
import { tileGrid } from "../lib/client/layout.ts";
import {
  monthHeight,
  type MonthGroup,
  type TileLayout,
} from "../lib/client/months.ts";
import Heart from "./Heart.tsx";
import { SelectMark, selectedFrame, selectedPhoto } from "./SelectBar.tsx";

interface Props {
  group: MonthGroup;
  /** Every photo of this month is on the page, not just the ones so far. */
  complete: boolean;
  /** Null until the grid has been measured. */
  layout: TileLayout | null;
  selecting: boolean;
  selected: ReadonlySet<string>;
  /** Asking the server for photos to select. */
  gathering: boolean;
  onTile: (id: string, event: ReactMouseEvent) => void;
  onMonth: (photos: GalleryPhoto[], on: boolean, complete: boolean) => void;
}

/**
 * One month of the photo grid. A long library has thousands of photos on the
 * page, so a month is drawn again only when something in it changed (see
 * unchanged), and the browser skips the months that are off the screen.
 */
function GalleryMonth({
  group,
  complete,
  layout,
  selecting,
  selected,
  gathering,
  onTile,
  onMonth,
}: Props) {
  const { month, year, photos } = group;
  const on = selecting && photos.every((photo) => selected.has(photo.id));
  return (
    <section
      data-year={year}
      className="mt-4 scroll-mt-0 first:mt-0"
      style={
        layout
          ? {
              contentVisibility: "auto",
              height: monthHeight(photos.length, layout),
            }
          : undefined
      }
    >
      <h2 className="sticky top-0 z-10 h-12 bg-canvas/90 px-1 pt-3 pb-2 backdrop-blur">
        <span className="font-serif text-lg font-medium">{month}</span>{" "}
        <span className="text-sm text-fg-muted">{year}</span>
        {selecting && (
          <button
            type="button"
            disabled={gathering}
            onClick={() => onMonth(photos, !on, complete)}
            aria-label={`${on ? "Clear" : "Select"} ${month} ${year}`}
            className="hit-area ml-3 text-sm font-medium text-accent"
          >
            {on ? "Clear" : "Select month"}
          </button>
        )}
      </h2>
      <ul className={tileGrid}>
        {photos.map((photo) => (
          <Tile
            key={photo.id}
            photo={photo}
            selecting={selecting}
            selected={selecting && selected.has(photo.id)}
            onTile={onTile}
          />
        ))}
      </ul>
    </section>
  );
}

/** Nothing in this month would look or act differently. */
function unchanged(before: Props, after: Props): boolean {
  const a = before.group.photos;
  const b = after.group.photos;
  return (
    before.complete === after.complete &&
    before.layout === after.layout &&
    before.selecting === after.selecting &&
    before.gathering === after.gathering &&
    before.onTile === after.onTile &&
    before.onMonth === after.onMonth &&
    a.length === b.length &&
    a.every((photo, i) => photo === b[i]) &&
    (before.selected === after.selected ||
      a.every(({ id }) => before.selected.has(id) === after.selected.has(id)))
  );
}

export default memo(GalleryMonth, unchanged);

const Tile = memo(function Tile({
  photo,
  selecting,
  selected,
  onTile,
}: {
  photo: GalleryPhoto;
  selecting: boolean;
  selected: boolean;
  onTile: Props["onTile"];
}) {
  return (
    <li
      data-tile={photo.id}
      className={`relative rounded-[4px] transition-colors select-none [-webkit-touch-callout:none] ${
        selecting ? "touch-pan-y" : ""
      } ${selected ? selectedFrame : ""}`}
    >
      {/* The outline is inside: a month clips what sticks out of it. */}
      <button
        type="button"
        onClick={(event) => onTile(photo.id, event)}
        className={`block aspect-square w-full overflow-hidden rounded-[3px] bg-line transition-transform duration-150 focus-visible:-outline-offset-2 ${
          selected ? selectedPhoto : ""
        }`}
        aria-label={`${selecting ? "Select" : "Open"} ${photo.originalName}`}
        aria-pressed={selecting ? selected : undefined}
      >
        {photo.hasThumb ? (
          <img
            src={derivativeUrl("thumb", photo.id, photo.rotation)}
            data-develop=""
            alt=""
            draggable={false}
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
        ) : (
          <span
            className="flex size-full items-center justify-center text-fg-muted/60"
            title={photo.originalName}
          >
            <PhotoGlyph />
          </span>
        )}
      </button>
      {isVideoType(photo.contentType) && (
        <span
          role="img"
          aria-label={
            photo.durationMs === null
              ? "Video"
              : `Video, ${formatDuration(photo.durationMs)}`
          }
          className="pointer-events-none absolute right-1.5 bottom-1 flex items-center gap-0.5 text-[0.6875rem] font-semibold text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.7)]"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-3"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M8 5.5v13l11-6.5-11-6.5Z" />
          </svg>
          {photo.durationMs !== null && formatDuration(photo.durationMs)}
        </span>
      )}
      {photo.favorite && !selecting && (
        <span
          role="img"
          aria-label="Favorite"
          className="pointer-events-none absolute bottom-1 left-1.5 text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]"
        >
          <Heart filled className="size-4" />
        </span>
      )}
      {selecting && <SelectMark on={selected} />}
    </li>
  );
});

function PhotoGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-7"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
      <path d="M3.5 16l4.5-4.5 4 4 2.5-2.5 6 6" />
      <circle cx="15.5" cy="9.5" r="1.5" />
    </svg>
  );
}
