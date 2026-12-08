import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const promptsDir = join(dir, "..", "prompts");
const cache = new Map();
async function loadPrompt(name) {
  if (!cache.has(name)) cache.set(name, await readFile(join(promptsDir, name), "utf8"));
  return cache.get(name);
}

import { ModelError } from "./gemini.js";
import { adJsonSchema, adSchema } from "./schemas.js";
/**
 * Models often use typographic characters (non-breaking hyphens, en/em dashes, curly quotes) that look
 * machine-written on screen and paste badly. Turn them into plain keyboard characters.
 */
export function plainText(text) {
  return text
    .replace(/[\u00a0\u2007\u2009\u202f]/g, " ") // non-breaking and thin spaces
    .replace(/(\w)[\u2010\u2011](\w)/g, "$1-$2") // hyphen look-alikes inside a word: sci-fi
    .replace(/\s*[\u2012-\u2015]\s*/g, ", ") // dashes used as punctuation become a comma
    .replace(/[\u2018\u2019\u201b\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201f\u2033]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/,\s*([.,?!])/g, "$1") // a dash at a sentence end left ", ." behind
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

const words = (t) => t.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff' ]+/g, " ").split(/\s+/).filter(Boolean);

/** Keep only captions whose "say" words really appear in the script, in order, so they can be timed to the voice. */
export function checkCaptions(script, captions) {
  const sw = words(script);
  let from = 0;
  const kept = [];
  for (const c of captions) {
    const say = words(c.say);
    let at = -1;
    for (let i = from; i <= sw.length - say.length && say.length; i++) {
      if (say.every((w, k) => sw[i + k] === w)) {
        at = i;
        break;
      }
    }
    if (at >= 0) {
      kept.push({ text: plainText(c.text), say: plainText(c.say) });
      from = at + say.length;
    }
  }
  return kept;
}

const MAX_CAPTION_WORDS = 6;
/** A caption must be short enough to read at a glance. */
export const captionOk = (text) => text.trim().split(/\s+/).length <= MAX_CAPTION_WORDS;

/** Writes the ad: spoken script, product name, timed captions, price and call to action. */
export async function writeAd({ product, previousScript }, generate, opts = {}) {
  const [system, template] = await Promise.all([loadPrompt("system.txt"), loadPrompt("script_prompt.txt")]);
  const retryNote = previousScript
    ? `\nThe shopkeeper asked for a different take. Do not repeat this earlier script:\n<previous_script>\n${previousScript}\n</previous_script>\n`
    : "";
  const prompt = template.replace("{{product}}", product).replace("{{retry_note}}", retryNote);
  let ad;
  for (let attempt = 0; attempt < 2; attempt++) {
    const note =
      attempt === 0
        ? ""
        : "\nYour last answer had on-screen lines that were too long or copied whole sentences from the script. Each caption text must be 2 to 6 words, a short summary such as \"Tan, brown or black\", not a sentence from the script.\n";
    const out = await generate({ system, prompt: prompt + note, schema: adJsonSchema, temperature: 0.85, thinkingLevel: "MINIMAL" }, opts);
    const parsed = adSchema.safeParse(out);
    if (!parsed.success) throw new ModelError("The writer returned an incomplete ad. Try again.", 502);
    ad = parsed.data;
    if (ad.captions.every((c) => captionOk(c.text))) break;
  }
  const script = plainText(ad.script);
  // Lines that are still too long to read in a moment are left out rather than shown in small text.
  const short = ad.captions.filter((c) => captionOk(c.text));
  return {
    productName: plainText(ad.product_name),
    script,
    captions: checkCaptions(script, short.length ? short : ad.captions),
    price: plainText(ad.price),
    callToAction: plainText(ad.call_to_action),
  };
}
