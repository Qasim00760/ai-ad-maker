/**
 * Times the on-screen captions to the voice.
 *
 * ElevenLabs returns the start time of every character it speaks, so each caption can appear exactly when
 * the voice reaches its "say" words. The backup voice (Gemini) gives no timings, so there the times are
 * estimated from the length of each word and the pauses at punctuation.
 */

const norm = (w) => w.toLowerCase().replace(/[^a-z0-9؀-ۿ']+/g, "");

/** Words of the script with their start and end times, from ElevenLabs character alignment. */
export function wordsFromAlignment({ characters, character_start_times_seconds: starts, character_end_times_seconds: ends }) {
  const words = [];
  let cur = null;
  characters.forEach((ch, i) => {
    if (/\s/.test(ch)) {
      if (cur) words.push(cur);
      cur = null;
      return;
    }
    if (!cur) cur = { word: "", start: starts[i], end: ends[i] };
    cur.word += ch;
    cur.end = ends[i];
  });
  if (cur) words.push(cur);
  return words.flatMap((w) => splitWord(w));
}

/** "2,500." becomes the words the caption matcher expects ("2", "500"), sharing the word's time. */
function splitWord(w) {
  const parts = w.word.toLowerCase().split(/[^a-z0-9؀-ۿ']+/).filter(Boolean);
  return parts.map((p) => ({ word: p, start: w.start, end: w.end }));
}

/** Estimated word times when the voice gives none: time is shared by word length, with pauses at punctuation. */
export function estimateWords(script, duration) {
  const raw = script.split(/\s+/).filter(Boolean);
  const weight = (w) => w.length + 2 + (/[.!?]$/.test(w) ? 6 : /[,]$/.test(w) ? 3 : 0);
  const total = raw.reduce((s, w) => s + weight(w), 0) || 1;
  const lead = Math.min(0.15, duration * 0.02);
  const usable = Math.max(duration - lead * 2, 0.1);
  let t = lead;
  const out = [];
  for (const w of raw) {
    const d = (weight(w) / total) * usable;
    out.push(...splitWord({ word: w, start: t, end: t + d * 0.8 }));
    t += d;
  }
  return out;
}

const MIN_SHOW = 1.4; // seconds; shorter is too fast to read

/**
 * Give each caption a start and end time. A caption starts just before its "say" words are spoken and stays
 * until the next caption starts (or the voice ends). Captions whose words cannot be found are spread into the gaps.
 */
export function timeCaptions(captions, words, duration) {
  const ws = words.map((w) => norm(w.word));
  let from = 0;
  const found = captions.map((c) => {
    const say = c.say.toLowerCase().split(/[^a-z0-9؀-ۿ']+/).filter(Boolean);
    for (let i = from; i <= ws.length - say.length && say.length; i++) {
      if (say.every((w, k) => ws[i + k] === w)) {
        from = i + say.length;
        return Math.max(0, words[i].start - 0.12);
      }
    }
    return null;
  });

  // Fill in captions that were not found, evenly between their neighbours.
  const starts = [...found];
  for (let i = 0; i < starts.length; i++) {
    if (starts[i] !== null) continue;
    const prev = i > 0 ? starts[i - 1] : 0;
    let j = i;
    while (j < starts.length && starts[j] === null) j++;
    const next = j < starts.length ? starts[j] : duration;
    const step = (next - prev) / (j - i + 1);
    for (let k = i; k < j; k++) starts[k] = prev + step * (k - i + (i === 0 && prev === 0 ? 0 : 1));
  }

  const timed = captions.map((c, i) => ({
    text: c.text,
    start: round(starts[i]),
    end: round(i + 1 < captions.length ? starts[i + 1] - 0.1 : duration),
  }));
  // A caption too short to read keeps the screen until it can be read: the caption after it is dropped.
  const readable = [];
  for (const c of timed) {
    const last = readable.at(-1);
    if (last && last.end - last.start < MIN_SHOW) last.end = c.end;
    else readable.push(c);
  }
  const last = readable.at(-1);
  if (readable.length > 1 && last.end - last.start < MIN_SHOW) readable.at(-2).end = readable.pop().end;
  return readable;
}

const round = (n) => Math.round(n * 100) / 100;

/** Length in seconds of a 16-bit mono WAV. */
export function wavSeconds(wav) {
  const rate = wav.readUInt32LE(24);
  const dataLen = wav.readUInt32LE(40);
  return dataLen / (rate * 2);
}
