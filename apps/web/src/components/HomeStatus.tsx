import type { PcStatus } from "@memoria/shared";
import { usePcStatus } from "../lib/client/pc-status.ts";
import PcDetails from "./PcDetails.tsx";

interface Props {
  initial: PcStatus;
  /** The server's clock when the page was made. */
  renderedAt: number;
  className?: string;
}

/**
 * The home PC as a card, kept up to date while it's on screen (Upload and
 * Admin). The header pill shows the same thing in brief.
 */
export default function HomeStatus({
  initial,
  renderedAt,
  className = "mt-10",
}: Props) {
  const status = usePcStatus(initial, true);
  return (
    <div
      className={`rounded-xl border border-line bg-surface p-4 ${className}`}
    >
      <PcDetails status={status} renderedAt={renderedAt} />
    </div>
  );
}
