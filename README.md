# AI Ad Maker

A website that turns **one product photo and one line of text** into a finished video advertisement for a small shop.

1. Upload a product photo and type one line, for example *Handmade leather wallet, three colours, Rs 2,500*.
2. The app writes a short ad script plus the text for the screen. **Approve** it or **Try again**.
3. Pick a voice. The script is read aloud. **Approve** it or **Try again**.
4. Pick a camera move (slow zoom in, slow zoom out, pan). The app builds a 9:16 video: the photo moves slowly, the product name sits at the top, short text lines appear while the voice says them, and a closing card shows the price and call to action.
5. Watch it and download the MP4.

**Live:** see the link in the repository description.

## Sample ads

Made on the live site from three different product photos and one line each:

| Video | Product line | Voice | Camera |
|---|---|---|---|
| [sample-1-leather-wallet.mp4](examples/sample-1-leather-wallet.mp4) | Handmade leather wallet, three colours: tan, brown and black, Rs 2,500 | Sarah | Slow zoom in |
| [sample-2-gajar-halwa.mp4](examples/sample-2-gajar-halwa.mp4) | Fresh homemade gajar halwa with dry fruits, 1 kg box, Rs 1,200 | George | Pan across |
| [sample-3-embroidered-kurti.mp4](examples/sample-3-embroidered-kurti.mp4) | Hand embroidered white cotton kurti, sizes S to XL, Rs 3,500 | Sarah | Slow zoom out |

On the live site each ad took about 5 to 15 seconds for the script, 2 to 3 seconds for the voice and about 50 seconds to build the video in the browser.

## How it works

| Part | Tool |
|---|---|
| Website | React + Vite |
| Ad script | Groq (Gemini as backup) |
| Voice | ElevenLabs with word timestamps (Gemini TTS as backup) |
| Video | FFmpeg (ffmpeg.wasm) in the browser: `zoompan` for movement, `overlay` for timed text |

Why each tool was chosen: [docs/tools.md](docs/tools.md).

The text on screen is timed from ElevenLabs' character timestamps, so each line appears when the voice reaches the words it is about. With the backup voice the timing is estimated from word lengths.

The video is built in the shop owner's browser, so there is no server time limit and the photo is never uploaded. The first build downloads FFmpeg (about 31 MB, then cached).

## Run it

```bash
npm install
cp .env.example .env    # add GEMINI_API_KEY, GROQ_API_KEY, ELEVENLABS_API_KEY
npm run dev             # http://localhost:5173
npm test
```

On Vercel, add the same three keys under **Settings > Environment Variables**. Never put keys in the code.

## Project layout

```
src/App.tsx              the four steps and what each button does
src/components/          step screens and the phone preview
src/lib/adVideo.ts       draws the frames and runs FFmpeg
server/pipeline.js       asks the model for the ad and checks the on-screen lines
server/elevenlabs.js     voice with timestamps
server/timing.js         turns timestamps into start and end times for each line
prompts/                 the instructions given to the model
examples/                the three sample ads
tests/                   30 tests for the server, timing and the FFmpeg command
```
