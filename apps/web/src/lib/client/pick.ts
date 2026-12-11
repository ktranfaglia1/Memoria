import { detectType } from "./upload.ts";

/** Files the person chose or dropped, and whether any came from inside a folder. */
export interface Picked {
  files: File[];
  fromFolder: boolean;
}

/**
 * Folders bring along files that aren't photos: Google's .json sidecars,
 * iPhone .aae edit files, Thumbs.db, macOS "._" copies. Those are left out
 * without a row each; only their number is shown. Files chosen one by one are
 * all kept, so an unsupported one is listed as skipped with its reason.
 */
export function sortPicked({ files, fromFolder }: Picked): {
  files: File[];
  ignored: number;
} {
  if (!fromFolder) return { files, ignored: 0 };
  const kept = files.filter(
    (file) => !file.name.startsWith(".") && detectType(file.name, file.type),
  );
  return { files: kept, ignored: files.length - kept.length };
}

function fileOf(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

/** All of a folder's entries; readEntries returns them in batches until an empty one. */
async function childrenOf(
  entry: FileSystemDirectoryEntry,
): Promise<FileSystemEntry[]> {
  const reader = entry.createReader();
  const all: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (batch.length === 0) return all;
    all.push(...batch);
  }
}

/** The files in dropped entries, walking into folders (and their folders). */
export async function filesFromEntries(
  entries: FileSystemEntry[],
): Promise<Picked> {
  const files: File[] = [];
  let fromFolder = false;
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      files.push(await fileOf(entry as FileSystemFileEntry));
    } else if (entry.isDirectory) {
      fromFolder = true;
      for (const child of await childrenOf(entry as FileSystemDirectoryEntry)) {
        await walk(child);
      }
    }
  };
  for (const entry of entries) await walk(entry);
  return { files, fromFolder };
}

/**
 * What was dropped on the page. The entries must be taken before the drop
 * handler returns (the browser clears the list after that), so call this
 * synchronously in the handler and await the result afterwards.
 */
export function droppedFiles(data: DataTransfer): Promise<Picked> {
  const entries = [...data.items]
    .filter((item) => item.kind === "file")
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => entry != null);
  if (entries.length === 0) {
    return Promise.resolve({ files: [...data.files], fromFolder: false });
  }
  return filesFromEntries(entries);
}
