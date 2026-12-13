import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "PIB Press Room — Scraper Desk",
    short_name: "Scraper Desk",
    description: "Browse Press Information Bureau releases by region, language and date.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f6f0e4",
    theme_color: "#2e2419",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
