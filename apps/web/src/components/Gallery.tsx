import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  GalleryPage,
  GallerySummary,
  PhotoStatuses,
  SelectableList,
  cursorBefore,
  type GalleryPhoto,
  type Selectable,
  derivativeUrl,
} from "@memoria/shared";
import { changeAlbumPhotos, updateAlbum } from "../lib/client/albums.ts";
import { setFavorite, setFavorites } from "../lib/client/favorites.ts";
import { useDragSelect, withRange } from "../lib/client/drag-select.ts";
import {
  byDateDesc,
  mergeLatest,
  replaced,
  withStatus,
} from "../lib/client/gallery-list.ts";
import { byMonth, tileLayout, type TileLayout } from "../lib/client/months.ts";
import { refreshPcStatus } from "../lib/client/pc-status.ts";
import { changeTrash } from "../lib/client/trash.ts";
import { confirmDialog, showToast } from "../lib/client/dialogs.ts";
import {
  changeDates,
  freshPhotos,
  type DateChange,
} from "../lib/client/dates.ts";
import { MAX_DOWNLOAD } from "../lib/client/save-many.ts";
import {
  countItems,
  nameItems,
  splitMedia,
  theseItems,
} from "../lib/counts.ts";
import AlbumPicker from "./AlbumPicker.tsx";
import DateDialog from "./DateDialog.tsx";
import DownloadDialog from "./DownloadDialog.tsx";
import EmptyArt from "./Doodle.tsx";
import GalleryMonth from "./GalleryMonth.tsx";
import SelectBar, { type SelectAction } from "./SelectBar.tsx";
import { ToolIcon, toolClass } from "./Tool.tsx";
import YearScrubber from "./YearScrubber.tsx";
import { tileGrid } from "../lib/client/layout.ts";
import Viewer from "./Viewer.tsx";

/** What the gallery is narrowed to, besides an album. */
interface Filter {
  favorites?: boolean;
  by?: string;
  videos?: boolean;
  search?: string;
}

interface Props {
  /** Show only this album's photos, with album actions instead of "Add to album". */
  albumId?: string;
  /** Photos from around this date in earlier years, shown above the grid. */
  memories?: GalleryPhoto[];
  /** The main library's filter, from the page URL (`?show=favorites`, `?by=`). */
  filter?: Filter;
  /** On the Favorites album's own page: no filter chips. */
  asAlbum?: boolean;
  /** People who have uploaded photos, for the "Added by" chips. */
  people?: { id: string; name: string }[];
  /** There are videos, so the Videos chip is worth showing. */
  hasVideos?: boolean;
  /** Years that have photos (newest first), for the year scrubber. */
  years?: number[];
  /** Admins may delete anyone's photos; others only their own. */
  isAdmin?: boolean;
  /**
   * The demo: visitors may delete or rotate any photo, for themselves only,
   * until the demo resets overnight.
   */
  demo?: boolean;
  /** One of the demo's sample albums: guests can't change it. */
  fixedAlbum?: boolean;
  /** A photo linked to directly (?photo=<id>), opened on arrival. */
  openPhoto?: GalleryPhoto;
  /** ...with its comments showing (&comments=1). */
  openComments?: boolean;
}

/** Away this long, and the page looks for what changed meanwhile. */
const STALE_AFTER_MS = 30_000;
/** How often an open photo still on its way to the home PC is checked. */
const STATUS_POLL_MS = 5000;

/** The cursor naming a photo: what the server pages from. */
const keyOf = (photo: GalleryPhoto) => `${photo.date}_${photo.id}`;

