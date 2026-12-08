import { useRef, useState } from "react";
import type { Ad, VoiceId } from "../lib/api";
import { VOICES } from "../lib/api";
import type { Motion } from "../lib/adVideo";

export type Stage = "product" | "script" | "voice" | "video";

export const STAGES: { id: Stage; label: string }[] = [
  { id: "product", label: "Product" },
  { id: "script", label: "Script" },
  { id: "voice", label: "Voice" },
  { id: "video", label: "Video" },
];

export function StepRail({ stage, done }: { stage: Stage; done: Record<Stage, boolean> }) {
  return (
    <ol className="rail" aria-label="Steps">
      {STAGES.map((s, i) => {
        const state = s.id === stage ? "current" : done[s.id] ? "done" : "todo";
        return (
          <li key={s.id} className={`rail-item ${state}`} aria-current={state === "current" ? "step" : undefined}>
            <span className="rail-num">{state === "done" ? "✓" : i + 1}</span>
            {s.label}
          </li>
        );
      })}
    </ol>
  );
}

const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
const seconds = (t: string) => Math.round((words(t) / 160) * 60);

const EXAMPLES = [
  "Handmade leather wallet, three colours, Rs 2,500",
  "Fresh homemade gajar halwa, 1 kg box, Rs 1,200",
  "Hand embroidered cotton kurti, sizes S to XL",
];

export function ProductStep({
  photo,
  product,
  busy,
  error,
  onPhoto,
  onProduct,
  onSubmit,
}: {
  photo: string;
  product: string;
  busy: boolean;
  error: string;
  onPhoto: (f: File) => void;
  onProduct: (t: string) => void;
  onSubmit: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const ready = Boolean(photo) && product.trim().length >= 3;
  return (
    <section className="step">
      <h1>Your product</h1>
      <p className="lead">One clear photo and one line about it. The app writes the ad, reads it out and builds the video.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onSubmit();
        }}
      >
        <button
          type="button"
          className={`drop ${over ? "over" : ""} ${photo ? "has-photo" : ""}`}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            const f = e.dataTransfer.files[0];
            if (f) onPhoto(f);
          }}
        >
          {photo ? (
            <>
              <img src={photo} alt="" />
              <span className="drop-change">Change photo</span>
            </>
          ) : (
            <>
              <span className="drop-title">Upload a product photo</span>
              <span className="drop-help">Click or drop a JPG or PNG. A plain background and good light work best.</span>
            </>
          )}
        </button>
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && onPhoto(e.target.files[0])} />

        <label className="label" htmlFor="product">
          About the product
        </label>
        <input
          id="product"
          className="text"
          value={product}
          onChange={(e) => onProduct(e.target.value)}
          placeholder="For example: handmade leather wallet, three colours, Rs 2,500"
          maxLength={200}
        />
        <p className="help">Add the price if you want it in the ad. The app only uses what you write here.</p>
        <div className="examples">
          {EXAMPLES.map((ex) => (
            <button type="button" key={ex} className="example" onClick={() => onProduct(ex)}>
              {ex}
            </button>
          ))}
        </div>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button className="btn primary" type="submit" disabled={busy || !ready}>
            {busy ? "Writing the ad..." : "Write my ad"}
          </button>
        </div>
      </form>
    </section>
  );
}

export function ScriptStep({
  ad,
  busy,
  error,
  note,
  onRetry,
  onApprove,
  onBack,
}: {
  ad: Ad;
  busy: boolean;
  error: string;
  note: string;
  onRetry: () => void;
  onApprove: () => void;
  onBack: () => void;
}) {
  return (
    <section className="step">
      <h1>The script</h1>
      <p className="lead">Read what the voice will say and the text that will appear on the video.</p>
      <div className={`sheet ${busy ? "is-busy" : ""}`}>
        <div className="sheet-head">
          <span className="label">Voice-over</span>
          <span className="meta">
            {words(ad.script)} words, about {seconds(ad.script)} seconds
          </span>
        </div>
        <p className="script">{ad.script}</p>

        <span className="label">On screen</span>
        <dl className="onscreen">
          <dt>Product name</dt>
          <dd>{ad.productName}</dd>
          <dt>Text lines</dt>
          <dd>
            <ul>
              {ad.captions.map((c) => (
                <li key={c.say}>{c.text}</li>
              ))}
            </ul>
          </dd>
          {ad.price && (
            <>
              <dt>Price</dt>
              <dd>{ad.price}</dd>
            </>
          )}
          <dt>Closing line</dt>
          <dd>{ad.callToAction}</dd>
        </dl>
      </div>
      {note && <p className="note">{note}</p>}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button className="btn link" onClick={onBack} disabled={busy}>
          Back
        </button>
        <button className="btn" onClick={onRetry} disabled={busy}>
          {busy ? "Writing..." : "Try again"}
        </button>
        <button className="btn primary" onClick={onApprove} disabled={busy}>
          Approve script
        </button>
      </div>
    </section>
  );
}

