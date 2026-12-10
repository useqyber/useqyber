import { BRAND } from "@/config/brand";

/** Header cells (UI recon: boxed nav cells). */
export const NAV = [
  { href: "/verify", label: "Verify" },
  { href: "/trees", label: "Trees" },
  { href: "/vault", label: "Vault" },
  { href: "/keys", label: "Keys" },
  { href: "/evidence", label: "Evidence" },
  { href: "/docs", label: "Docs" },
] as const;

export const NAV_MORE = [
  { href: "/roadmap", label: "Roadmap" },
  { href: "/token", label: BRAND.symbol },
] as const;

/** Every public route, for the sitemap. */
export const ROUTES = ["/", "/verify", "/trees", "/vault", "/keys", "/evidence", "/docs", "/roadmap", "/token"] as const;
