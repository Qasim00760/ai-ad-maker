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

/** Writes the ad: spoken script, product name, timed captions, price and call to action. */
export async function writeAd({ product, previousScript }, generate, opts = {}) {
  const [system, template] = await Promise.all([loadPrompt("system.txt"), loadPrompt("script_prompt.txt")]);
  const retryNote = previousScript
    ? `\nThe shopkeeper asked for a different take. Do not repeat this earlier script:\n<previous_script>\n${previousScript}\n</previous_script>\n`
    : "";
  const prompt = template.replace("{{product}}", product).replace("{{retry_note}}", retryNote);
  const out = await generate({ system, prompt, schema: adJsonSchema, temperature: 0.85, thinkingLevel: "LOW" }, opts);
  const parsed = adSchema.safeParse(out);
  if (!parsed.success) throw new ModelError("The writer returned an incomplete ad. Try again.", 502);
  const ad = parsed.data;
  const script = plainText(ad.script);
  return {
    productName: plainText(ad.product_name),
    script,
    captions: checkCaptions(script, ad.captions),
    price: plainText(ad.price),
    callToAction: plainText(ad.call_to_action),
  };
}
