import type { ReactNode } from "react";

/** Slideshow, Select and the like: an icon, with its word on wider screens. */
export const toolClass =
  "-my-1 flex shrink-0 items-center gap-1.5 rounded-full p-1.5 font-medium text-accent hover:bg-accent-soft sm:px-2";

export function ToolIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-5"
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
