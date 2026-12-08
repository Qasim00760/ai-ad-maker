import { useEffect, useRef, useState } from "react";
import type { Ad, TimedCaption } from "../lib/api";

/**
 * Phone-shaped preview of the ad, laid out like the finished video: product name on top, the product in the
 * middle, captions underneath. It fills in as each step is approved, and plays the real video at the end.
 */
export function PhonePreview({
  photo,
  ad,
  audio,
  timed,
  video,
}: {
  photo: string;
  ad: Ad | null;
  audio: string;
  timed: TimedCaption[];
  video: string;
}) {
  const [caption, setCaption] = useState(0);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [now, setNow] = useState(0);

  // Without a voice yet, step through the captions so the shop owner can see them on the frame.
  useEffect(() => {
    if (!ad?.captions.length || playing) return;
    const id = setInterval(() => setCaption((c) => (c + 1) % ad.captions.length), 2200);
    return () => clearInterval(id);
  }, [ad, playing]);

  const live = playing ? timed.find((c) => now >= c.start && now <= c.end)?.text : ad?.captions[caption % Math.max(ad.captions.length, 1)]?.text;

  if (video) {
    return (
      <div className="phone">
        <video className="phone-video" src={video} controls playsInline autoPlay />
      </div>
    );
  }

  return (
    <div className="phone-wrap">
      <div className="phone">
        {photo ? (
          <>
            <div className="phone-bg" style={{ backgroundImage: `url(${photo})` }} />
            {ad && <p className="phone-title">{ad.productName}</p>}
            <img className="phone-product" src={photo} alt="Your product" />
            {live && (
              <p className="phone-caption" key={live}>
                {live}
              </p>
            )}
          </>
        ) : (
          <div className="phone-empty">
            <svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true">
              <rect x="7" y="11" width="34" height="26" rx="4" fill="none" stroke="currentColor" strokeWidth="2.5" />
              <circle cx="18" cy="21" r="3.5" fill="currentColor" />
              <path d="M9 34l10-9 7 6 6-5 8 8" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
            </svg>
            <span>Your product photo shows here</span>
          </div>
        )}
      </div>
      {audio && timed.length > 0 && (
        <div className="phone-sound">
          <audio
            ref={audioRef}
            src={audio}
            controls
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
          />
          <p>Play the voice to see the text change with it.</p>
        </div>
      )}
    </div>
  );
}
