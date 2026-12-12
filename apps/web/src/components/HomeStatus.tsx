import type { PcStatus } from "@memoria/shared";
import { usePcStatus } from "../lib/client/pc-status.ts";
import PcDetails from "./PcDetails.tsx";

interface Props {
  initial: PcStatus;
  /** The server's clock when the page was made. */
  renderedAt: number;
  className?: string;
  /** Draw its own card (off when it sits inside one, as on Admin). */
  framed?: boolean;
}

/**
 * The home PC, kept up to date while it's on screen (a card on Upload, the
 * top of the Home PC list on Admin). The header pill shows it in brief.
 */
export default function HomeStatus({
  initial,
  renderedAt,
  className = "mt-10",
  framed = true,
}: Props) {
  const status = usePcStatus(initial, true);
  return (
    <div
      className={
        framed
          ? `rounded-xl border border-line bg-surface p-4 ${className}`
          : className
      }
    >
      <PcDetails status={status} renderedAt={renderedAt} />
    </div>
  );
}
