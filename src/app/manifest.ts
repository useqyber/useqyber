import type { MetadataRoute } from "next";
import { BRAND } from "@/config/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BRAND.name}: LMS signatures checked on Robinhood Chain`,
    short_name: BRAND.name,
    description: BRAND.slogan,
    start_url: "/",
    display: "standalone",
    background_color: "#050605",
    theme_color: "#050605",
    icons: [
      { src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
