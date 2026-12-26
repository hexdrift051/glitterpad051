import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Per-process preview host allow-list (Vite 5.4 reads config.server.allowedHosts).
const previewAllowedHosts = (process.env.PREVIEW_ALLOWED_HOSTS ?? "")
  .split(",")
  .map((host) => host.trim())
  .filter(Boolean);
const hostAllowList = previewAllowedHosts.length > 0 ? { allowedHosts: previewAllowedHosts } : {};

export default defineConfig({
  plugins: [react()],
  server: { host: "0.0.0.0", port: 3000, ...hostAllowList },
  preview: { host: "0.0.0.0", port: 3000, ...hostAllowList },
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          maps: ["leaflet", "react-leaflet"],
          three: ["three", "@react-three/fiber", "@react-three/drei"],
          charts: ["recharts"],
        },
      },
    },
  },
});
