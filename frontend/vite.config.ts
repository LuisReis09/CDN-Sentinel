import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: "127.0.0.1",
    proxy: {
      "/docs": { target: "http://127.0.0.1:5000", changeOrigin: true },
      "/swaggerui": { target: "http://127.0.0.1:5000", changeOrigin: true },
      "/swagger.json": { target: "http://127.0.0.1:5000", changeOrigin: true },
      "/api": {
        target: "http://127.0.0.1:5000",
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    proxy: {
      "/docs": { target: "http://127.0.0.1:5000", changeOrigin: true },
      "/swaggerui": { target: "http://127.0.0.1:5000", changeOrigin: true },
      "/swagger.json": { target: "http://127.0.0.1:5000", changeOrigin: true },
      "/api": {
        target: "http://127.0.0.1:5000",
        changeOrigin: true,
      },
    },
  },
});
