import { z } from "zod";

export const MAX_PRODUCT_LEN = 200;

export const productSchema = z.object({
  product: z.string().trim().min(3, "Type one line about the product.").max(MAX_PRODUCT_LEN),
  previousScript: z.string().trim().max(2000).optional(), // sent on "try again" so the model writes something different
});

const caption = z.object({
  text: z.string().trim().min(1).max(60),
  say: z.string().trim().min(1).max(80),
});

/** What the language model must return for an ad. */
export const adSchema = z.object({
  product_name: z.string().trim().min(1).max(50),
  script: z.string().trim().min(20).max(800),
  captions: z.array(caption).min(1).max(6),
  price: z.string().trim().max(30),
  call_to_action: z.string().trim().min(1).max(40),
});
/** JSON Schema form, the shape both Gemini and Groq expect for structured output. */
export const adJsonSchema = z.toJSONSchema(adSchema);

export const VOICES = ["female", "male", "deep"];

export const voiceRequestSchema = z.object({
  script: z.string().trim().min(10).max(800, "The script is too long for one ad. Try again for a shorter one."),
  captions: z.array(caption).max(6).default([]),
  voice: z.enum(VOICES).default("female"),
});
