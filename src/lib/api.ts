export class ApiError extends Error {}

async function readJson(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  // A bare 504/502 from the host has no JSON body, so explain it instead of showing a code.
  if (res.status === 504) throw new ApiError("The server took too long to answer. Try again in a moment.");
  throw new ApiError(data?.error || `Request failed (${res.status}).`);
}

async function postJSON<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return readJson(res) as Promise<T>;
}

export type Caption = { text: string; say: string };
export type Ad = { productName: string; script: string; captions: Caption[]; price: string; callToAction: string };
export type AdResponse = Ad & { model: string; fallback: string };
export const writeAd = (product: string, previousScript?: string) => postJSON<AdResponse>("/api/script", { product, previousScript });

export type VoiceId = "female" | "male" | "deep";
export const VOICES: { id: VoiceId; label: string; description: string }[] = [
  { id: "female", label: "Sarah", description: "Bright and friendly" },
  { id: "male", label: "George", description: "Warm and trusted" },
  { id: "deep", label: "Adam", description: "Deep and bold" },
];

export type TimedCaption = { text: string; start: number; end: number };
export type VoiceResponse = {
  audio: string;
  duration: number;
  captions: TimedCaption[];
  timing: "voice" | "estimated";
  provider: string;
  fallback: string;
};
export const makeVoice = (script: string, captions: Caption[], voice: VoiceId) =>
  postJSON<VoiceResponse>("/api/voice", { script, captions, voice });

/** Save a blob URL as a file. */
export function download(url: string, name: string) {
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
}
