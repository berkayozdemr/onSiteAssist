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
      // No offline cache. The app needs the network anyway, and a cached copy of an old build showed a blank
      // page after a redeploy. This ships a service worker that removes any earlier one and its caches.
      selfDestroying: true,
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
      // API calls and photos always go to the network.
      workbox: { navigateFallbackDenylist: [/^\/api\//, /^\/webhooks\//] },
    }),
  ],
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:8787" },
  },
});
