import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  GalleryPage,
  cursorBefore,
  isVideoType,
  type GalleryPhoto,
  derivativeUrl,
} from "@memoria/shared";
import { changeAlbumPhotos, updateAlbum } from "../lib/client/albums.ts";
import { setFavorite } from "../lib/client/favorites.ts";
import { formatDuration } from "../lib/client/duration.ts";
import { changeTrash } from "../lib/client/trash.ts";
import { confirmDialog, showToast } from "../lib/client/dialogs.ts";
import AlbumPicker from "./AlbumPicker.tsx";
import EmptyArt from "./Doodle.tsx";
import Heart from "./Heart.tsx";
import { ToolIcon, toolClass } from "./Tool.tsx";
import YearScrubber from "./YearScrubber.tsx";
import { tileGrid } from "../lib/client/layout.ts";
import Viewer from "./Viewer.tsx";

const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long" });

/** Photos grouped under month headings, in the order given (newest first). */
function byMonth(photos: GalleryPhoto[]) {
  const groups: {
    key: string;
    month: string;
    year: number;
    items: { photo: GalleryPhoto; index: number }[];
  }[] = [];
  photos.forEach((photo, index) => {
    const date = new Date(photo.date);
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    const group = groups.at(-1);
    if (group?.key === key) group.items.push({ photo, index });
    else {
      groups.push({
        key,
        month: monthFormat.format(date),
        year: date.getFullYear(),
        items: [{ photo, index }],
      });
    }
  });
  return groups;
}

interface Props {
  /** Show only this album's photos, with album actions instead of "Add to album". */
  albumId?: string;
  /** Photos from around this date in earlier years, shown above the grid. */
  memories?: GalleryPhoto[];
  /** The main library's filter, from the page URL (`?show=favorites`, `?by=`). */
  filter?: { favorites?: boolean; by?: string };
  /** People who have uploaded photos, for the "Added by" chips. */
  people?: { id: string; name: string }[];
  /** Years that have photos (newest first), for the year scrubber. */
  years?: number[];
  /** Admins may delete anyone's photos; others only their own. */
  isAdmin?: boolean;
  /**
   * The demo: visitors may delete any photo (it comes back within the hour)
   * but not rotate one.
   */
  demo?: boolean;
  /** A photo linked to directly (?photo=<id>), opened on arrival. */
  openPhoto?: GalleryPhoto;
}

/** Newest first, the gallery's order. */
function byDateDesc(a: GalleryPhoto, b: GalleryPhoto) {
  return b.date - a.date || (b.id > a.id ? 1 : b.id < a.id ? -1 : 0);
}

/** The cursor naming a photo: what the server pages from. */
const keyOf = (photo: GalleryPhoto) => `${photo.date}_${photo.id}`;