export function VoiceStep({
  voice,
  audio,
  busy,
  error,
  note,
  warn,
  onVoice,
  onMake,
  onApprove,
  onBack,
}: {
  voice: VoiceId;
  audio: string;
  busy: boolean;
  error: string;
  note: string;
  warn: boolean;
  onVoice: (v: VoiceId) => void;
  onMake: () => void;
  onApprove: () => void;
  onBack: () => void;
}) {
  return (
    <section className="step">
      <h1>The voice</h1>
      <p className="lead">Pick a voice, listen to the script read aloud, then approve it or make it again.</p>
      <div className="voices" role="radiogroup" aria-label="Voice">
        {VOICES.map((v) => (
          <label key={v.id} className={`voice ${voice === v.id ? "on" : ""}`}>
            <input type="radio" name="voice" checked={voice === v.id} onChange={() => onVoice(v.id)} disabled={busy} />
            <span className="voice-name">{v.label}</span>
            <span className="voice-desc">{v.description}</span>
          </label>
        ))}
      </div>
      {audio && (
        <div className="player">
          <audio controls src={audio} autoPlay />
        </div>
      )}
      {note && <p className={warn ? "note warn" : "note"}>{note}</p>}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button className="btn link" onClick={onBack} disabled={busy}>
          Back
        </button>
        {audio ? (
          <>
            <button className="btn" onClick={onMake} disabled={busy}>
              {busy ? "Making the voice..." : "Try again"}
            </button>
            <button className="btn primary" onClick={onApprove} disabled={busy}>
              Approve voice
            </button>
          </>
        ) : (
          <button className="btn primary" onClick={onMake} disabled={busy}>
            {busy ? "Making the voice..." : "Make the voice"}
          </button>
        )}
      </div>
    </section>
  );
}

const MOTIONS: { id: Motion; label: string; description: string }[] = [
  { id: "zoom-in", label: "Slow zoom in", description: "Moves closer to the product" },
  { id: "zoom-out", label: "Slow zoom out", description: "Starts close and opens up" },
  { id: "pan", label: "Pan across", description: "Glides from left to right" },
];

export function VideoStep({
  motion,
  progress,
  label,
  building,
  video,
  error,
  onMotion,
  onBuild,
  onDownload,
  onNew,
  onBack,
}: {
  motion: Motion;
  progress: number;
  label: string;
  building: boolean;
  video: string;
  error: string;
  onMotion: (m: Motion) => void;
  onBuild: () => void;
  onDownload: () => void;
  onNew: () => void;
  onBack: () => void;
}) {
  return (
    <section className="step">
      <h1>The video</h1>
      <p className="lead">
        Choose how the camera moves over your photo. The video is built here in your browser with FFmpeg, so it can take a minute.
      </p>
      <div className="voices" role="radiogroup" aria-label="Camera move">
        {MOTIONS.map((m) => (
          <label key={m.id} className={`voice ${motion === m.id ? "on" : ""}`}>
            <input type="radio" name="motion" checked={motion === m.id} onChange={() => onMotion(m.id)} disabled={building} />
            <span className="voice-name">{m.label}</span>
            <span className="voice-desc">{m.description}</span>
          </label>
        ))}
      </div>

      {building && (
        <div className="progress" role="status" aria-live="polite">
          <div className="progress-top">
            <span>{label}</span>
            <span>{Math.round(progress * 100)}%</span>
          </div>
          <div className="bar">
            <div className="bar-fill" style={{ width: `${Math.max(progress * 100, 3)}%` }} />
          </div>
          <p className="help">Keep this tab open while the video is built.</p>
        </div>
      )}
      {video && !building && <p className="note">Your ad is ready. Watch it on the right, then download it.</p>}
      {error && <p className="error">{error}</p>}

      <div className="actions">
        <button className="btn link" onClick={onBack} disabled={building}>
          Back
        </button>
        {video && !building ? (
          <>
            <button className="btn" onClick={onBuild}>
              Build again
            </button>
            <button className="btn primary" onClick={onDownload}>
              Download video
            </button>
          </>
        ) : (
          <button className="btn primary" onClick={onBuild} disabled={building}>
            {building ? "Building..." : "Build the video"}
          </button>
        )}
      </div>
      {video && !building && (
        <button className="btn link new-ad" onClick={onNew}>
          Make an ad for another product
        </button>
      )}
    </section>
  );
}
