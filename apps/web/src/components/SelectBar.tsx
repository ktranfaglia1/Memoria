import { useEffect, type ReactNode } from "react";

export interface SelectAction {
  label: string;
  /** A shorter label for phones, where five buttons share the width. */
  short?: string;
  /** 24×24 line-icon parts. */
  icon: ReactNode;
  onClick: () => void;
  danger?: boolean;
}

/**
 * Select mode's one control: how many are selected, all or none of them,
 * what to do with them, and the way out. A small floating bar, on phones in
 * place of the tabs (hidden by html[data-selecting], see global.css).
 */
export default function SelectBar({
  count,
  allSelected,
  onAll,
  onClose,
  actions,
  busy = false,
}: {
  count: number;
  allSelected: boolean;
  /** Selects everything, or clears the selection if it all is. */
  onAll: () => void;
  onClose: () => void;
  actions: SelectAction[];
  busy?: boolean;
}) {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.selecting = "";
    return () => {
      delete root.dataset.selecting;
    };
  }, []);

  return (
    <div
      role="toolbar"
      aria-label="Selected photos"
      className="fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-lg items-center gap-0.5 rounded-2xl border border-line bg-surface/95 p-1 text-fg shadow-xl backdrop-blur lg:bottom-6 lg:w-fit lg:max-w-none lg:gap-1 lg:p-1.5"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Stop selecting"
        title="Stop selecting (Esc)"
        className="flex size-9 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-canvas hover:text-fg"
      >
        <Icon>
          <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
        </Icon>
      </button>
      <span
        aria-live="polite"
        className="shrink-0 pr-1.5 text-sm font-semibold tabular-nums lg:pr-3"
      >
        {count.toLocaleString("en-US")}
        <span className="max-lg:sr-only"> selected</span>
      </span>
      <span aria-hidden="true" className="h-7 w-px shrink-0 bg-line lg:mr-1" />
      <Action
        label={allSelected ? "Clear selection" : "Select all"}
        short={allSelected ? "Clear" : "All"}
        disabled={busy}
        onClick={onAll}
        icon={
          allSelected ? (
            <>
              <circle cx="12" cy="12" r="8.5" strokeDasharray="3 3" />
              <path d="M8.5 12h7" />
            </>
          ) : (
            <>
              <circle cx="12" cy="12" r="8.5" />
              <path d="m8.5 12.5 2.5 2.5 4.5-5" />
            </>
          )
        }
      />
      {actions.map((action) => (
        <Action key={action.label} {...action} disabled={busy || count === 0} />
      ))}
    </div>
  );
}

function Action({
  label,
  short = label,
  icon,
  onClick,
  danger = false,
  disabled,
}: SelectAction & { disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-0.5 py-1.5 text-[0.6875rem] font-medium whitespace-nowrap disabled:opacity-40 lg:flex-none lg:flex-row lg:gap-1.5 lg:px-3 lg:py-2 lg:text-sm ${
        danger ? "text-danger hover:bg-danger-soft" : "hover:bg-canvas"
      }`}
    >
      <Icon>{icon}</Icon>
      <span className="lg:hidden">{short}</span>
      <span className="max-lg:hidden">{label}</span>
    </button>
  );
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** The corner tick on a tile while selecting. */
export function SelectMark({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full border-2 ${
        on
          ? "border-surface bg-fg text-surface shadow-sm"
          : "border-white bg-black/20"
      }`}
    >
      {on && (
        <svg
          viewBox="0 0 24 24"
          className="size-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m5.5 12.5 4.5 4.5 8.5-10" />
        </svg>
      )}
    </span>
  );
}

/** A selected tile: the photo steps back inside a quiet frame. */
export const selectedFrame = "bg-fg/15";
export const selectedPhoto = "scale-[0.88]";
