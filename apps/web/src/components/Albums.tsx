import { useState } from "react";
import type { Album } from "@memoria/shared";
import { createAlbum } from "../lib/client/albums.ts";
import NameDialog from "./NameDialog.tsx";

/** The album list, newest change first, with a "New album" button. */
export default function Albums({ albums }: { albums: Album[] }) {
  const [naming, setNaming] = useState(false);

  return (
    <>
      <div className="mt-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Albums</h1>
        <button
          type="button"
          onClick={() => setNaming(true)}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-canvas"
        >
          New album
        </button>
      </div>

      {albums.length === 0 ? (
        <p className="mt-10 text-center text-fg-muted">
          No albums yet. Create one here, or in Photos tap Select, choose
          photos, then Add to album.
        </p>
      ) : (
        <ul className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
          {albums.map((album) => (
            <li key={album.id}>
              <a href={`/albums/${album.id}`} className="block">
                <span className="block aspect-square overflow-hidden rounded-xl bg-line">
                  {album.coverPhotoId && (
                    <img
                      src={`/api/photos/${album.coverPhotoId}/thumb`}
                      alt=""
                      loading="lazy"
                      className="size-full object-cover"
                    />
                  )}
                </span>
                <span className="mt-2 block truncate font-medium">
                  {album.name}
                </span>
                <span className="text-sm text-fg-muted">
                  {album.photoCount} photo{album.photoCount === 1 ? "" : "s"}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}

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
