# Tools used and why

| Part | Tool | Why this tool |
|---|---|---|
| Website | React + Vite (TypeScript) | The brief suggests React. Four screens with upload, buttons and players are simple in React, and Vite builds the site in under a second. |
| Server | Node.js + Express on Vercel | Keeps the API keys off the browser. It only handles text in and audio out, so it stays small and fits Vercel's free plan. |
| Ad script | Groq (`openai/gpt-oss-120b`), Google Gemini as backup | Both are free and both return JSON in a fixed shape (script, product name, on-screen lines, price, closing line). Groq goes first because in live tests it answered in under 10 seconds while the newest Gemini Flash model often took more than 20. If Groq is busy or out of quota, the same request goes to Gemini automatically. |
| Voice | ElevenLabs (`eleven_flash_v2_5`), Gemini TTS as backup | ElevenLabs gives the most natural voice and its "with timestamps" endpoint also returns when each letter is spoken, which is how the on-screen text is timed to the voice. Flash v2.5 uses half the credits of other models, which matters on the 10,000-credit free plan. If ElevenLabs refuses (limit reached, plan rules), Gemini text-to-speech reads the same script and the text timing is estimated from word lengths. |
| Moving video | FFmpeg (ffmpeg.wasm, in the browser) | The brief names FFmpeg for the slow zoom and pan. Running it in the browser means no server time limit, no upload size limit and no cost, and the product photo never leaves the shop owner's computer. The `zoompan` filter makes the zoom in, zoom out or pan, `overlay` places the text, and `libx264` + AAC make a normal MP4. |
| On-screen text | HTML canvas + FFmpeg `overlay` | Each line is drawn on a canvas (rounded box, the app's fonts) and FFmpeg shows it only between its start and end time, with a short fade. Drawing with canvas gives cleaner text than FFmpeg's own text filter and needs no font file inside FFmpeg. |

## Choices worth explaining

- **One language, one stack.** Everything is TypeScript/JavaScript (React in the browser, Express on the server, FFmpeg called from JavaScript), so there is no Python service to host separately.
- **Text never covers the product.** The video is 720 x 1280 (9:16, for Reels, Shorts and WhatsApp status). The product sits whole in the middle, the product name is above it and the text lines are below it. The closing card with the price and call to action appears at the end.
- **The video matches what was approved.** The approved script and the approved voice clip are kept in the page and sent unchanged to the video step. Writing a new script clears the old voice, and making a new voice clears the old video.
- **Text stays readable.** A line that would be on screen for less than 1.4 seconds is merged with the one before it.

## Not included (future work)

- Posting the video to Facebook or Instagram automatically.
- Ads for several products at once.
- Square or landscape versions of the same ad.
- Removing the photo background with a Hugging Face model, and AI camera movement (Kling, Pika).