export default function Gallery({
  albumId,
  memories: initialMemories = [],
  filter = {},
  people = [],
  years = [],
  isAdmin = false,
  demo = false,
  openPhoto,
}: Props) {
  const [memories, setMemories] = useState(initialMemories);
  const [linked, setLinked] = useState<GalleryPhoto[]>(
    openPhoto ? [openPhoto] : [],
  );
  /** Changes to a photo reach it wherever it's shown above the grid. */
  const updateOthers = (update: (list: GalleryPhoto[]) => GalleryPhoto[]) => {
    setMemories(update);
    setLinked(update);
  };
  const filtered = Boolean(filter.favorites || filter.by);
  const [selecting, setSelecting] = useState(false);
  // The album header's Select button.
  useEffect(() => {
    const onSelect = () => setSelecting(true);
    window.addEventListener("memoria:select", onSelect);
    return () => window.removeEventListener("memoria:select", onSelect);
  }, []);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [picking, setPicking] = useState(false);
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{
    list: "all" | "memories" | "linked";
    index: number;
  } | null>(openPhoto ? { list: "linked", index: 0 } : null);
  /** After jumping to a year: the newest photo shown, while newer ones exist. */
  const [newerCursor, setNewerCursor] = useState<string | null>(null);
  const [currentYear, setCurrentYear] = useState<number | null>(null);
  const loadingRef = useRef(false);
  const loadingNewerRef = useRef(false);
  /** Bumped by each jump, so pages requested before it are dropped. */
  const generationRef = useRef(0);
  /** Page height before newer photos were added above, to keep the view still. */
  const heightBeforePrependRef = useRef<number | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  /** Fetches one page with this gallery's filter; null if signed out. */
  const fetchPage = useCallback(
    async (params: Record<string, string>) => {
      const query = new URLSearchParams(params);
      if (albumId) query.set("album", albumId);
      if (filter.favorites) query.set("favorites", "1");
      if (filter.by) query.set("by", filter.by);
      const response = await fetch(`/api/photos?${query}`);
      if (response.status === 401) {
        window.location.href = "/sign-in";
        return null;
      }
      if (!response.ok) throw new Error(response.statusText);
      return GalleryPage.parse(await response.json());
    },
    [albumId, filter.favorites, filter.by],
  );

  const loadMore = useCallback(async () => {
    if (loadingRef.current || done) return;
    loadingRef.current = true;
    const generation = generationRef.current;
    setLoading(true);
    setError(null);
    try {
      const page = await fetchPage(cursor ? { cursor } : {});
      if (!page || generation !== generationRef.current) return;
      setPhotos((all) => [...all, ...page.photos]);
      setCursor(page.nextCursor);
      setDone(page.nextCursor === null);
    } catch {
      setError("Couldn't load photos. Check your connection.");
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [cursor, done, fetchPage]);

  /** Scrolling back up after a jump: adds the next newer page above. */
  const loadNewer = useCallback(async () => {
    if (!newerCursor || loadingNewerRef.current || open) return;
    loadingNewerRef.current = true;
    const generation = generationRef.current;
    try {
      const page = await fetchPage({ newer: newerCursor });
      if (!page || generation !== generationRef.current) return;
      heightBeforePrependRef.current = document.documentElement.scrollHeight;
      setPhotos((all) => [...page.photos, ...all]);
      setNewerCursor(page.nextCursor);
    } catch {
      // Scrolling up again retries.
    } finally {
      loadingNewerRef.current = false;
    }
  }, [newerCursor, open, fetchPage]);

  // Keep what's on screen in place when photos are added above it (Safari
  // doesn't do this by itself).
  useLayoutEffect(() => {
    const before = heightBeforePrependRef.current;
    if (before === null) return;
    heightBeforePrependRef.current = null;
    window.scrollBy(0, document.documentElement.scrollHeight - before);
  }, [photos]);

  /** Shows `year`: scrolls to it if loaded, else restarts the grid there. */
  async function jumpTo(year: number) {
    const loaded = gridRef.current?.querySelector<HTMLElement>(
      `[data-year="${year}"]`,
    );
    if (loaded) {
      loaded.scrollIntoView({ block: "start" });
      return;
    }
    const generation = ++generationRef.current;
    loadingRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const page = await fetchPage({
        cursor: cursorBefore(new Date(year + 1, 0, 1).getTime()),
      });
      if (!page || generation !== generationRef.current) return;
      setPhotos(page.photos);
      setCursor(page.nextCursor);
      setDone(page.nextCursor === null);
      setNewerCursor(page.photos[0] ? keyOf(page.photos[0]) : null);
      requestAnimationFrame(() =>
        gridRef.current?.scrollIntoView({ block: "start" }),
      );
    } catch {
      setError("Couldn't load photos. Check your connection.");
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }

  // Load newer photos as the top of the grid comes back into view.
  useEffect(() => {
    const sentinel = topSentinelRef.current;
    if (!sentinel || !newerCursor) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadNewer();
      },
      { rootMargin: "800px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadNewer, newerCursor]);

  // Which year is at the top of the screen, for the scrubber.
  useEffect(() => {
    if (years.length < 2) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const sections = [
        ...(gridRef.current?.querySelectorAll<HTMLElement>("[data-year]") ??
          []),
      ];
      // At the very bottom, the oldest year can be too short to reach the
      // top of the screen; it's still the one being looked at.
      const atBottom =
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 4;
      const last = sections.at(-1);
      if (done && atBottom && last) {
        setCurrentYear(Number(last.dataset.year));
        return;
      }
      for (const section of sections) {
        if (section.getBoundingClientRect().bottom > 80) {
          setCurrentYear(Number(section.dataset.year));
          return;
        }
      }
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [years.length, photos, done]);

  // Load the first page, then the next whenever the bottom comes into view.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || done || error) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: "1200px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMore, done, error]);

  // The back button closes the viewer.
  useEffect(() => {
    const onPop = () => setOpen(null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function openViewer(index: number, list: "all" | "memories" = "all") {
    history.pushState({ viewer: true }, "");
    setOpen({ list, index });
  }
  function closeViewer() {
    if (history.state?.viewer) history.back();
    else setOpen(null);
    // Done with a linked photo: drop ?photo= so a reload doesn't reopen it.
    const url = new URL(window.location.href);
    if (url.searchParams.has("photo")) {
      url.searchParams.delete("photo");
      history.replaceState(history.state, "", url);
    }
  }

  function toggle(id: string) {
    setSelected((all) => {
      const next = new Set(all);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }
  const flash = (
    message: string,
    undo?: () => void,
    link?: { href: string; label: string },
  ) => showToast(message, { undo, link });
  const fail = (message: string) => showToast(message, { tone: "error" });

  const canDelete = (photo: GalleryPhoto) => photo.mine || isAdmin || demo;

  /**
   * Moves photos to Recently deleted after asking, with Undo in the message.
   * Returns whether anything was deleted.
   */
  async function deletePhotos(chosen: GalleryPhoto[]): Promise<boolean> {
    const removable = chosen.filter(canDelete);
    const others = chosen.length - removable.length;
    if (removable.length === 0) {
      flash("Only the person who added these, or an admin, can delete them.");
      return false;
    }
    const n = removable.length;
    const what = n === 1 ? "this photo" : `${n} photos`;
    if (
      !(await confirmDialog({
        title: `Delete ${what}?`,
        message: `${n === 1 ? "It" : "They"} can be restored from Recently deleted for 30 days.`,
        confirmLabel: "Delete",
        danger: true,
      }))
    ) {
      return false;
    }
    const removedIds = new Set(removable.map((p) => p.id));
    try {
      await changeTrash("trash", [...removedIds]);
    } catch {
      fail("Couldn't delete. Check your connection and try again.");
      return false;
    }
    const removedMemories = memories.filter((p) => removedIds.has(p.id));
    const removedFromGrid = photos.filter((p) => removedIds.has(p.id));
    setPhotos((all) => all.filter((p) => !removedIds.has(p.id)));
    updateOthers((all) => all.filter((p) => !removedIds.has(p.id)));
    if (albumId) {
      window.dispatchEvent(
        new CustomEvent("memoria:album-removed", { detail: n }),
      );
    }
    stopSelecting();
    const note =
      others > 0
        ? ` ${others} added by someone else ${others === 1 ? "was" : "were"} left alone.`
        : "";
    const moved = n === 1 ? "Photo" : `${n} photos`;
    flash(
      `${moved} moved to Recently deleted.${note}`,
      () => {
        void (async () => {
          try {
            await changeTrash("restore", [...removedIds]);
            setPhotos((all) => [...all, ...removedFromGrid].sort(byDateDesc));
            setMemories((all) => [...all, ...removedMemories].sort(byDateDesc));
            if (albumId) {
              window.dispatchEvent(
                new CustomEvent("memoria:album-removed", { detail: -n }),
              );
            }
            flash(n === 1 ? "Photo restored." : `${n} photos restored.`);
          } catch {
            fail("Couldn't undo. Find them in Albums → Recently deleted.");
          }
        })();
      },
      { href: "/trash", label: "View" },
    );
    return true;
  }

  async function removeFromAlbum() {
    if (!albumId) return;
    const ids = [...selected];
    try {
      const removed = await changeAlbumPhotos(albumId, "remove", ids);
      setPhotos((all) => all.filter((p) => !selected.has(p.id)));
      // Lets the album header update its photo count.
      window.dispatchEvent(
        new CustomEvent("memoria:album-removed", { detail: removed }),
      );
      stopSelecting();
      flash(
        `Removed ${removed} photo${removed === 1 ? "" : "s"} from the album. They're still in Photos.`,
      );
    } catch {
      fail("Couldn't remove the photos. Try again.");
    }
  }

  const selectedPhotos = photos.filter((p) => selected.has(p.id));
  const allSelected = photos.length > 0 && selected.size >= photos.length;
  const selectedAllFavorite =
    selectedPhotos.length > 0 && selectedPhotos.every((p) => p.favorite);

  /** Hearts the selected photos, or un-hearts them if all already are. */
  async function favoriteSelected() {
    const value = !selectedAllFavorite;
    const n = selectedPhotos.length;
    stopSelecting();
    const saved = await Promise.all(
      selectedPhotos.map((p) => toggleFavorite(p.id, value)),
    );
    // A failure has already said so.
    if (saved.includes(false)) return;
    flash(
      value
        ? `${n === 1 ? "Photo" : `${n} photos`} added to favorites.`
        : `${n === 1 ? "Photo" : `${n} photos`} removed from favorites.`,
    );
  }

  /**
   * Hearts or un-hearts a photo right away; puts it back if saving fails.
   * Returns whether it saved.
   */
  async function toggleFavorite(
    id: string,
    favorite: boolean,
  ): Promise<boolean> {
    const apply = (value: boolean) => {
      const update = (list: GalleryPhoto[]) =>
        list.map((p) => (p.id === id ? { ...p, favorite: value } : p));
      setPhotos(update);
      updateOthers(update);
    };
    apply(favorite);
    try {
      await setFavorite(id, favorite);
      return true;
    } catch {
      apply(!favorite);
      fail("Couldn't save that. Check your connection and try again.");
      return false;
    }
  }

  async function setCover() {
    if (!albumId || selected.size !== 1) return;
    try {
      await updateAlbum(albumId, { coverPhotoId: [...selected][0]! });
      stopSelecting();
      flash("Album cover updated.");
    } catch {
      fail("Couldn't set the cover. Try again.");
    }
  }

  const viewing =
    open?.list === "memories"
      ? memories
      : open?.list === "linked"
        ? linked
        : photos;

  const empty = done && photos.length === 0;
  const emptyState = albumId ? (
    <div className="mt-12 text-center">
      <EmptyArt kind="photos" />
      <p className="mt-4 font-serif text-xl">Nothing in this album yet.</p>
      <p className="mt-2 text-sm text-fg-muted">
        In Photos, tap Select, choose photos, then Add to album.
      </p>
      <a
        href="/"
        className="mt-4 inline-block rounded-xl bg-accent px-5 py-3 font-semibold text-on-accent"
      >
        Go to Photos
      </a>
    </div>
  ) : filter.favorites ? (
    <div className="mt-12 text-center">
      <EmptyArt kind="favorites" />
      <p className="mt-4 font-serif text-xl">No favorites yet.</p>
      <p className="mx-auto mt-2 max-w-xs text-sm text-fg-muted">
        Open a photo and tap the heart to keep it here. Only you see your
        favorites.
      </p>
    </div>
  ) : filtered ? (
    <div className="mt-12 text-center">
      <EmptyArt kind="filtered" />
      <p className="mt-4 font-serif text-xl">No photos here.</p>
    </div>
  ) : (
    <div className="mt-12 text-center">
      <EmptyArt kind="photos" />
      {demo ? (
        <>
          <p className="mt-4 font-serif text-xl">The samples are away.</p>
          <p className="mt-2 text-sm text-fg-muted">
            Deleted photos come back within the hour.
          </p>
        </>
      ) : (
        <>
          <p className="mt-4 font-serif text-xl">The first photos go here.</p>
          <p className="mt-2 text-sm text-fg-muted">
            Add some from your phone and everyone will see them.
          </p>
          <a
            href="/upload"
            className="mt-4 inline-block rounded-xl bg-accent px-5 py-3 font-semibold text-on-accent"
          >
            Upload photos
          </a>
        </>
      )}
    </div>
  );

  // The year scrubber sits beside the gallery from tablet size up, in a
  // gutter of its own (kept while selecting, when it hides, so nothing shifts).
  const scrubber = years.length >= 2;

  return (
    <div className={scrubber ? "sm:pr-16" : undefined}>
      {memories.length > 0 && !albumId && !filtered && (
        <Memories
          photos={memories}
          onOpen={(index) => openViewer(index, "memories")}
        />
      )}
      {/* In an album, Slideshow and Select sit by its name (AlbumHeader). */}
      <div
        className={`mt-4 items-center justify-end gap-2 px-1 text-sm sm:gap-4 ${
          albumId && !selecting ? "hidden" : "flex"
        }`}
      >
        {!albumId && !selecting && (photos.length > 0 || filtered) && (
          <FilterChips filter={filter} people={people} />
        )}
        {selecting ? (
          <>
            <span className="mr-auto text-fg-muted" aria-live="polite">
              {selected.size === 0
                ? "Tap photos to select them"
                : `${selected.size} selected`}
            </span>
            {photos.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setSelected(
                    allSelected ? new Set() : new Set(photos.map((p) => p.id)),
                  )
                }
                className="font-medium text-accent"
              >
                {allSelected ? "Select none" : "Select all"}
              </button>
            )}
            <button
              type="button"
              onClick={stopSelecting}
              className="font-medium"
            >
              Done
            </button>
          </>
        ) : (
          photos.length > 0 && (
            <>
              <a
                href={slideshowHref(albumId, filter)}
                className={toolClass}
                title="Slideshow"
              >
                <ToolIcon>
                  <rect x="3.5" y="5" width="17" height="12" rx="2" />
                  <path d="m10.5 8.5 4 2.5-4 2.5Z" />
                  <path d="M8.5 20h7" />
                </ToolIcon>
                <span className="max-sm:sr-only">Slideshow</span>
              </a>
              <button
                type="button"
                onClick={() => setSelecting(true)}
                className={toolClass}
                title="Select"
              >
                <ToolIcon>
                  <circle cx="12" cy="12" r="8.5" />
                  <path d="m8.5 12.5 2.5 2.5 4.5-5" />
                </ToolIcon>
                <span className="max-sm:sr-only">Select</span>
              </button>
            </>
          )
        )}
      </div>
      {empty && emptyState}
      <div ref={gridRef} className="scroll-mt-2 max-sm:-mx-2">
        <div ref={topSentinelRef} className="h-px" />
        {newerCursor && (
          <p className="py-4 text-center text-sm text-fg-muted">
            Loading newer photos…
          </p>
        )}
        {byMonth(photos).map((group) => (
          <section
            key={group.key}
            data-year={group.year}
            className="mt-4 scroll-mt-0 first:mt-0"
          >
            <h2 className="sticky top-0 z-10 bg-canvas/90 px-1 pt-3 pb-2 backdrop-blur">
              <span className="font-serif text-lg font-medium">
                {group.month}
              </span>{" "}
              <span className="text-sm text-fg-muted">{group.year}</span>
            </h2>
            <ul className={tileGrid}>
              {group.items.map(({ photo, index }) => (
                <li
                  key={photo.id}
                  className={`relative rounded-[4px] transition-colors ${
                    selecting && selected.has(photo.id) ? "bg-accent-soft" : ""
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      selecting ? toggle(photo.id) : openViewer(index)
                    }
                    className={`block aspect-square w-full overflow-hidden rounded-[3px] bg-line transition-transform duration-150 ${
                      selecting && selected.has(photo.id) ? "scale-[0.86]" : ""
                    }`}
                    aria-label={
                      selecting
                        ? `Select ${photo.originalName}`
                        : `Open ${photo.originalName}`
                    }
                    aria-pressed={
                      selecting ? selected.has(photo.id) : undefined
                    }
                  >
                    {photo.hasThumb ? (
                      <img
                        src={derivativeUrl("thumb", photo.id, photo.rotation)}
                        data-develop=""
                        alt=""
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
                      {photo.durationMs !== null &&
                        formatDuration(photo.durationMs)}
                    </span>
                  )}
                  {photo.favorite && !selecting && (
                    <span
                      aria-label="Favorite"
                      className="pointer-events-none absolute bottom-1 left-1.5 text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]"
                    >
                      <Heart filled className="size-4" />
                    </span>
                  )}
                  {selecting && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-white ${
                        selected.has(photo.id) ? "bg-accent" : "bg-black/20"
                      }`}
                    >
                      {selected.has(photo.id) ? "✓" : ""}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div ref={sentinelRef} className="h-px" />
      {scrubber && !selecting && (
        <YearScrubber
          years={years}
          current={currentYear}
          onJump={(year) => void jumpTo(year)}
        />
      )}
      {loading && (
        <p className="py-6 text-center text-sm text-fg-muted">Loading…</p>
      )}
      {error && (
        <p className="py-6 text-center text-sm">
          {error}{" "}
          <button
            type="button"
            onClick={() => void loadMore()}
            className="font-medium text-accent"
          >
            Try again
          </button>
        </p>
      )}

      {selecting && selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur">
          <div className="mx-auto flex max-w-xl justify-around gap-1">
            <SelectAction onClick={() => void favoriteSelected()}>
              <path d="M12 19.5s-7-4.3-7-9.4A3.9 3.9 0 0 1 12 7.6a3.9 3.9 0 0 1 7 2.5c0 5.1-7 9.4-7 9.4Z" />
              {selectedAllFavorite ? "Unfavorite" : "Favorite"}
            </SelectAction>
            {albumId ? (
              <>
                {selected.size === 1 && (
                  <SelectAction onClick={() => void setCover()}>
                    <rect x="4.5" y="5" width="15" height="14" rx="2" />
                    <path d="m4.5 15.5 4-4 4 4 2-2 5 5" />
                    Set as cover
                  </SelectAction>
                )}
                <SelectAction onClick={() => void removeFromAlbum()}>
                  <rect x="6.5" y="7.5" width="13" height="12" rx="2" />
                  <path d="M3.5 15.5V6a2 2 0 0 1 2-2h11M10 13.5h6" />
                  Remove from album
                </SelectAction>
              </>
            ) : (
              <SelectAction onClick={() => setPicking(true)}>
                <rect x="6.5" y="7.5" width="13" height="12" rx="2" />
                <path d="M3.5 15.5V6a2 2 0 0 1 2-2h11M13 10.5v6M10 13.5h6" />
                Add to album
              </SelectAction>
            )}
            <SelectAction
              danger
              onClick={() =>
                void deletePhotos(photos.filter((p) => selected.has(p.id)))
              }
            >
              <path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l.8 11.2a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.5 7" />
              Delete
            </SelectAction>
          </div>
        </div>
      )}

      {picking && (
        <AlbumPicker
          photoIds={[...selected]}
          onDone={(message) => {
            stopSelecting();
            flash(message);
          }}
          onClose={() => setPicking(false)}
        />
      )}

      {open !== null && viewing[open.index] && (
        <Viewer
          photos={viewing}
          index={open.index}
          onIndex={(index) => {
            setOpen({ list: open.list, index });
            if (open.list === "all" && index >= photos.length - 3 && !done) {
              void loadMore();
            }
          }}
          onClose={closeViewer}
          onFavorite={(photo, favorite) =>
            void toggleFavorite(photo.id, favorite)
          }
          canDelete={canDelete}
          canRotate={(photo) => !demo && canDelete(photo)}
          onDelete={async (photo) => {
            const deleted = await deletePhotos([photo]);
            if (!deleted) return;
            const remaining = viewing.length - 1;
            if (remaining <= 0) closeViewer();
            else
              setOpen({
                list: open.list,
                index: Math.min(open.index, remaining - 1),
              });
          }}
          onCommentCount={(photo, count) => {
            const update = (list: GalleryPhoto[]) =>
              list.map((p) =>
                p.id === photo.id ? { ...p, commentCount: count } : p,
              );
            setPhotos(update);
            updateOthers(update);
          }}
          onRestored={(photo) => {
            const update = (list: GalleryPhoto[]) =>
              list.map((p) =>
                p.id === photo.id ? { ...p, originalInCloud: true } : p,
              );
            setPhotos(update);
            updateOthers(update);
          }}
          onRotated={(photo, turned) => {
            const update = (list: GalleryPhoto[]) =>
              list.map((p) => (p.id === photo.id ? { ...p, ...turned } : p));
            setPhotos(update);
            updateOthers(update);
          }}
        />
      )}
    </div>
  );
}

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

/** "This week, years ago": a row of small prints above the grid. */
function Memories({
  photos,
  onOpen,
}: {
  photos: GalleryPhoto[];
  onOpen: (index: number) => void;
}) {
  const today = new Date();
  // "Today" is the viewer's own date, which the server (on UTC) can't know:
  // decided after hydration, so the two renders agree.
  const [here, setHere] = useState<Date | null>(null);
  useEffect(() => setHere(new Date()), []);
  /** Taken on this very date, some years back. */
  const onTheDay = (photo: GalleryPhoto) => {
    if (!here) return false;
    const taken = new Date(photo.date);
    return (
      taken.getMonth() === here.getMonth() && taken.getDate() === here.getDate()
    );
  };
  const yearsAgo = (photo: GalleryPhoto) => {
    const n = today.getFullYear() - new Date(photo.date).getFullYear();
    const when = n === 1 ? "A year ago" : `${n} years ago`;
    return onTheDay(photo) ? `${when} today` : when;
  };
  return (
    <section className="mt-6" aria-labelledby="memories-heading">
      <div className="flex items-baseline justify-between px-1">
        <h2 id="memories-heading" className="font-serif text-lg font-medium">
          On this day
        </h2>
        <a
          href="/slideshow?onthisday=1"
          className="hit-area text-sm font-medium text-accent"
        >
          Play
        </a>
      </div>
      <ul className="-mx-2 mt-1 flex snap-x gap-4 overflow-x-auto px-3 pt-3 pb-4 sm:mx-0 sm:px-1">
        {photos.map((photo, index) => (
          <li
            key={photo.id}
            className="relative shrink-0 snap-start"
            style={{ rotate: `${index % 2 === 0 ? -1.2 : 1}deg` }}
          >
            {onTheDay(photo) && <GoldTape />}
            <button
              type="button"
              onClick={() => onOpen(index)}
              className="block w-32 print sm:w-36"
              aria-label={`Open a photo from ${yearsAgo(photo).toLowerCase()}`}
            >
              <img
                src={derivativeUrl("thumb", photo.id, photo.rotation)}
                data-develop=""
                alt=""
                loading="lazy"
                decoding="async"
                className="aspect-square w-full rounded-[2px] object-cover"
              />
              <span className="block pt-1.5 pb-0.5 text-center text-xs text-fg-muted">
                {yearsAgo(photo)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The slideshow of what the gallery shows: an album, or the library's filter. */
function slideshowHref(
  albumId: string | undefined,
  filter: { favorites?: boolean; by?: string },
): string {
  if (albumId) return `/slideshow?album=${albumId}`;
  if (filter.favorites) return "/slideshow?favorites=1";
  if (filter.by) return `/slideshow?by=${encodeURIComponent(filter.by)}`;
  return "/slideshow";
}

/** All · Favorites · one chip per person who has added photos. */
function FilterChips({
  filter,
  people,
}: {
  filter: { favorites?: boolean; by?: string };
  people: { id: string; name: string }[];
}) {
  const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
  const chips = [
    { href: "/", label: "All", active: !filter.favorites && !filter.by },
    {
      href: "/?show=favorites",
      label: "Favorites",
      active: Boolean(filter.favorites),
    },
    // Only worth offering once more than one person adds photos.
    ...(people.length > 1
      ? people.map((person) => ({
          href: `/?by=${encodeURIComponent(person.id)}`,
          label: `By ${firstName(person.name)}`,
          title: `Added by ${person.name}`,
          active: filter.by === person.id,
        }))
      : []),
  ];
  return (
    <nav
      aria-label="Show"
      // On a phone the row scrolls sideways; the fade shows there's more.
      className="mr-auto -ml-1 flex min-w-0 [scrollbar-width:none] gap-1.5 overflow-x-auto py-0.5 pr-4 pl-1 max-sm:[mask-image:linear-gradient(to_right,black_calc(100%-1.5rem),transparent)]"
    >
      {chips.map((chip) => (
        <a
          key={chip.href}
          href={chip.href}
          title={"title" in chip ? chip.title : undefined}
          aria-current={chip.active ? "page" : undefined}
          className={`shrink-0 rounded-full border px-3 py-1 ${
            chip.active
              ? "border-transparent bg-accent-soft font-medium text-fg"
              : "border-line text-fg-muted hover:text-fg"
          }`}
        >
          {chip.label}
        </a>
      ))}
    </nav>
  );
}

/** A Select-mode action: an icon over a short label (children: SVG parts, then the label). */
function SelectAction({
  children,
  onClick,
  danger = false,
}: {
  children: ReactNode[];
  onClick: () => void;
  danger?: boolean;
}) {
  const label = children.at(-1);
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-w-16 flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-xs font-medium hover:bg-canvas ${
        danger ? "text-danger" : "text-fg"
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {children.slice(0, -1)}
      </svg>
      {label}
    </button>
  );
}

/** Gold tape on the corner of a print taken exactly N years ago, with a shimmer. */
function GoldTape() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute -top-2 -left-2 z-10 h-5 w-14 -rotate-[32deg] overflow-hidden rounded-[2px] shadow-sm"
      style={{
        background:
          "linear-gradient(135deg, #e9c76b, #c9982f 45%, #f1d98c 60%, #b8862a)",
        opacity: 0.92,
      }}
    >
      <span
        className="absolute inset-y-0 left-0 w-1/3 bg-white/60"
        style={{ animation: "shimmer 2.6s ease-in-out 0.8s 3 both" }}
      />
    </span>
  );
}
