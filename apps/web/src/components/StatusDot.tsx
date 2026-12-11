export type DotTone = "neutral" | "ok" | "warn" | "danger" | "accent";

const tones: Record<DotTone, string> = {
  // Hollow: off, or not known.
  neutral: "border-[1.5px] border-fg-muted",
  ok: "bg-ok",
  warn: "bg-warn",
  danger: "bg-danger",
  accent: "bg-accent",
};

/** A small coloured dot for a state; `pulse` while something is happening. */
export default function StatusDot({
  tone,
  pulse = false,
  className = "",
}: {
  tone: DotTone;
  pulse?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex size-2 shrink-0 rounded-full ${tones[tone]} ${className}`}
    >
      {pulse && (
        <span
          className={`absolute inset-0 animate-ping rounded-full opacity-60 motion-reduce:hidden ${tones[tone]}`}
        />
      )}
    </span>
  );
}
