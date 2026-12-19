import { useEffect, useRef, useState } from "react";
import { derivativeUrl, type Album } from "@memoria/shared";
import {
  changeAlbumPhotos,
  createAlbum,
  fetchAlbums,
} from "../lib/client/albums.ts";
import { countItems, countMedia, type Item } from "../lib/counts.ts";
import NameDialog from "./NameDialog.tsx";

interface Props {
  photos: ({ id: string } & Item)[];
  onDone: (message: string) => void;
  onClose: () => void;
}

/** Bottom sheet: add the selected photos to an album, or to a new one. */
export default function AlbumPicker({ photos, onDone, onClose }: Props) {
  const photoIds = photos.map((photo) => photo.id);
  const ref = useRef<HTMLDialogElement>(null);
  const [albums, setAlbums] = useState<Album[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [naming, setNaming] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
    fetchAlbums()
      // In the demo, guests can't add to the sample albums.
      .then((all) => setAlbums(all.filter((album) => !album.sample)))
      .catch(() => setError("Couldn't load albums."));
  }, []);

  async function addTo(album: Pick<Album, "id" | "name">) {
    setBusy(true);
    setError(null);
    try {
      const added = await changeAlbumPhotos(album.id, "add", photoIds);
      const already = photoIds.length - added;
      onDone(
        // Which ones were there already isn't known, only how many.
        already > 0
          ? `Added ${added} to ${album.name} (${already} already there)`
          : `Added ${countItems(photos)} to ${album.name}`,
      );
      ref.current?.close();
    } catch {
      setError("Couldn't add them. Try again.");
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="mx-auto mt-auto mb-0 max-h-[80dvh] w-full max-w-lg rounded-t-2xl border border-line bg-surface p-0 text-fg backdrop:bg-black/50"
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="font-serif text-lg font-medium">
          Add {countItems(photos)} to…
        </h2>
        <button
          type="button"
          onClick={() => ref.current?.close()}
          className="text-sm"
        >
          Cancel
        </button>
      </div>
      <ul className="divide-y divide-line overflow-y-auto pb-[env(safe-area-inset-bottom)]">
        <li>
          <button
            type="button"
            disabled={busy}
            onClick={() => setNaming(true)}
            className="w-full px-4 py-3 text-left font-medium text-accent"
          >
            + New album
          </button>
        </li>
        {albums === null && !error && (
          <li className="px-4 py-3 text-sm text-fg-muted">Loading…</li>
        )}
        {albums?.map((album) => (
          <li key={album.id}>
            <button
              type="button"
              disabled={busy}
              onClick={() => void addTo(album)}
              className="flex w-full items-center gap-3 px-4 py-2 text-left"
            >
              <span className="size-12 shrink-0 overflow-hidden rounded-md bg-line">
                {album.coverPhotoId && (
                  <img
                    src={derivativeUrl(
                      "thumb",
                      album.coverPhotoId,
                      album.coverRotation,
                    )}
                    alt=""
                    className="size-full object-cover"
                  />
                )}
              </span>
              <span className="min-w-0">
                <span className="line-clamp-2 [overflow-wrap:anywhere]">
                  {album.name}
                </span>
                <span className="text-xs text-fg-muted">
                  {countMedia(
                    album.photoCount - album.videoCount,
                    album.videoCount,
                  )}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="px-4 pb-4 text-sm text-danger">
          {error}
        </p>
      )}
      {naming && (
        <NameDialog
          title="New album"
          submitLabel="Create and add"
          onSubmit={async (name) => {
            const album = await createAlbum(name);
            await addTo(album);
          }}
          onClose={() => setNaming(false)}
        />
      )}
    </dialog>
  );
}
