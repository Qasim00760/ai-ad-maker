import { useEffect, useState } from "react";
import { PhonePreview } from "./components/Preview";
import { ProductStep, ScriptStep, StepRail, VideoStep, VoiceStep, type Stage } from "./components/Steps";
import type { Ad, TimedCaption, VoiceId } from "./lib/api";
import { ApiError, download, makeVoice, writeAd } from "./lib/api";
import { buildAdVideo, loadFFmpeg, type Motion } from "./lib/adVideo";
import { fileName, preparePhoto } from "./lib/photo";

const message = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

export default function App() {
  const [stage, setStage] = useState<Stage>("product");
  const [photo, setPhoto] = useState("");
  const [product, setProduct] = useState("");
  const [ad, setAd] = useState<Ad | null>(null);
  const [adNote, setAdNote] = useState("");
  const [scriptApproved, setScriptApproved] = useState(false);
  const [voice, setVoice] = useState<VoiceId>("female");
  const [audio, setAudio] = useState("");
  const [duration, setDuration] = useState(0);
  const [timed, setTimed] = useState<TimedCaption[]>([]);
  const [voiceNote, setVoiceNote] = useState("");
  const [voiceWarn, setVoiceWarn] = useState(false);
  const [voiceApproved, setVoiceApproved] = useState(false);
  const [motion, setMotion] = useState<Motion>("zoom-in");
  const [video, setVideo] = useState("");
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");
  const [building, setBuilding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Start downloading FFmpeg once the voice step is reached, so the build starts sooner.
  useEffect(() => {
    if (stage === "voice" || stage === "video") loadFFmpeg().catch(() => {});
  }, [stage]);

  const go = (next: Stage) => {
    setError("");
    setStage(next);
  };

  async function handlePhoto(file: File) {
    setError("");
    try {
      setPhoto(await preparePhoto(file));
      setVideo("");
    } catch (err) {
      setError(message(err, "Could not read that photo."));
    }
  }

  async function write(previous?: string) {
    setBusy(true);
    setError("");
    try {
      const res = await writeAd(product.trim(), previous);
      const { model, fallback, ...next } = res;
      setAd(next);
      setAdNote(fallback ? `Written by the backup model (${model}) because the first one was not available.` : "");
      // A new script means any voice made for the old one no longer matches it.
      setScriptApproved(false);
      setAudio("");
      setVoiceApproved(false);
      setVideo("");
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not write the ad. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleVoice() {
    if (!ad) return;
    setBusy(true);
    setError("");
    try {
      // Exactly the approved script and captions.
      const res = await makeVoice(ad.script, ad.captions, voice);
      setAudio(res.audio);
      setDuration(res.duration);
      setTimed(res.captions);
      setVoiceApproved(false);
      setVideo("");
      setVoiceWarn(Boolean(res.fallback));
      setVoiceNote(
        res.fallback
          ? `Voice by ${res.provider}, because ElevenLabs was not available: ${res.fallback.replace(/\.$/, "")}. The text timing is estimated.`
          : `Voice by ${res.provider}.`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not make the voice. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleBuild() {
    if (!ad) return;
    setBuilding(true);
    setError("");
    setVideo("");
    setProgress(0);
    try {
      // The approved photo, script text and voice clip; nothing is regenerated here.
      const blob = await buildAdVideo(
        { photo, audio, duration, productName: ad.productName, captions: timed, price: ad.price, callToAction: ad.callToAction, motion },
        (p, label) => {
          setProgress(p);
          setProgressLabel(label);
        },
      );
      setVideo(URL.createObjectURL(blob));
    } catch (err) {
      setError(message(err, "The video could not be built. Try again."));
    } finally {
      setBuilding(false);
    }
  }

  function startOver() {
    setStage("product");
    setPhoto("");
    setProduct("");
    setAd(null);
    setScriptApproved(false);
    setAudio("");
    setTimed([]);
    setVoiceNote("");
    setVoiceApproved(false);
    setVideo("");
    setError("");
  }

  const done: Record<Stage, boolean> = { product: Boolean(ad), script: scriptApproved, voice: voiceApproved, video: Boolean(video) };

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          AI Ad Maker
        </div>
        <StepRail stage={stage} done={done} />
      </header>

      <div className="layout">
        <main className="work">
          {stage === "product" && (
            <ProductStep
              photo={photo}
              product={product}
              busy={busy}
              error={error}
              onPhoto={handlePhoto}
              onProduct={setProduct}
              onSubmit={async () => {
                if (await write()) go("script");
              }}
            />
          )}
          {stage === "script" && ad && (
            <ScriptStep
              ad={ad}
              busy={busy}
              error={error}
              note={adNote}
              onRetry={() => write(ad.script)}
              onApprove={() => {
                setScriptApproved(true);
                go("voice");
              }}
              onBack={() => go("product")}
            />
          )}
          {stage === "voice" && (
            <VoiceStep
              voice={voice}
              audio={audio}
              busy={busy}
              error={error}
              note={voiceNote}
              warn={voiceWarn}
              onVoice={setVoice}
              onMake={handleVoice}
              onApprove={() => {
                setVoiceApproved(true);
                go("video");
              }}
              onBack={() => go("script")}
            />
          )}
          {stage === "video" && (
            <VideoStep
              motion={motion}
              progress={progress}
              label={progressLabel}
              building={building}
              video={video}
              error={error}
              onMotion={setMotion}
              onBuild={handleBuild}
              onDownload={() => ad && download(video, fileName(ad.productName))}
              onNew={startOver}
              onBack={() => go("voice")}
            />
          )}
        </main>

        <aside className="side" aria-label="Preview of your ad">
          <PhonePreview photo={photo} ad={ad} audio={voiceApproved ? audio : ""} timed={timed} video={video} />
        </aside>
      </div>
    </div>
  );
}
