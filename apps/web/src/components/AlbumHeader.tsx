import { useEffect, useState } from "react";
import type { Album } from "@memoria/shared";
import { deleteAlbum, updateAlbum } from "../lib/client/albums.ts";
import { confirmDialog, showToast } from "../lib/client/dialogs.ts";
import NameDialog from "./NameDialog.tsx";

/** An album's name and count, with Rename and Delete. */
export default function AlbumHeader({ album }: { album: Album }) {
  const [name, setName] = useState(album.name);
  const [renaming, setRenaming] = useState(false);
  const [count, setCount] = useState(album.photoCount);

  // The gallery below reports photos removed from this album.
  useEffect(() => {
    const onRemoved = (event: Event) =>
      setCount((n) => Math.max(0, n - (event as CustomEvent<number>).detail));
    window.addEventListener("memoria:album-removed", onRemoved);
    return () => window.removeEventListener("memoria:album-removed", onRemoved);
  }, []);

  async function remove() {
    if (
      !(await confirmDialog({
        title: `Delete the album "${name}"?`,
        message: "Its photos stay in Photos; only the album goes.",
        confirmLabel: "Delete album",
        danger: true,
      }))
    ) {
      return;
    }
    try {
      await deleteAlbum(album.id);
      window.location.href = "/albums";
    } catch {
      showToast("Couldn't delete the album. Try again.", { tone: "error" });
    }
  }

  return (
    <div className="mt-7 px-1">
      <a href="/albums" className="text-sm text-fg-muted hover:text-fg">
        ‹ Albums
      </a>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="min-w-0 font-serif text-3xl font-medium break-words">
          {name}
        </h1>
        <div className="flex gap-4 text-sm">
          <button
            type="button"
            onClick={() => setRenaming(true)}
            className="font-medium"
          >
            Rename
          </button>
          <button
            type="button"
            onClick={() => void remove()}
            className="font-medium text-danger"
          >
            Delete
          </button>
        </div>
      </div>
      <p className="text-sm text-fg-muted">
        {count} photo{count === 1 ? "" : "s"}
      </p>
      {renaming && (
        <NameDialog
          title="Rename album"
          initial={name}
          submitLabel="Save"
          onSubmit={async (newName) => {
            const updated = await updateAlbum(album.id, { name: newName });
            setName(updated.name);
          }}
          onClose={() => setRenaming(false)}
        />
      )}
    </div>
  );
}
