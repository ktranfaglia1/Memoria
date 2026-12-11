import type { ReactNode } from "react";

export type AlertTone = "info" | "success" | "warning" | "error";

const styles: Record<AlertTone, { box: string; icon: string }> = {
  info: { box: "border-line bg-surface", icon: "text-fg-muted" },
  success: { box: "border-ok/30 bg-ok-soft", icon: "text-ok" },
  warning: { box: "border-warn/30 bg-warn-soft", icon: "text-warn" },
  error: { box: "border-danger/30 bg-danger-soft", icon: "text-danger" },
};

// 24×24 line icons: i in a circle, a tick, a triangle with !, a circle with !.
const icons: Record<AlertTone, ReactNode> = {
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
  success: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.5 12.5 2.5 2.5 4.5-5" />
    </>
  ),
  warning: (
    <>
      <path d="M10.3 4.6 3.2 17a2 2 0 0 0 1.7 3h14.2a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0Z" />
      <path d="M12 10v4M12 17h.01" />
    </>
  ),
  error: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 8v5M12 16h.01" />
    </>
  ),
};

interface Props {
  tone?: AlertTone;
  children: ReactNode;
  className?: string;
}

/**
 * A banner for something worth reading: a result, a heads-up or a problem.
 * Errors are announced at once (role="alert"); the rest politely.
 */
export default function Alert({
  tone = "info",
  children,
  className = "",
}: Props) {
  const style = styles[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`flex gap-2.5 rounded-lg border p-3 text-sm ${style.box} ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        className={`mt-px size-[1.125rem] shrink-0 ${style.icon}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {icons[tone]}
      </svg>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
