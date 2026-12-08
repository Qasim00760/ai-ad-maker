/**
 * Builds the finished ad video in the browser with FFmpeg (ffmpeg.wasm), so no server time or size limit applies.
 *
 * 1. A canvas draws the base frame: the product photo fills the background (blurred and darkened) and the
 *    product itself sits whole in the middle, so the on-screen text never covers it.
 * 2. Each caption, the product name and the closing card are drawn as small transparent PNGs.
 * 3. FFmpeg moves slowly across the base frame (zoom in, zoom out or pan), lays each caption over it only
 *    while the voice says those words, and adds the approved voice recording.
 */
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile } from "@ffmpeg/util";

export const W = 720;
export const H = 1280;
export const FPS = 25;
const SCALE = 2; // the base frame is drawn at 2x so the slow zoom stays sharp and smooth

export type Motion = "zoom-in" | "zoom-out" | "pan";
export type TimedCaption = { text: string; start: number; end: number };

export type AdInput = {
  photo: string; // data URL
  audio: string; // data URL (wav)
  duration: number; // seconds of voice
  productName: string;
  captions: TimedCaption[];
  price?: string;
  callToAction: string;
  motion: Motion;
};

const END_CARD = 2.6; // seconds the closing card stays after the voice ends
const TAIL = 1.2; // video continues this long after the voice

const COLORS = { ink: "#14110f", cream: "#fff8ec", accent: "#ffb020", band: "rgba(20,17,15,0.78)" };

let ffmpeg: FFmpeg | null = null;
let loading: Promise<FFmpeg> | null = null;

/** Loads FFmpeg once (about 31 MB, cached by the browser after the first time). */
export function loadFFmpeg(onLog?: (line: string) => void): Promise<FFmpeg> {
  if (ffmpeg) return Promise.resolve(ffmpeg);
  loading ??= (async () => {
    const f = new FFmpeg();
    if (onLog) f.on("log", ({ message }) => onLog(message));
    const base = `${location.origin}/ffmpeg`;
    await f.load({ coreURL: `${base}/ffmpeg-core.js`, wasmURL: `${base}/ffmpeg-core.wasm` });
    ffmpeg = f;
    return f;
  })().catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The photo could not be read."));
    img.src = src;
  });
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (!g) throw new Error("This browser cannot draw the video frames.");
  return { c, g };
}

function toBlob(c: HTMLCanvasElement, type = "image/png", quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("Frame export failed."))), type, quality));
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Where the product sits on the base frame (in output pixels). Captions stay outside this box. */
export const PRODUCT_BOX = { x: 60, y: 270, w: 600, h: 660 };
export const MAX_ZOOM = 1.12;
/** Top of the caption images: below the product even at full zoom (the box inside the image starts 10 px lower). */
export const CAPTION_Y = Math.ceil(H / 2 + (PRODUCT_BOX.y + PRODUCT_BOX.h - H / 2) * MAX_ZOOM + 14);

/** Background, blurred cover of the photo, plus the product whole and sharp in the middle. */
export async function drawBaseFrame(photo: string): Promise<Blob> {
  const img = await loadImage(photo);
  const { c, g } = canvas(W * SCALE, H * SCALE);
  const cover = Math.max(c.width / img.width, c.height / img.height);
  g.filter = "blur(36px) brightness(0.55) saturate(1.15)";
  g.drawImage(img, (c.width - img.width * cover) / 2, (c.height - img.height * cover) / 2, img.width * cover, img.height * cover);
  g.filter = "none";
  const shade = g.createLinearGradient(0, 0, 0, c.height);
  shade.addColorStop(0, "rgba(10,8,6,0.55)");
  shade.addColorStop(0.3, "rgba(10,8,6,0.05)");
  shade.addColorStop(0.7, "rgba(10,8,6,0.05)");
  shade.addColorStop(1, "rgba(10,8,6,0.7)");
  g.fillStyle = shade;
  g.fillRect(0, 0, c.width, c.height);

  const b = { x: PRODUCT_BOX.x * SCALE, y: PRODUCT_BOX.y * SCALE, w: PRODUCT_BOX.w * SCALE, h: PRODUCT_BOX.h * SCALE };
  const fit = Math.min(b.w / img.width, b.h / img.height);
  const pw = img.width * fit;
  const ph = img.height * fit;
  const px = b.x + (b.w - pw) / 2;
  const py = b.y + (b.h - ph) / 2;
  g.save();
  g.shadowColor = "rgba(0,0,0,0.55)";
  g.shadowBlur = 60;
  g.shadowOffsetY = 24;
  roundRect(g, px, py, pw, ph, 36);
  g.fillStyle = "#000";
  g.fill();
  g.restore();
  g.save();
  roundRect(g, px, py, pw, ph, 36);
  g.clip();
  g.drawImage(img, px, py, pw, ph);
  g.restore();
  return toBlob(c, "image/jpeg", 0.92);
}

