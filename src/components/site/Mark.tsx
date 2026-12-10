import { BRAND } from "@/config/brand";

/*
 * useQyber mark: drawn by referensi/tools/make-assets.mjs (a 4 x 4 index grid with one cell refused), replaced by the
 * owner's logo through referensi/tools/apply-owner-assets.mjs when it arrives. A plain <img> keeps small sizes crisp;
 * MARK_V is the sha256 prefix of the file so browsers fetch the new bytes whenever the mark changes.
 */
export const MARK_V = "f52cc25f";
export const MARK_SRC = `/brand/mark.webp?v=${MARK_V}`;

export function Mark({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <img src={MARK_SRC} width={size} height={size} alt="" aria-hidden="true" className={className} decoding="async" />
  );
}

export function Wordmark() {
  return (
    <span className="wordmark">
      <Mark size={26} />
      <span>{BRAND.name}</span>
    </span>
  );
}
