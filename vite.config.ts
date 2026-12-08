import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // ffmpeg.wasm starts its own worker; pre-bundling breaks the worker's URL.
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"] },
  server: { proxy: { "/api": "http://localhost:3001" } },
  test: { environment: "node", include: ["tests/**/*.test.{js,ts}"] },
});
