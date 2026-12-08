import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp, rateLimit } from "../server/app.js";
import { parseDataUrl, pcmToWav, resamplePcm } from "../server/audio.js";
import { createElevenLabsClient, ELEVEN_VOICES } from "../server/elevenlabs.js";
import { createGeminiTts, rankTtsModels } from "../server/gemini-tts.js";
import { ModelError } from "../server/gemini.js";
import { checkCaptions, writeAd } from "../server/pipeline.js";
import { adJsonSchema } from "../server/schemas.js";
import { estimateWords, timeCaptions, wordsFromAlignment } from "../server/timing.js";
import { createVoiceChain } from "../server/voice.js";

const WAV = "data:audio/wav;base64,UklGRgAAAABXQVZF";

const AD = {
  product_name: "Leather Wallet",
  script: "Tired of a wallet that falls apart? Meet our handmade leather wallet. Real leather, stitched by hand. Pick tan, brown or black. Only Rs 2,500. Order yours on WhatsApp today!",
  captions: [
    { text: "Handmade leather", say: "Meet our handmade leather" },
    { text: "Tan, brown, black", say: "Pick tan, brown" },
    { text: "Only Rs 2,500", say: "Only Rs 2,500" },
  ],
  price: "Rs 2,500",
  call_to_action: "Order on WhatsApp",
};

function fakeGenerate(ad = AD) {
  const g = vi.fn(async () => ad);
  g.modelName = () => "fake-model";
  g.fallbackReason = () => "";
  return g;
}
const VOICE_OUT = { audio: WAV, duration: 10, captions: [], timing: "voice", provider: "ElevenLabs", fallback: "" };
const fakeVoice = () => ({ speak: vi.fn(async () => VOICE_OUT) });
const noLimit = (_q, _s, next) => next();
const app = (opts = {}) =>
  createApp({ generate: fakeGenerate(), voice: fakeVoice(), limiter: noLimit, mediaLimiter: noLimit, ...opts });

/** Minimal fetch Response stand-in. */
const reply = (status, body, binary) => ({
  ok: status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
  arrayBuffer: async () => binary ?? new ArrayBuffer(0),
});

describe("ad writing", () => {
  it("sends a real JSON Schema (not a Zod object) to the model", async () => {
    const generate = fakeGenerate();
    await writeAd({ product: "handmade leather wallet, 3 colours, Rs 2,500" }, generate);
    const { schema, prompt } = generate.mock.calls[0][0];
    expect(schema).toBe(adJsonSchema);
    expect(schema.type).toBe("object");
    expect(schema.required).toEqual(["product_name", "script", "captions", "price", "call_to_action"]);
    expect(prompt).toContain("handmade leather wallet");
  });

  it("returns the ad in the shape the screens use", async () => {
    const out = await writeAd({ product: "wallet" }, fakeGenerate());
    expect(out).toEqual({
      productName: "Leather Wallet",
      script: AD.script,
      captions: AD.captions,
      price: "Rs 2,500",
      callToAction: "Order on WhatsApp",
    });
  });

  it("tells the model not to repeat a rejected script on try-again", async () => {
    const generate = fakeGenerate();
    await writeAd({ product: "wallet", previousScript: "Old draft text." }, generate);
    expect(generate.mock.calls[0][0].prompt).toContain("Old draft text.");
  });

  it("drops captions whose words are not in the script, or are out of order", () => {
    const caps = [
      { text: "A", say: "Real leather" },
      { text: "B", say: "free delivery" }, // not said
      { text: "C", say: "Meet our" }, // earlier than the caption before it
      { text: "D", say: "Order yours" },
    ];
    expect(checkCaptions(AD.script, caps).map((c) => c.text)).toEqual(["A", "D"]);
  });

  it("rejects an incomplete answer from the model", async () => {
    await expect(writeAd({ product: "wallet" }, fakeGenerate({ script: "only a script" }))).rejects.toThrow(/incomplete/);
  });
});

describe("plain text clean-up", () => {
  it("turns typographic dashes, quotes and spaces into plain characters", async () => {
    const { plainText } = await import("../server/pipeline.js");
    const raw = "Foldables felt like sci\u2011fi \u2013 now they\u2019re cheap. Supply chains matured \u2014 finally\u2026 \u201cReally.\u201d\u00a0Done \u2014.";
    expect(plainText(raw)).toBe(`Foldables felt like sci-fi, now they're cheap. Supply chains matured, finally... "Really." Done.`);
  });
});

