import { memo, useEffect, useRef, useState } from 'react';

/** Play the original audio when permitted, while respecting the shared game sound switch.
 * Browsers may deny audible autoplay; the clip then plays muted until the viewer enables sound.
 */
// Prefer a smaller Wikimedia transcode of the same clip, never a different scene.
function focusLightSource(src: string): string {
  const match = src.match(/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/([a-f0-9]\/[a-f0-9]{2})\/([^/#?]+\.webm)(#t=.*)?$/i);
  if (!match) return src;
  const [, folder, name, fragment = ''] = match;
  return 'https://upload.wikimedia.org/wikipedia/commons/transcoded/' + folder + '/' + name + '/' + name + '.480p.vp9.webm' + fragment;
}

export const FocusClip = memo(function FocusClip({ src, duration, soundEnabled, preferAudio, onRemaining, onFinished }: { src: string; duration: number; soundEnabled: boolean; preferAudio: boolean; onRemaining: (seconds: number) => void; onFinished?: () => Promise<boolean> }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const callbacks = useRef({ onRemaining, onFinished });
  callbacks.current = { onRemaining, onFinished };
  const clipStart = Number(src.match(/#t=(\d+(?:\.\d+)?)/)?.[1] ?? 0);
  const clipEnd = clipStart + duration;
  const [source, setSource] = useState(() => focusLightSource(src));
  const [silent, setSilent] = useState(true);
  const [loading, setLoading] = useState(true);
  const [needsPlay, setNeedsPlay] = useState(false);
  const [failed, setFailed] = useState(false);
  const progressed = useRef(false);
  const finishing = useRef(false);
  const finished = useRef(false);
  const lastSecond = useRef(duration);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { if (retryTimer.current !== undefined) clearTimeout(retryTimer.current); }, []);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let active = true;
    setLoading(true);
    setFailed(false);
    setNeedsPlay(false);
    video.muted = true;
    video.defaultMuted = true;
    setSilent(true);
    const timer = setTimeout(() => {
      if (active && !progressed.current && source !== src) setSource(src);
    }, 7000);
    video.play().catch(() => { if (active) setNeedsPlay(true); });
    return () => { active = false; clearTimeout(timer); video.pause(); };
  }, [source, src]);
  useEffect(() => {
    if ((!soundEnabled || !preferAudio) && videoRef.current) {
      videoRef.current.muted = true;
      setSilent(true);
    }
  }, [soundEnabled, preferAudio]);
  const finish = () => {
    if (finishing.current || finished.current || !callbacks.current.onFinished) return;
    finishing.current = true;
    void callbacks.current.onFinished().then(ok => {
      finishing.current = false;
      finished.current = ok;
      if (!ok) retryTimer.current = setTimeout(finish, 700);
    }).catch(() => {
      finishing.current = false;
      retryTimer.current = setTimeout(finish, 700);
    });
  };
  const update = () => {
    const video = videoRef.current;
    if (!video || video.seeking || video.readyState < 2 || video.currentTime < clipStart - 0.05) return;
    const remaining = Math.max(0, Math.ceil(clipEnd - video.currentTime));
    if (video.currentTime > clipStart + 0.05) progressed.current = true;
    if (!video.paused) { setLoading(false); setNeedsPlay(false); }
    if (lastSecond.current !== remaining) {
      lastSecond.current = remaining;
      callbacks.current.onRemaining(remaining);
    }
    if (video.currentTime >= clipEnd - 0.08) {
      video.pause();
      setLoading(false);
      callbacks.current.onRemaining(0);
      finish();
    }
  };
  const failure = () => {
    if (!progressed.current && source !== src) { setSource(src); return; }
    setFailed(true); setLoading(false); setNeedsPlay(true);
  };
  const play = () => {
    const video = videoRef.current;
    if (!video || finished.current || finishing.current) return;
    if (failed) {
      progressed.current = false;
      lastSecond.current = duration;
      callbacks.current.onRemaining(duration);
      setFailed(false); setLoading(true); video.load();
    }
    video.muted = !(soundEnabled && preferAudio);
    setSilent(video.muted);
    video.play().then(() => setNeedsPlay(false)).catch(() => {
      video.muted = true;
      setSilent(true);
      video.play().catch(() => setNeedsPlay(true));
    });
  };
  return (
    <div className="relative min-h-[180px] min-w-[min(70vw,480px)]">
      <video key={source} ref={videoRef} data-testid="visual-memory-video" src={source}
        muted={silent} autoPlay playsInline disablePictureInPicture disableRemotePlayback preload="auto"
        onPlaying={update} onTimeUpdate={update} onPause={update}
        onEnded={() => { const video = videoRef.current; if (video && video.currentTime >= clipEnd - 0.35) { callbacks.current.onRemaining(0); finish(); } else failure(); }}
        onWaiting={() => setLoading(true)}
        onError={failure}
        className="block w-full max-w-[1400px] max-h-[66vh] h-auto object-contain select-none" />
      {loading && !failed && <div className="absolute inset-0 grid place-items-center text-white text-sm font-bold pointer-events-none">جارٍ تحميل المقطع…</div>}
      {failed && <div className="absolute inset-0 grid place-items-center text-white text-sm font-bold pointer-events-none">تعذر تحميل المقطع — حاول مرة أخرى</div>}
      {(needsPlay || (silent && soundEnabled && preferAudio)) && (
        <button type="button" onClick={play}
          className="absolute bottom-3 right-3 rounded-xl bg-white px-3 py-2 text-sm font-black text-[#1F112E] shadow">
          {failed ? 'إعادة المحاولة' : needsPlay ? 'تشغيل المقطع' : 'تشغيل صوت المقطع'}
        </button>
      )}
    </div>
  );
});
