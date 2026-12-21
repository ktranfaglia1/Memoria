import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { COMMENT_MAX_LENGTH, type PhotoComment } from "@memoria/shared";
import {
  COMMENTS_READ,
  fetchComments,
  postComment,
  readHere,
  removeComment,
} from "../lib/client/comments.ts";
import { whenWritten } from "../lib/client/when.ts";
import { HttpError } from "../lib/client/upload.ts";
import { confirmDialog } from "../lib/client/dialogs.ts";

interface Props {
  photoId: string;
  onClose: () => void;
  /** Reports the number of comments after loading, posting or deleting. */
  onCount: (count: number) => void;
}

/** A photo's comments in a sheet over the viewer, with a box to add one. */
export default function CommentsSheet({ photoId, onClose, onCount }: Props) {
  const [comments, setComments] = useState<PhotoComment[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Ready to type straight away.
  useLayoutEffect(() => inputRef.current?.focus(), []);

  useEffect(() => {
    let cancelled = false;
    setComments(null);
    setLoadError(false);
    fetchComments(photoId)
      .then((list) => {
        if (cancelled) return;
        setComments(list);
        onCount(list.length);
        readHere.add(photoId);
        window.dispatchEvent(new Event(COMMENTS_READ));
      })
      .catch(() => !cancelled && setLoadError(true));
    return () => {
      cancelled = true;
    };
    // onCount is a fresh function each render; reload only for a new photo.
  }, [photoId]);

  // Keep the newest comment in view.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [comments]);

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const comment = await postComment(photoId, body);
      const next = [...(comments ?? []), comment];
      setComments(next);
      onCount(next.length);
      setDraft("");
    } catch (error) {
      setSendError(
        error instanceof HttpError
          ? error.message
          : "Couldn't post your comment. Check your connection and try again.",
      );
    } finally {
      setSending(false);
    }
  }

  async function remove(comment: PhotoComment) {
    if (
      !(await confirmDialog({
        title: "Delete this comment?",
        confirmLabel: "Delete",
        danger: true,
      }))
    )
      return;
    try {
      await removeComment(comment.id);
      const next = (comments ?? []).filter((c) => c.id !== comment.id);
      setComments(next);
      onCount(next.length);
    } catch {
      setSendError("Couldn't delete that comment. Try again.");
    }
  }

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[60] flex flex-col justify-end"
      // Keep the viewer's swipe handling out of the sheet.
      onPointerDown={(event) => event.stopPropagation()}
      onPointerMove={(event) => event.stopPropagation()}
      onPointerUp={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close comments"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/40"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="comments-title"
        className="relative mx-auto flex max-h-[75dvh] w-full max-w-lg flex-col rounded-t-2xl bg-surface text-fg shadow-xl"
      >
        <header className="flex items-center justify-between border-b border-line px-5 pt-4 pb-3">
          <h2 id="comments-title" className="font-serif text-xl font-medium">
            Comments
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-sm font-medium text-fg-muted hover:text-fg"
          >
            Done
          </button>
        </header>

        <ol
          ref={listRef}
          className="min-h-24 flex-1 space-y-4 overflow-y-auto px-5 py-4"
          aria-live="polite"
        >
          {loadError ? (
            <li className="text-sm text-fg-muted">
              Couldn't load comments. Check your connection.
            </li>
          ) : comments === null ? (
            <li className="text-sm text-fg-muted">Loading…</li>
          ) : comments.length === 0 ? (
            <li className="py-4 text-center text-sm text-fg-muted">
              No comments yet. Share what you remember about this one.
            </li>
          ) : (
            comments.map((comment) => (
              <li key={comment.id}>
                <p className="text-sm">
                  <span className="font-semibold">
                    {comment.mine ? "You" : (comment.author ?? "Someone")}
                  </span>{" "}
                  <span className="text-fg-muted">
                    · {whenWritten(comment.createdAt)}
                  </span>
                  {comment.canDelete && (
                    <button
                      type="button"
                      onClick={() => void remove(comment)}
                      className="ml-2 text-xs text-fg-muted underline-offset-2 hover:underline"
                      aria-label="Delete comment"
                    >
                      Delete
                    </button>
                  )}
                </p>
                <p className="mt-0.5 break-words whitespace-pre-wrap">
                  {comment.body}
                </p>
              </li>
            ))
          )}
        </ol>

        <form
          className="border-t border-line px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          {sendError && (
            <p role="alert" className="mb-2 text-sm text-danger">
              {sendError}
            </p>
          )}
          <div className="flex items-end gap-2">
            <label htmlFor="comment-input" className="sr-only">
              Add a comment
            </label>
            <textarea
              id="comment-input"
              ref={inputRef}
              value={draft}
              maxLength={COMMENT_MAX_LENGTH}
              rows={1}
              placeholder="Add a comment…"
              onChange={(event) => {
                setDraft(event.target.value);
                // Grow with the text, up to about five lines.
                const el = event.target;
                el.style.height = "auto";
                el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  void send();
                }
              }}
              className="min-w-0 flex-1 resize-none rounded-xl border border-line bg-canvas px-3 py-2 text-base"
            />
            <button
              type="submit"
              disabled={!draft.trim() || sending}
              className="rounded-xl bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-50"
            >
              {sending ? "Posting…" : "Post"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