export default function Gallery({
  albumId,
  memories: initialMemories = [],
  filter = {},
  asAlbum = false,
  people = [],
  years: initialYears = [],
  isAdmin = false,
  demo = false,
  fixedAlbum = false,
  openPhoto,
  openComments = false,
  hasVideos = false,
}: Props) {
  const [years, setYears] = useState(initialYears);
  const [memories, setMemories] = useState(initialMemories);
  const [linked, setLinked] = useState<GalleryPhoto[]>(
    openPhoto ? [openPhoto] : [],
  );
  /** Changes to a photo reach it wherever it's shown above the grid. */
  const updateOthers = (update: (list: GalleryPhoto[]) => GalleryPhoto[]) => {
    setMemories(update);
    setLinked(update);
  };
  const filtered = Boolean(
    filter.favorites || filter.by || filter.videos || filter.search,
  );
  const [selecting, setSelecting] = useState(false);
  // The album header's Select button.
  useEffect(() => {
    const onSelect = () => setSelecting(true);
    window.addEventListener("memoria:select", onSelect);
    return () => window.removeEventListener("memoria:select", onSelect);
  }, []);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** Photos picked by Select all that haven't been scrolled to yet. */
  const [unseen, setUnseen] = useState<Map<string, Selectable>>(new Map());
  /** How many Select all found, to know when everything is selected. */
  const [total, setTotal] = useState<number | null>(null);
  const [gathering, setGathering] = useState(false);
  const lastToggled = useRef<string | null>(null);
  /** For leaving the viewer with the Back button. */
  const dropUnheartedRef = useRef<() => void>(() => {});
  const [picking, setPicking] = useState(false);
  /** Photos whose date is being corrected, and ones being downloaded. */
  const [dating, setDating] = useState<Selectable[] | null>(null);
  const [downloading, setDownloading] = useState<Selectable[] | null>(null);
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{
    list: "all" | "memories" | "linked";
    index: number;
  } | null>(null);
  // A linked photo opens here rather than on the server, which doesn't know
  // the viewer's time zone for its date.
  useEffect(() => {
    if (openPhoto) setOpen({ list: "linked", index: 0 });
    // Only on arrival.
  }, []);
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
  /** The grid's shape, so months off the screen keep their exact height. */
  const rulerRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<TileLayout | null>(null);
  useLayoutEffect(() => {
    const ruler = rulerRef.current;
    if (!ruler) return;
    const measure = () => {
      const next = tileLayout(getComputedStyle(ruler).gridTemplateColumns);
      setLayout((old) =>
        old?.columns === next?.columns && old?.size === next?.size ? old : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(ruler);
    return () => observer.disconnect();
  }, []);

  /** Asks the server something with this gallery's filter; null if signed out. */
  const ask = useCallback(
    async (path: string, params: Record<string, string> = {}) => {
      const query = new URLSearchParams(params);
      if (albumId) query.set("album", albumId);
      if (filter.favorites) query.set("favorites", "1");
      if (filter.by) query.set("by", filter.by);
      if (filter.videos) query.set("videos", "1");
      if (filter.search) query.set("q", filter.search);
      const response = await fetch(`/api/photos${path}?${query}`);
      if (response.status === 401) {
        window.location.href = "/sign-in";
        return null;
      }
      if (!response.ok) throw new Error(response.statusText);
      return (await response.json()) as unknown;
    },
    [albumId, filter.favorites, filter.by, filter.videos, filter.search],
  );

  /** One page of photos; null if signed out. */
  const fetchPage = useCallback(
    async (params: Record<string, string>) => {
      const body = await ask("", params);
      return body === null ? null : GalleryPage.parse(body);
    },
    [ask],
  );

  /** Photos came or went: the count by the heading, the years, the PC pill. */
  const refreshCounts = useCallback(async () => {
    if (!demo) refreshPcStatus();
    if (albumId) return; // The album's header keeps its own count.
    try {
      const body = await ask("/summary");
      if (body === null) return;
      const { summary, years } = GallerySummary.parse(body);
      const line = document.querySelector<HTMLElement>("[data-summary]");
      if (line) line.textContent = summary ?? "";
      setYears(years);
    } catch {
      // The photos themselves are right; the count catches up next time.
    }
  }, [ask, albumId, demo]);

  const loadMore = useCallback(async () => {
    if (loadingRef.current || done) return;
    loadingRef.current = true;
    const generation = generationRef.current;
    setLoading(true);
    setError(null);
    try {
      const page = await fetchPage(cursor ? { cursor } : {});
      if (!page || generation !== generationRef.current) return;
      // One whose date was just corrected may be here already.
      setPhotos((all) => {
        const here = new Set(all.map((p) => p.id));
        return [...all, ...page.photos.filter((p) => !here.has(p.id))];
      });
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
      setPhotos((all) => {
        const here = new Set(all.map((p) => p.id));
        return [...page.photos.filter((p) => !here.has(p.id)), ...all];
      });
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
    const onPop = () => {
      setOpen(null);
      dropUnheartedRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function openViewer(index: number, list: "all" | "memories" = "all") {
    history.pushState({ viewer: true }, "");
    setOpen({ list, index });
  }
  function closeViewer() {
    if (history.state?.viewer) history.back();
    else {
      setOpen(null);
      dropUnhearted();
    }
    // Done with a linked photo: drop ?photo= so a reload doesn't reopen it.
    const url = new URL(window.location.href);
    if (url.searchParams.has("photo")) {
      url.searchParams.delete("photo");
      url.searchParams.delete("comments");
      history.replaceState(history.state, "", url);
    }
  }

  const order = useMemo(() => photos.map((photo) => photo.id), [photos]);
  useDragSelect({
    container: gridRef,
    order,
    selecting,
    selected,
    onSelect: setSelected,
    onStart: () => setSelecting(true),
  });

  /** A tap switches one photo; Shift-click, everything since the last one. */
  function toggle(id: string, event: ReactMouseEvent) {
    const on = !selected.has(id);
    const from = event.shiftKey ? lastToggled.current : null;
    setSelected(withRange(selected, order, from ?? id, id, on));
    lastToggled.current = id;
  }
  const stopSelecting = useCallback(() => {
    setSelecting(false);
    setSelected(new Set());
    setUnseen(new Map());
    setTotal(null);
    lastToggled.current = null;
  }, []);

  /** Whether every photo this view holds is on the page. */
  const allLoaded = done && newerCursor === null;
  const everything = total ?? (allLoaded ? photos.length : null);
  const allSelected =
    selected.size > 0 && everything !== null && selected.size >= everything;

  /** Photos that may not be on the page yet, from the server. */
  async function gather(range: Record<string, string> = {}) {
    setGathering(true);
    try {
      const body = await ask("/selectable", range);
      if (body === null) return null;
      const found = SelectableList.parse(body).photos;
      setUnseen(
        (all) => new Map([...all, ...found.map((p) => [p.id, p] as const)]),
      );
      return found.map((p) => p.id);
    } catch {
      fail("Couldn't select them all. Check your connection and try again.");
      return null;
    } finally {
      setGathering(false);
    }
  }

  async function selectAll() {
    if (allSelected) return setSelected(new Set());
    if (allLoaded) return setSelected(new Set(order));
    const ids = await gather();
    if (!ids) return;
    setTotal(ids.length);
    setSelected(new Set(ids));
  }

  /** A month's heading: all of that month, or none of it. */
  async function selectMonth(
    items: GalleryPhoto[],
    on: boolean,
    complete: boolean,
  ) {
    let ids = items.map((photo) => photo.id);
    if (on && !complete) {
      const day = new Date(items[0]!.date);
      const start = new Date(day.getFullYear(), day.getMonth(), 1);
      const end = new Date(day.getFullYear(), day.getMonth() + 1, 1);
      const found = await gather({
        from: String(start.getTime()),
        to: String(end.getTime()),
      });
      if (!found) return;
      ids = found;
    }
    setSelected((all) => {
      const next = new Set(all);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  // While selecting: Esc stops, Ctrl/⌘+A selects everything.
  const selectAllRef = useRef(selectAll);
  useLayoutEffect(() => {
    selectAllRef.current = selectAll;
  });
  useEffect(() => {
    if (!selecting || picking || dating || downloading) return;
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (event.key === "Escape") stopSelecting();
      else if (event.key === "a" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        if (!allSelected) void selectAllRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting, picking, dating, downloading, allSelected, stopSelecting]);

  const flash = (
    message: string,
    undo?: () => void,
    link?: { href: string; label: string },
  ) => showToast(message, { undo, link });
  const fail = (message: string) => showToast(message, { tone: "error" });

  const canDelete = (photo: { mine: boolean }) => photo.mine || isAdmin || demo;

  /**
   * Moves photos to Recently deleted after asking, with Undo in the message.
   * Returns whether anything was deleted.
   */
  async function deletePhotos(
    chosen: { id: string; mine: boolean; contentType: string }[],
  ): Promise<boolean> {
    const removable = chosen.filter(canDelete);
    const others = chosen.length - removable.length;
    if (removable.length === 0) {
      flash("Only the person who added these, or an admin, can delete them.");
      return false;
    }
    const n = removable.length;
    if (
      !(await confirmDialog({
        title: `Delete ${theseItems(removable)}?`,
        message: demo
          ? `Only for you: other guests still see ${n === 1 ? "it" : "them"}. Restore ${n === 1 ? "it" : "them"} from Recently deleted, or wait for the demo to reset overnight.`
          : `${n === 1 ? "It" : "They"} can be restored from Recently deleted for 30 days.`,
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
        new CustomEvent("memoria:album-removed", {
          detail: splitMedia(removable),
        }),
      );
    }
    stopSelecting();
    void refreshCounts();
    const note =
      others > 0
        ? ` ${others} added by someone else ${others === 1 ? "was" : "were"} left alone.`
        : "";
    flash(
      `${nameItems(removable)} moved to Recently deleted.${note}`,
      () => {
        void (async () => {
          try {
            await changeTrash("restore", [...removedIds]);
            setPhotos((all) => [...all, ...removedFromGrid].sort(byDateDesc));
            setMemories((all) => [...all, ...removedMemories].sort(byDateDesc));
            void refreshCounts();
            if (albumId) {
              const { photos, videos } = splitMedia(removable);
              window.dispatchEvent(
                new CustomEvent("memoria:album-removed", {
                  detail: { photos: -photos, videos: -videos },
                }),
              );
            }
            flash(`${nameItems(removable)} restored.`);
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
    const chosen = selectedPhotos;
    try {
      await changeAlbumPhotos(albumId, "remove", [...selected]);
      setPhotos((all) => all.filter((p) => !selected.has(p.id)));
      // Lets the album header update its photo count.
      window.dispatchEvent(
        new CustomEvent("memoria:album-removed", {
          detail: splitMedia(chosen),
        }),
      );
      stopSelecting();
      flash(
        `Removed ${countItems(chosen)} from the album. ${chosen.length === 1 ? "It's" : "They're"} still in Photos.`,
      );
    } catch {
      fail("Couldn't remove them. Try again.");
    }
  }

  /** Saves a corrected date, and puts the photos where they now belong. */
  async function saveDates(change: DateChange): Promise<boolean> {
    const ids = dating!.map((p) => p.id);
    let changed: number;
    let fresh: GalleryPhoto[];
    // Only some of them are on the page: simplest to start it afresh.
    const reload = ids.some((id) => !onPage.has(id) && id !== viewedId);
    try {
      changed = await changeDates(ids, change);
      fresh = reload ? [] : await freshPhotos(ids);
    } catch {
      return false;
    }
    if (reload) {
      window.location.reload();
      return true;
    }
    const byId = new Map(fresh.map((p) => [p.id, p]));
    const next = replaced(photos, byId, done ? null : cursor, newerCursor);
    setPhotos(next);
    updateOthers((list) => list.map((p) => byId.get(p.id) ?? p));
    if (open?.list === "all" && viewedId) {
      const index = next.findIndex((p) => p.id === viewedId);
      // Gone to a part that isn't loaded: it stays open, by itself.
      const alone = byId.get(viewedId);
      if (index < 0 && alone) setLinked([alone]);
      setOpen(
        index >= 0 ? { list: "all", index } : { list: "linked", index: 0 },
      );
    }
    setDating(null);
    stopSelecting();
    void refreshCounts();
    flash(
      changed === 1
        ? "Date fixed."
        : changed === 0
          ? "Nothing to change."
          : `${changed.toLocaleString("en-US")} dates fixed.`,
    );
    return true;
  }

  function fixDates() {
    const theirs = selectedPhotos.filter(canDelete);
    if (theirs.length === 0) {
      flash("Only the person who added these, or an admin, can change dates.");
    } else setDating(theirs);
  }

  function downloadSelected() {
    if (selectedPhotos.length > MAX_DOWNLOAD) {
      flash(`You can download up to ${MAX_DOWNLOAD} at a time.`);
    } else setDownloading(selectedPhotos);
  }

  const onPage = useMemo(
    () => new Map(photos.map((photo) => [photo.id, photo])),
    [photos],
  );
  /** What's known of the selected photos, on the page or not. */
  const selectedPhotos: Selectable[] = selecting
    ? [...selected].flatMap((id) => onPage.get(id) ?? unseen.get(id) ?? [])
    : [];
  const selectedAllFavorite =
    selectedPhotos.length > 0 && selectedPhotos.every((p) => p.favorite);

  /** Marks photos (by id) as favorites or not, wherever they're shown. */
  function showFavorite(ids: ReadonlySet<string>, favorite: boolean) {
    const update = (list: GalleryPhoto[]) =>
      list.map((p) => (ids.has(p.id) ? { ...p, favorite } : p));
    setPhotos(update);
    updateOthers(update);
  }

  /** Among favorites, the ones no longer hearted leave the page. */
  function dropUnhearted() {
    if (!filter.favorites) return;
    setPhotos((all) => all.filter((p) => p.favorite));
    void refreshCounts();
  }

  /** Hearts the selected photos, or un-hearts them if all already are. */
  async function favoriteSelected() {
    const value = !selectedAllFavorite;
    const what = nameItems(selectedPhotos);
    const ids = new Set(
      selectedPhotos.filter((p) => p.favorite !== value).map((p) => p.id),
    );
    stopSelecting();
    showFavorite(ids, value);
    try {
      await setFavorites([...ids], value);
    } catch {
      showFavorite(ids, !value);
      fail("Couldn't update favorites. Check your connection and try again.");
      return;
    }
    dropUnhearted();
    flash(
      value ? `${what} added to favorites.` : `${what} removed from favorites.`,
    );
  }

  /** Hearts or un-hearts a photo right away; puts it back if saving fails. */
  async function toggleFavorite(id: string, favorite: boolean) {
    const ids = new Set([id]);
    showFavorite(ids, favorite);
    try {
      await setFavorite(id, favorite);
    } catch {
      showFavorite(ids, !favorite);
      fail("Couldn't update favorites. Check your connection and try again.");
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

  // The open photo, brought up to date: the home PC may have saved it (or a
  // backup moved its original) since this page loaded. Checked as it opens,
  // then every few seconds while it waits for the PC.
  const viewed = open ? viewing[open.index] : undefined;
  const viewedId = viewed?.id;
  const onItsWay = viewed ? !viewed.onDrive : false;
  useEffect(() => {
    if (!viewedId || demo) return;
    let stale = false;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch(`/api/photos/status?ids=${viewedId}`);
        if (!response.ok || stale) return;
        const [fresh] = PhotoStatuses.parse(await response.json()).photos;
        if (!fresh || stale) return;
        const update = (list: GalleryPhoto[]) =>
          list.map((p) => (p.id === fresh.id ? withStatus(p, fresh) : p));
        setPhotos(update);
        setMemories(update);
        setLinked(update);
      } catch {
        // Offline: what's shown stays.
      }
    };
    // Not for photos only swiped past.
    const first = setTimeout(() => void check(), 250);
    const again = onItsWay
      ? setInterval(() => void check(), STATUS_POLL_MS)
      : undefined;
    return () => {
      stale = true;
      clearTimeout(first);
      clearInterval(again);
    };
  }, [viewedId, onItsWay, demo]);

  // Back to this tab (or the app) after a while: new photos from anyone
  // appear, deleted ones go, and the count follows.
  const catchUpRef = useRef<() => Promise<void>>(async () => {});
  useLayoutEffect(() => {
    catchUpRef.current = async () => {
      if (selecting || open || newerCursor || loadingRef.current) return;
      loadingRef.current = true;
      const generation = generationRef.current;
      try {
        const page = await fetchPage({});
        if (!page || generation !== generationRef.current) return;
        const merged = mergeLatest(photos, page);
        setPhotos(merged.photos);
        if (merged.cursor !== undefined) {
          setCursor(merged.cursor);
          setDone(merged.cursor === null);
        }
        void refreshCounts();
      } catch {
        // Offline: scrolling or coming back again retries.
      } finally {
        loadingRef.current = false;
      }
    };
  });
  useEffect(() => {
    let leftAt = Date.now();
    const onVisibility = () => {
      if (document.visibilityState !== "visible") leftAt = Date.now();
      else if (Date.now() - leftAt > STALE_AFTER_MS) void catchUpRef.current();
    };
    // The browser's Back button can show the page as it was left.
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) void catchUpRef.current();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  useLayoutEffect(() => {
    dropUnheartedRef.current = dropUnhearted;
  });

  const actions: SelectAction[] = [
    {
      label: selectedAllFavorite ? "Unfavorite" : "Favorite",
      icon: (
        <path d="M12 19.5s-7-4.3-7-9.4A3.9 3.9 0 0 1 12 7.6a3.9 3.9 0 0 1 7 2.5c0 5.1-7 9.4-7 9.4Z" />
      ),
      onClick: () => void favoriteSelected(),
    },
    ...(albumId && !fixedAlbum
      ? [
          ...(selected.size === 1
            ? [
                {
                  label: "Set as cover",
                  short: "Cover",
                  icon: (
                    <>
                      <rect x="4.5" y="5" width="15" height="14" rx="2" />
                      <path d="m4.5 15.5 4-4 4 4 2-2 5 5" />
                    </>
                  ),
                  onClick: () => void setCover(),
                },
              ]
            : []),
          {
            label: "Remove from album",
            short: "Remove",
            icon: (
              <>
                <rect x="6.5" y="7.5" width="13" height="12" rx="2" />
                <path d="M3.5 15.5V6a2 2 0 0 1 2-2h11M10 13.5h6" />
              </>
            ),
            onClick: () => void removeFromAlbum(),
          },
        ]
      : [
          {
            label: "Add to album",
            short: "Album",
            icon: (
              <>
                <rect x="6.5" y="7.5" width="13" height="12" rx="2" />
                <path d="M3.5 15.5V6a2 2 0 0 1 2-2h11M13 10.5v6M10 13.5h6" />
              </>
            ),
            onClick: () => setPicking(true),
          },
        ]),
    // An album's bar is full enough on a phone: dates are fixed in Photos. A
    // demo guest's change would reach the other guests.
    ...(albumId || demo
      ? []
      : [
          {
            label: "Fix date",
            short: "Date",
            icon: (
              <>
                <rect x="4.5" y="6" width="15" height="13.5" rx="2" />
                <path d="M4.5 10.5h15M8.5 4v3.5M15.5 4v3.5" />
              </>
            ),
            onClick: fixDates,
          },
        ]),
    {
      label: "Download",
      short: "Save",
      icon: (
        <path d="M12 4.5v10M7.5 10 12 14.5l4.5-4.5M5 17.5v1a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-1" />
      ),
      onClick: downloadSelected,
    },
    {
      label: "Delete",
      icon: (
        <path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l.8 11.2a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.5 7" />
      ),
      danger: true,
      onClick: () => void deletePhotos(selectedPhotos),
    },
  ];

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
        Open a photo and tap the heart to keep it here
        {demo ? "." : ", for everyone."}
      </p>
    </div>
  ) : filtered ? (
    <div className="mt-12 text-center">
      <EmptyArt kind="filtered" />
      <p className="mt-4 font-serif text-xl">
        {filter.search
          ? `Nothing found for “${filter.search}”.`
          : "No photos here."}
      </p>
      {filter.search && (
        <p className="mx-auto mt-2 max-w-sm text-sm text-fg-muted">
          Search covers dates (“December 2024”), file names, people, albums and
          comments, but not what's in the picture.
        </p>
      )}
    </div>
  ) : (
    <div className="mt-12 text-center">
      <EmptyArt kind="photos" />
      {demo ? (
        <>
          <p className="mt-4 font-serif text-xl">You've deleted them all.</p>
          <p className="mt-2 text-sm text-fg-muted">
            They're in{" "}
            <a href="/trash" className="font-medium text-accent">
              Recently deleted
            </a>
            , and come back when the demo resets overnight.
          </p>
        </>
      ) : (
        <>
          <p className="mt-4 font-serif text-xl">No photos yet.</p>
          <p className="mt-2 text-sm text-fg-muted">
            Add some from your phone or computer for everyone to see.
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

  const groups = useMemo(() => byMonth(photos), [photos]);

  // The same two functions on every render, so a month is only drawn again
  // when something in it changed. They call the newest versions.
  const latest = useRef({ toggle, openViewer, selectMonth, selecting, order });
  useLayoutEffect(() => {
    latest.current = { toggle, openViewer, selectMonth, selecting, order };
  });
  const onTile = useCallback((id: string, event: ReactMouseEvent) => {
    const now = latest.current;
    if (now.selecting) now.toggle(id, event);
    else now.openViewer(now.order.indexOf(id));
  }, []);
  const onMonth = useCallback(
    (photos: GalleryPhoto[], on: boolean, complete: boolean) =>
      void latest.current.selectMonth(photos, on, complete),
    [],
  );
  return (
    <div
      className={`${scrubber ? "sm:pr-16" : ""} ${selecting ? "pb-20" : ""}`}
    >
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
        {!albumId &&
          !asAlbum &&
          !selecting &&
          (photos.length > 0 || filtered) && (
            <FilterChips
              filter={filter}
              people={people}
              hasVideos={hasVideos}
            />
          )}
        {selecting ? (
          <p className="mr-auto text-fg-muted">
            <span className="pointer-fine:hidden">
              Tap photos, or press and hold then drag across them.
            </span>
            <span className="hidden pointer-fine:inline">
              Click photos, or drag across them. Shift-click selects everything
              in between.
            </span>
          </p>
        ) : (
          photos.length > 0 && (
            <>
              <a
                href={slideshowHref(albumId, filter, asAlbum)}
                hidden={Boolean(filter.videos || filter.search)}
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
        {/* Empty, and never skipped: what the months' heights are read from. */}
        <div ref={rulerRef} aria-hidden="true" className={tileGrid} />
        {groups.map((group, g) => (
          <GalleryMonth
            key={group.key}
            group={group}
            complete={
              (g < groups.length - 1 || done) && (g > 0 || newerCursor === null)
            }
            layout={layout}
            selecting={selecting}
            selected={selected}
            gathering={gathering}
            onTile={onTile}
            onMonth={onMonth}
          />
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

      {selecting && (
        <SelectBar
          count={selected.size}
          allSelected={allSelected}
          onAll={() => void selectAll()}
          onClose={stopSelecting}
          actions={actions}
          busy={gathering}
        />
      )}

      {dating && (
        <DateDialog
          photos={dating}
          fixed={dating.some(
            (p) => ("dateFixed" in p ? p.dateFixed : false) === true,
          )}
          onSave={saveDates}
          onClose={() => setDating(null)}
        />
      )}

      {downloading && (
        <DownloadDialog
          photos={downloading}
          onClose={(saved) => {
            setDownloading(null);
            if (saved) stopSelecting();
          }}
        />
      )}

      {picking && (
        <AlbumPicker
          photos={selectedPhotos}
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
          canRotate={canDelete}
          onFixDate={demo ? null : (photo) => setDating([photo])}
          withComments={openComments && open.list === "linked"}
          demo={demo}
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
  filter: Filter,
  asAlbum: boolean,
): string {
  if (albumId) return `/slideshow?album=${albumId}`;
  if (filter.favorites)
    return `/slideshow?favorites=1${asAlbum ? "&from=albums" : ""}`;
  if (filter.by) return `/slideshow?by=${encodeURIComponent(filter.by)}`;
  return "/slideshow";
}

/** All · Favorites · Videos · one chip per person who has added photos. */
function FilterChips({
  filter,
  people,
  hasVideos,
}: {
  filter: Filter;
  people: { id: string; name: string }[];
  hasVideos: boolean;
}) {
  const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
  const chips = [
    { href: "/", label: "All", active: !Object.values(filter).some(Boolean) },
    {
      href: "/?show=favorites",
      label: "Favorites",
      active: Boolean(filter.favorites),
    },
    ...(hasVideos
      ? [
          {
            href: "/?show=videos",
            label: "Videos",
            active: Boolean(filter.videos),
          },
        ]
      : []),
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
