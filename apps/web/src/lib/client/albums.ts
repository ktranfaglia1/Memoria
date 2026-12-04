import { Album, AlbumList, type AlbumPhotosRequest } from "@memoria/shared";
import { HttpError } from "./upload.ts";

async function call(path: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
  if (!response.ok) {
    let message = response.statusText;
    try {
      message =
        ((await response.json()) as { error?: string }).error ?? message;
    } catch {
      // keep statusText
    }
    throw new HttpError(response.status, message);
  }
  return response.json();
}

export async function fetchAlbums(): Promise<Album[]> {
  return AlbumList.parse(await call("/api/albums")).albums;
}

export async function createAlbum(name: string): Promise<Album> {
  return Album.parse(
    await call("/api/albums", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  );
}

export async function updateAlbum(
  id: string,
  changes: { name?: string; coverPhotoId?: string | null },
): Promise<Album> {
  return Album.parse(
    await call(`/api/albums/${id}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    }),
  );
}

export async function deleteAlbum(id: string): Promise<void> {
  await call(`/api/albums/${id}`, { method: "DELETE" });
}

export async function changeAlbumPhotos(
  id: string,
  action: AlbumPhotosRequest["action"],
  photoIds: string[],
): Promise<number> {
  let changed = 0;
  for (let i = 0; i < photoIds.length; i += 500) {
    const body: AlbumPhotosRequest = {
      action,
      photoIds: photoIds.slice(i, i + 500),
    };
    const result = (await call(`/api/albums/${id}/photos`, {
      method: "POST",
      body: JSON.stringify(body),
    })) as { changed: number };
    changed += result.changed;
  }
  return changed;
}
