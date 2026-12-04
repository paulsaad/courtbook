import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MatchSlot",
    short_name: "MatchSlot",
    description: "Find a game, book a court and play: sports courts, players and coaches in Lebanon.",
    start_url: "/",
    display: "standalone",
    background_color: "#f7f8f5",
    theme_color: "#063d30",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
