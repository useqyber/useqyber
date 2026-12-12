import { BRAND } from "@/config/brand";

/*
 * useQyber mark: the owner's logo (single-colour #CCFF00 on transparent, 4:5), trimmed and padded to a square by
 * referensi/tools/apply-owner-assets.mjs (12 Dec 2026). It is used as an image, not a CSS mask, so the exact colour of the
 * owner's file is kept. The site has one dark theme, where the lime mark stays visible. A plain <img> keeps small sizes crisp;
 * MARK_V is the sha256 prefix of the file so browsers fetch the new bytes whenever the mark changes.
 */
export const MARK_V = "e2ee3639";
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