describe("caption timing", () => {
  const alignment = (text, perChar = 0.05) => ({
    characters: [...text],
    character_start_times_seconds: [...text].map((_, i) => i * perChar),
    character_end_times_seconds: [...text].map((_, i) => (i + 1) * perChar),
  });

  it("reads word times from ElevenLabs character timings, splitting prices into the words captions use", () => {
    const words = wordsFromAlignment(alignment("Only Rs 2,500. Buy"));
    expect(words.map((w) => w.word)).toEqual(["only", "rs", "2", "500", "buy"]);
    expect(words[0]).toEqual({ word: "only", start: 0, end: 0.2 });
    expect(words[4].start).toBeCloseTo(15 * 0.05);
  });

  it("starts each caption when its words are spoken and holds it until the next one", () => {
    const words = wordsFromAlignment(alignment(AD.script, 0.07));
    const timed = timeCaptions(AD.captions, words, 12.5);
    const at = (phrase) => AD.script.indexOf(phrase) * 0.07;
    expect(timed.map((c) => c.text)).toEqual(["Handmade leather", "Tan, brown, black", "Only Rs 2,500"]);
    expect(timed[0].start).toBeCloseTo(at("Meet our") - 0.12, 1);
    expect(timed[1].start).toBeCloseTo(at("Pick tan") - 0.12, 1);
    expect(timed[0].end).toBeCloseTo(timed[1].start - 0.1, 2);
    expect(timed[2].end).toBe(12.5);
  });

  it("estimates times across the clip when the voice gives none", () => {
    const words = estimateWords("One two three. Four five six.", 6);
    expect(words).toHaveLength(6);
    expect(words[0].start).toBeLessThan(0.2);
    expect(words[5].end).toBeLessThanOrEqual(6);
    expect(words[3].start - words[2].end).toBeGreaterThan(words[1].start - words[0].end); // pause after the full stop
  });

  it("merges a caption too short to read into the one before it", () => {
    const words = estimateWords("alpha beta gamma delta epsilon zeta eta theta", 8);
    const timed = timeCaptions([{ text: "A", say: "alpha" }, { text: "B", say: "beta" }, { text: "C", say: "eta" }], words, 8);
    expect(timed.map((c) => c.text)).toEqual(["A", "C"]);
    expect(timed[0].end).toBeGreaterThan(5);
  });
});

describe("audio helpers", () => {
  it("wraps PCM in a valid 16 kHz mono WAV header", () => {
    const wav = pcmToWav(Buffer.alloc(32000), 16000);
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
    expect(wav.readUInt32LE(24)).toBe(16000);
    expect(wav.readUInt32LE(40)).toBe(32000);
    expect(wav.length).toBe(44 + 32000);
  });

  it("resamples 24 kHz speech to 16 kHz (two thirds of the samples)", () => {
    const pcm = Buffer.from(new Int16Array(2400).fill(1000).buffer);
    const out = resamplePcm(pcm, 24000, 16000);
    expect(out.length / 2).toBe(1600);
    expect(new Int16Array(out.buffer, out.byteOffset, 1600)[800]).toBe(1000);
  });

  it("parses data URLs", () => {
    const { mime, bytes } = parseDataUrl("data:audio/wav;base64,AAEC");
    expect(mime).toBe("audio/wav");
    expect([...bytes]).toEqual([0, 1, 2]);
  });
});

describe("ElevenLabs", () => {
  const timed = (text = "Hi there") => ({
    audio_base64: Buffer.alloc(3200).toString("base64"),
    alignment: { characters: [...text], character_start_times_seconds: [...text].map((_, i) => i / 10), character_end_times_seconds: [...text].map((_, i) => (i + 1) / 10) },
  });

  it("asks for 16 kHz PCM with timestamps and returns a WAV plus word times", async () => {
    const fetchImpl = vi.fn(async () => reply(200, timed()));
    const out = await createElevenLabsClient({ apiKey: "k", fetchImpl }).textToSpeech("Hi there", "male");
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`https://api.elevenlabs.io/v1/text-to-speech/${ELEVEN_VOICES.male}/with-timestamps?output_format=pcm_16000`);
    expect(JSON.parse(init.body).model_id).toBe("eleven_flash_v2_5");
    expect(out.wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(out.words.map((w) => w.word)).toEqual(["hi", "there"]);
  });

  it("on 402 for a voice, retries with a default voice the account lists", async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (url.endsWith("/voices")) return reply(200, { voices: [{ voice_id: "cloned1", category: "cloned" }, { voice_id: "premade1", category: "premade" }] });
      if (url.includes("premade1")) return reply(200, timed());
      return reply(402, { detail: { status: "paid_plan_required", message: "Free users cannot use library voices via the API." } });
    });
    const out = await createElevenLabsClient({ apiKey: "k", fetchImpl }).textToSpeech("Hello there, this is a test.");
    expect(out.wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(fetchImpl.mock.calls.at(-1)[0]).toContain("/text-to-speech/premade1");
  });

  it("surfaces ElevenLabs' own reason when it refuses", async () => {
    const fetchImpl = vi.fn(async () => reply(401, { detail: { status: "detected_unusual_activity", message: "Free Tier usage disabled." } }));
    await expect(createElevenLabsClient({ apiKey: "k", fetchImpl }).textToSpeech("Hello there.")).rejects.toThrow(/detected_unusual_activity/);
  });
});

