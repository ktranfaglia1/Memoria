import { useEffect, useState } from "react";
import { derivativeUrl, type NewComment } from "@memoria/shared";
import {
  COMMENTS_READ,
  markAllSeen,
  readHere,
} from "../lib/client/comments.ts";
import { showToast } from "../lib/client/dialogs.ts";
import { whenWritten } from "../lib/client/when.ts";

/** Photos listed before "Show all". */
const FIRST = 3;

/**
 * At the top of Photos: what others have said since this person last looked.
 * Opening a photo's comments takes it off the list, on every device.
 */
export default function NewComments({ initial }: { initial: NewComment[] }) {
  const [comments, setComments] = useState(initial);
  const [all, setAll] = useState(false);
  // "2 hr ago" depends on the viewer's clock: filled in after hydration.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);
  useEffect(() => {
    const onRead = () =>
      setComments((list) => list.filter((c) => !readHere.has(c.photoId)));
    // Opened from a link, they can be read before this is listening.
    onRead();
    window.addEventListener(COMMENTS_READ, onRead);
    return () => window.removeEventListener(COMMENTS_READ, onRead);
  }, []);

  if (comments.length === 0) return null;
  // Newest first; one row per photo, with its newest comment.
  const rows: { latest: NewComment; more: number }[] = [];
  for (const comment of comments) {
    const row = rows.find((r) => r.latest.photoId === comment.photoId);
    if (row) row.more += 1;
    else rows.push({ latest: comment, more: 0 });
  }
  const shown = all ? rows : rows.slice(0, FIRST);

  async function dismiss() {
    const before = comments;
    setComments([]);
    try {
      await markAllSeen(before[0]!.createdAt);
    } catch {
      setComments(before);
      showToast(
        "Couldn't mark them as read. Check your connection and try again.",
        {
          tone: "error",
        },
      );
    }
  }

  return (
    <section
      aria-labelledby="new-comments-heading"
      className="mt-4 rounded-2xl border border-line bg-surface text-sm"
    >
      <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-1">
        <h2 id="new-comments-heading" className="font-semibold">
          {comments.length === 1
            ? "1 new comment"
            : `${comments.length >= 50 ? "50+" : comments.length} new comments`}
        </h2>
        <button
          type="button"
          onClick={() => void dismiss()}
          className="hit-area font-medium text-accent"
        >
          Mark all as read
        </button>
      </div>
      <ul className="pb-1.5">
        {shown.map(({ latest, more }) => (
          <li key={latest.photoId}>
            <a
              href={`/?photo=${latest.photoId}&comments=1`}
              className="flex items-center gap-3 px-4 py-2 hover:bg-canvas"
            >
              {latest.hasThumb ? (
                <img
                  src={derivativeUrl("thumb", latest.photoId, latest.rotation)}
                  alt=""
                  className="size-11 shrink-0 rounded-md bg-line object-cover"
                />
              ) : (
                <span className="size-11 shrink-0 rounded-md bg-line" />
              )}
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 break-words">
                  <strong className="font-semibold">
                    {latest.author ?? "Someone"}
                  </strong>{" "}
                  {latest.body}
                </span>
                <span className="text-xs text-fg-muted">
                  {now && whenWritten(latest.createdAt, now)}
                  {more > 0 && `${now ? " · " : ""}${more} more on this photo`}
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
      {rows.length > shown.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="w-full border-t border-line px-4 py-2.5 text-left font-medium text-accent"
        >
          Show all
        </button>
      )}
    </section>
  );
}
