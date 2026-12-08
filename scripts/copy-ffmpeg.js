// Copies the FFmpeg WebAssembly core into public/ffmpeg so the site serves it itself (no third-party CDN).
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "@ffmpeg", "core", "dist", "esm");
const to = join(root, "public", "ffmpeg");
mkdirSync(to, { recursive: true });
for (const f of ["ffmpeg-core.js", "ffmpeg-core.wasm"]) cpSync(join(from, f), join(to, f));
console.log("FFmpeg core copied to public/ffmpeg");