/** Break text into lines that fit the width. */
function wrap(g: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (g.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** Caption band under the product: dark rounded box, large cream text. Returns the PNG and its height. */
async function drawCaption(text: string): Promise<{ blob: Blob; h: number }> {
  const size = 46;
  const probe = canvas(10, 10).g;
  probe.font = `700 ${size}px Unbounded, sans-serif`;
  const lines = wrap(probe, text, W - 150).slice(0, 3);
  const lineH = size * 1.25;
  const boxH = Math.round(lines.length * lineH + 52);
  const { c, g } = canvas(W, boxH + 20);
  g.font = probe.font;
  const boxW = Math.min(W - 60, Math.max(...lines.map((l) => g.measureText(l).width)) + 80);
  const x = (W - boxW) / 2;
  roundRect(g, x, 10, boxW, boxH, 28);
  g.fillStyle = COLORS.band;
  g.fill();
  g.fillStyle = COLORS.cream;
  g.textAlign = "center";
  g.textBaseline = "middle";
  lines.forEach((l, i) => g.fillText(l, W / 2, 10 + 26 + lineH * (i + 0.5)));
  return { blob: await toBlob(c), h: boxH + 20 };
}

/** Product name above the product, shown for the whole video. */
async function drawTitle(name: string): Promise<Blob> {
  const { c, g } = canvas(W, 200);
  // Shrink a little for long names, then wrap onto two lines rather than making the text tiny.
  let size = 56;
  g.font = `800 ${size}px Unbounded, sans-serif`;
  while (g.measureText(name).width > W - 100 && size > 44) {
    size -= 2;
    g.font = `800 ${size}px Unbounded, sans-serif`;
  }
  let lines = wrap(g, name, W - 100);
  while (lines.length > 2 && size > 30) {
    size -= 2;
    g.font = `800 ${size}px Unbounded, sans-serif`;
    lines = wrap(g, name, W - 100);
  }
  lines = lines.slice(0, 2);
  g.fillStyle = COLORS.cream;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = "rgba(0,0,0,0.6)";
  g.shadowBlur = 18;
  const lineH = size * 1.2;
  const top = 100 - (lines.length * lineH) / 2;
  lines.forEach((l, i) => g.fillText(l, W / 2, top + lineH * (i + 0.5)));
  g.shadowBlur = 0;
  g.fillStyle = COLORS.accent;
  g.fillRect(W / 2 - 40, top + lineH * lines.length + 10, 80, 6);
  return toBlob(c);
}

/** Closing card: price (if given) and the call to action, at the bottom of the frame. */
async function drawEndCard(price: string | undefined, cta: string): Promise<Blob> {
  const { c, g } = canvas(W, 300);
  g.textAlign = "center";
  g.textBaseline = "middle";
  let y = 60;
  if (price) {
    g.font = `800 64px Unbounded, sans-serif`;
    const pw = g.measureText(price).width + 70;
    roundRect(g, (W - pw) / 2, y - 48, pw, 96, 48);
    g.fillStyle = COLORS.accent;
    g.fill();
    g.fillStyle = COLORS.ink;
    g.fillText(price, W / 2, y + 3);
    y += 120;
  } else y = 110;
  g.font = `700 44px Unbounded, sans-serif`;
  const lines = wrap(g, cta, W - 140).slice(0, 2);
  const boxW = Math.max(...lines.map((l) => g.measureText(l).width)) + 80;
  const boxH = lines.length * 56 + 36;
  roundRect(g, (W - boxW) / 2, y - 28, boxW, boxH, 26);
  g.fillStyle = COLORS.cream;
  g.fill();
  g.fillStyle = COLORS.ink;
  lines.forEach((l, i) => g.fillText(l, W / 2, y - 28 + 18 + 56 * (i + 0.5)));
  return toBlob(c);
}

/** FFmpeg zoompan expressions for each camera move. `n` is the number of frames. */
export function motionFilter(motion: Motion, frames: number): string {
  const n = Math.max(frames - 1, 1);
  const zmax = MAX_ZOOM; // small enough that the zoomed product never reaches the title or the captions
  const zoomIn = `1+${(zmax - 1).toFixed(3)}*on/${n}`;
  const zoomOut = `${zmax}-${(zmax - 1).toFixed(3)}*on/${n}`;
  const center = { x: "iw/2-(iw/zoom/2)", y: "ih/2-(ih/zoom/2)" };
  const [z, x, y] =
    motion === "zoom-in"
      ? [zoomIn, center.x, center.y]
      : motion === "zoom-out"
        ? [zoomOut, center.x, center.y]
        : // pan: a steady 1.12 zoom that drifts from the left edge to the right edge
          ["1.08", `(iw-iw/zoom)*on/${n}`, center.y]; // 1.08 keeps the drift inside the 60 px side margin
  return `zoompan=z='${z}':x='${x}':y='${y}':d=${frames}:s=${W}x${H}:fps=${FPS}`;
}

/** Seconds of the finished video for a voice of this length. */
export const videoLength = (voiceSeconds: number) => Math.round((voiceSeconds + TAIL) * 100) / 100;

/** The full FFmpeg command: inputs are base.jpg, voice.wav, title.png, end.png, then one PNG per caption. */
export function buildArgs(input: Pick<AdInput, "duration" | "motion">, captions: { start: number; end: number; y: number }[]): string[] {
  const total = videoLength(input.duration);
  const frames = Math.round(total * FPS);
  const endStart = Math.max(input.duration - 0.4, total - END_CARD);
  const fade = (label: string, from: number, to: number) =>
    `${label}loop=loop=-1:size=1,fps=${FPS},format=rgba,fade=t=in:st=${from.toFixed(2)}:d=0.3:alpha=1,fade=t=out:st=${Math.max(from, to - 0.3).toFixed(2)}:d=0.3:alpha=1`;

  const parts: string[] = [`[0:v]${motionFilter(input.motion, frames)},format=yuv420p[bg]`];
  parts.push(`[2:v]loop=loop=-1:size=1,fps=${FPS},format=rgba,fade=t=in:st=0.2:d=0.5:alpha=1[title]`);
  parts.push(`[bg][title]overlay=0:40:shortest=1[v0]`);
  let last = "v0";
  captions.forEach((cap, i) => {
    const end = Math.min(cap.end, endStart);
    if (end - cap.start < 0.5) return;
    parts.push(`${fade(`[${4 + i}:v]`, cap.start, end)}[c${i}]`);
    parts.push(`[${last}][c${i}]overlay=0:${cap.y}:enable='between(t,${cap.start.toFixed(2)},${end.toFixed(2)})'[v${i + 1}]`);
    last = `v${i + 1}`;
  });
  parts.push(`[3:v]loop=loop=-1:size=1,fps=${FPS},format=rgba,fade=t=in:st=${endStart.toFixed(2)}:d=0.4:alpha=1[end]`);
  parts.push(`[${last}][end]overlay=0:${H - 300}:enable='gte(t,${endStart.toFixed(2)})',format=yuv420p[out]`);

  return [
    "-i", "base.jpg",
    "-i", "voice.wav",
    "-i", "title.png",
    "-i", "end.png",
    ...captions.flatMap((_, i) => ["-i", `cap${i}.png`]),
    "-filter_complex", parts.join(";"),
    "-map", "[out]",
    "-map", "1:a",
    "-af", `apad=pad_dur=${TAIL}`,
    "-t", total.toFixed(2),
    "-r", String(FPS),
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", "23",
    "-pix_fmt", "yuv420p",
    "-c:a", "aac",
    "-b:a", "128k",
    "-movflags", "+faststart",
    "ad.mp4",
  ];
}

/** Renders the ad and returns an MP4 blob. `onProgress` gets 0..1. */
export async function buildAdVideo(input: AdInput, onProgress: (p: number, label: string) => void): Promise<Blob> {
  onProgress(0.02, "Loading the video tool");
  const f = await loadFFmpeg();
  await document.fonts.load("700 40px Unbounded");
  await document.fonts.load("800 40px Unbounded");

  onProgress(0.06, "Drawing the frames");
  const [base, title, end] = await Promise.all([drawBaseFrame(input.photo), drawTitle(input.productName), drawEndCard(input.price, input.callToAction)]);
  const caps = await Promise.all(input.captions.map((c) => drawCaption(c.text)));

  await f.writeFile("base.jpg", await fetchFile(base));
  await f.writeFile("voice.wav", await fetchFile(input.audio));
  await f.writeFile("title.png", await fetchFile(title));
  await f.writeFile("end.png", await fetchFile(end));
  await Promise.all(caps.map(async (c, i) => f.writeFile(`cap${i}.png`, await fetchFile(c.blob))));

  const total = videoLength(input.duration);
  const onLog = ({ message }: { message: string }) => {
    const m = /time=(\d+):(\d+):(\d+\.\d+)/.exec(message);
    if (m) {
      const t = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
      onProgress(0.1 + 0.88 * Math.min(t / total, 1), "Building the video");
    }
  };
  f.on("log", onLog);
  try {
    const args = buildArgs(input, input.captions.map((c) => ({ ...c, y: CAPTION_Y })));
    const code = await f.exec(args);
    if (code !== 0) throw new Error("FFmpeg could not build the video.");
    const data = await f.readFile("ad.mp4");
    onProgress(1, "Done");
    return new Blob([new Uint8Array(data as Uint8Array)], { type: "video/mp4" });
  } finally {
    f.off("log", onLog);
    for (const name of ["base.jpg", "voice.wav", "title.png", "end.png", "ad.mp4", ...caps.map((_, i) => `cap${i}.png`)]) {
      await f.deleteFile(name).catch(() => {});
    }
  }
}