describe("Gemini backup voice", () => {
  it("prefers the newest stable Flash TTS model", () => {
    expect(rankTtsModels(["models/gemini-2.5-flash-preview-tts", "models/gemini-3.1-flash-tts-preview", "models/gemini-3.8-flash-tts", "models/gemini-3.8-flash"])).toEqual([
      "gemini-3.8-flash-tts",
      "gemini-3.1-flash-tts-preview",
      "gemini-2.5-flash-preview-tts",
    ]);
  });

  it("asks for audio and converts the 24 kHz PCM it returns into a 16 kHz WAV", async () => {
    const pcm = Buffer.from(new Int16Array(2400).buffer).toString("base64");
    const client = {
      models: {
        list: async () => [{ name: "models/gemini-3.8-flash-tts" }],
        generateContent: vi.fn(async () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: pcm } }] } }] })),
      },
    };
    const out = await createGeminiTts({ client }).textToSpeech("Hello there.", "male");
    const req = client.models.generateContent.mock.calls[0][0];
    expect(req.model).toBe("gemini-3.8-flash-tts");
    expect(req.config.responseModalities).toEqual(["AUDIO"]);
    expect(req.config.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe("Charon");
    expect(out.words).toBeNull();
    const wav = out.wav;
    expect(wav.readUInt32LE(24)).toBe(16000);
    expect(wav.readUInt32LE(40)).toBe(1600 * 2);
  });
});

describe("voice chain", () => {
  const wav = pcmToWav(Buffer.alloc(16000 * 2 * 4), 16000); // 4 seconds
  it("falls back to the next provider, says why, and estimates caption times without word timings", async () => {
    const eleven = { textToSpeech: Object.assign(vi.fn(async () => { throw new ModelError("ElevenLabs refused the request (402: paid_plan_required)."); }), { providerName: () => "ElevenLabs" }) };
    const gemini = { textToSpeech: Object.assign(vi.fn(async () => ({ wav, words: null })), { providerName: () => "Gemini TTS" }) };
    const out = await createVoiceChain([eleven, gemini]).speak("Buy it. Love it. Keep it forever.", "female", [{ text: "Buy", say: "Buy it" }, { text: "Keep", say: "Keep it" }]);
    expect(out.provider).toBe("Gemini TTS");
    expect(out.fallback).toMatch(/402/);
    expect(out.duration).toBe(4);
    expect(out.timing).toBe("estimated");
    expect(out.audio.startsWith("data:audio/wav;base64,")).toBe(true);
    expect(out.captions.map((c) => c.text)).toEqual(["Buy", "Keep"]);
    expect(out.captions[1].end).toBe(4);
  });
});

describe("API", () => {
  it("writes an ad and reports which model answered", async () => {
    const res = await request(app()).post("/api/script").send({ product: "handmade leather wallet" });
    expect(res.status).toBe(200);
    expect(res.body.model).toBe("fake-model");
    expect(res.body.productName).toBe("Leather Wallet");
    expect(res.body.captions).toHaveLength(3);
  });

  it("rejects a product line that is too short", async () => {
    const res = await request(app()).post("/api/script").send({ product: "hi" });
    expect(res.status).toBe(400);
    expect(res.body.field).toBe("product");
  });

  it("returns the voice clip with timed captions and passes the captions on", async () => {
    const voice = fakeVoice();
    const captions = [{ text: "Handmade", say: "handmade leather" }];
    const res = await request(app({ voice })).post("/api/voice").send({ script: "A script that is long enough.", voice: "deep", captions });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(VOICE_OUT);
    expect(voice.speak.mock.calls[0]).toEqual(["A script that is long enough.", "deep", captions]);
  });

  it("refuses a script too long for one ad", async () => {
    const res = await request(app()).post("/api/voice").send({ script: "word ".repeat(200) });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/too long/);
  });

  it("rate limits repeated script requests", async () => {
    const a = createApp({ generate: fakeGenerate(), voice: fakeVoice(), limiter: rateLimit({ max: 1 }), mediaLimiter: noLimit });
    expect((await request(a).post("/api/script").send({ product: "leather wallet" })).status).toBe(200);
    expect((await request(a).post("/api/script").send({ product: "leather wallet" })).status).toBe(429);
  });
});

describe("caption length", () => {
  it("asks again once when the on-screen lines are whole sentences, then keeps only short ones", async () => {
    const long = { ...AD, captions: [{ text: "Meet our handmade leather wallet stitched by hand", say: "Meet our handmade leather" }, ...AD.captions.slice(1)] };
    const generate = fakeGenerate(long);
    const out = await writeAd({ product: "wallet" }, generate);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[1][0].prompt).toContain("2 to 6 words");
    expect(out.captions.map((c) => c.text)).toEqual(["Tan, brown, black", "Only Rs 2,500"]);
  });
});
