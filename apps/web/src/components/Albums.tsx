import { useState } from "react";
import { TRASH_DAYS, derivativeUrl, type Album } from "@memoria/shared";
import { createAlbum } from "../lib/client/albums.ts";
import { countMedia } from "../lib/counts.ts";
import EmptyArt from "./Doodle.tsx";
import Heart from "./Heart.tsx";
import NameDialog from "./NameDialog.tsx";

/**
 * The album list, newest change first, with a "New album" button. Favorites
 * is always the first tile and Recently deleted the last; neither can be
 * renamed or deleted.
 */
export default function Albums({
  albums,
  deleted,
  favorites,
  demo = false,
}: {
  albums: Album[];
  /** Everyone's favorites, always the first tile. */
  favorites: {
    count: number;
    videos: number;
    cover: { id: string; rotation: number } | null;
  };
  /** What's in Recently deleted. */
  deleted: { count: number; videos: number };
  /** The demo puts deleted photos back overnight. */
  demo?: boolean;
}) {
  const [naming, setNaming] = useState(false);

  return (
    <>
      <div className="mt-7 flex items-center justify-between">
        <h1 className="font-serif text-3xl font-medium">Albums</h1>
        <button
          type="button"
          onClick={() => setNaming(true)}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-on-accent"
        >
          New album
        </button>
      </div>

      {albums.length === 0 && (
        <div className="mt-10 text-center">
          <EmptyArt kind="albums" />
          <p className="mt-4 font-serif text-xl">No albums yet.</p>
          <p className="mx-auto mt-2 max-w-xs text-sm text-fg-muted">
            Gather photos from a trip, a birthday or a season. Create one here,
            or in Photos tap Select, choose photos, then Add to album.
          </p>
        </div>
      )}

      <ul className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(min(9rem,42%),1fr))] gap-x-6 gap-y-8 px-1 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
        <li>
          <a href="/albums/favorites" className="group block">
            <span
              className={`block ${favorites.count > 1 ? "print-stack" : ""}`}
            >
              <span className="relative block print transition-transform group-hover:-translate-y-0.5">
                {favorites.cover ? (
                  <>
                    <img
                      src={derivativeUrl(
                        "thumb",
                        favorites.cover.id,
                        favorites.cover.rotation,
                      )}
                      alt=""
                      data-develop=""
                      loading="lazy"
                      className="aspect-square w-full rounded-[2px] object-cover"
                    />
                    <Heart
                      filled
                      className="absolute bottom-3 left-3 size-6 text-white drop-shadow-[0_1px_3px_rgb(0_0_0/0.6)]"
                    />
                  </>
                ) : (
                  <span className="flex aspect-square w-full items-center justify-center rounded-[2px] bg-line/60 text-fg-muted/60">
                    <Heart filled={false} className="size-8" />
                  </span>
                )}
              </span>
            </span>
            <span className="mt-3 line-clamp-2 font-serif text-lg leading-tight font-medium [overflow-wrap:anywhere]">
              Favorites
            </span>
            <span className="text-sm text-fg-muted">
              {countMedia(favorites.count - favorites.videos, favorites.videos)}
            </span>
          </a>
        </li>
        {albums.map((album) => (
          <li key={album.id}>
            <a href={`/albums/${album.id}`} className="group block">
              <span
                className={`block ${album.photoCount > 1 ? "print-stack" : ""}`}
              >
                <span className="block print transition-transform group-hover:-translate-y-0.5">
                  {album.coverPhotoId ? (
                    <img
                      src={derivativeUrl(
                        "thumb",
                        album.coverPhotoId,
                        album.coverRotation,
                      )}
                      alt=""
                      data-develop=""
                      loading="lazy"
                      className="aspect-square w-full rounded-[2px] object-cover"
                    />
                  ) : (
                    <span className="flex aspect-square w-full items-center justify-center rounded-[2px] bg-line/60 text-fg-muted/60">
                      <svg
                        viewBox="0 0 24 24"
                        className="size-8"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <rect x="6.5" y="7.5" width="14" height="12" rx="2" />
                        <path d="M3.5 15.5V6a2 2 0 0 1 2-2h11" />
                      </svg>
                    </span>
                  )}
                </span>
              </span>
              <span className="mt-3 line-clamp-2 font-serif text-lg leading-tight font-medium [overflow-wrap:anywhere]">
                {album.name}
              </span>
              <span className="text-sm text-fg-muted">
                {countMedia(
                  album.photoCount - album.videoCount,
                  album.videoCount,
                )}
              </span>
            </a>
          </li>
        ))}
        <li>
          <a href="/trash" className="group block">
            {/* Padded like a print, so its name lines up with the albums'. */}
            <span className="block p-1">
              <span className="flex aspect-square w-full items-center justify-center rounded-[3px] border-2 border-dashed border-line text-fg-muted transition-colors group-hover:border-fg-muted">
                <svg
                  viewBox="0 0 24 24"
                  className="size-9"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l.8 11.2a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.5 7" />
                </svg>
              </span>
            </span>
            <span className="mt-3 line-clamp-2 font-serif text-lg leading-tight font-medium [overflow-wrap:anywhere]">
              Recently deleted
            </span>
            <span className="text-sm text-fg-muted">
              {deleted.count === 0
                ? "Empty"
                : `${countMedia(deleted.count - deleted.videos, deleted.videos)} · ${demo ? "back overnight" : `kept ${TRASH_DAYS} days`}`}
            </span>
          </a>
        </li>
      </ul>

      {naming && (
        <NameDialog
          title="New album"
          submitLabel="Create"
          onSubmit={async (name) => {
            const album = await createAlbum(name);
            window.location.href = `/albums/${album.id}`;
          }}
          onClose={() => setNaming(false)}
        />
      )}
    </>
  );
}
