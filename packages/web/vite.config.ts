import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      // The app is kept on the phone so it opens in a basement without signal. A new build replaces the old
      // copy as a whole (page and scripts together), takes over at once and reloads the page, so a phone
      // never runs an old page against new scripts. The blank page after a redeploy came from exactly that mix.
      includeAssets: ["icon.svg"],
      manifest: {
        name: "Site Visit Copilot",
        short_name: "Site Visit",
        description: "Turns a site visit into a filled checklist with evidence.",
        theme_color: "#fdfdfb",
        background_color: "#fdfdfb",
        display: "standalone",
        start_url: "/",
        icons: [{ src: "icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,woff2}"],
        cleanupOutdatedCaches: true,
        // API calls always go to the network. What was done offline waits in the outbox (src/offline).
        navigateFallbackDenylist: [/^\/api\//, /^\/webhooks\//],
        runtimeCaching: [
          {
            // A photo never changes once it has an id, so one that was seen is kept for the evidence view offline.
            urlPattern: ({ url, request }) => request.method === "GET" && url.pathname.startsWith("/api/photos/"),
            handler: "CacheFirst",
            options: { cacheName: "photos", cacheableResponse: { statuses: [200] }, expiration: { maxEntries: 400, maxAgeSeconds: 14 * 24 * 60 * 60, purgeOnQuotaError: true } },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:8787" },
  },
});
