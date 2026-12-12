import { useEffect, useRef } from 'react';

// Only reversed-word prompts are slowed and amplified; answer audio stays natural.
export function ReversedWordPlayer({ src }: { src: string }) {
  const contextRef = useRef<AudioContext | null>(null);

  useEffect(() => () => {
    const context = contextRef.current;
    contextRef.current = null;
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  }, []);

  const setSpeed = (audio: HTMLAudioElement) => {
    audio.defaultPlaybackRate = 0.8;
    audio.playbackRate = 0.8;
  };

  const play = (audio: HTMLAudioElement) => {
    setSpeed(audio);
    audio.volume = 1;
    if (contextRef.current) {
      void contextRef.current.resume().catch(() => {});
      return;
    }
    // Same-origin assets support Web Audio without a CORS-related silent output.
    if (typeof AudioContext === 'undefined' || new URL(audio.currentSrc || audio.src, window.location.href).origin !== window.location.origin) return;
    try {
      const context = new AudioContext();
      contextRef.current = context;
      void context.resume().then(() => {
        if (contextRef.current !== context || context.state !== 'running') return;
        const gain = context.createGain();
        gain.gain.value = 1.7;
        const limiter = context.createDynamicsCompressor();
        limiter.threshold.value = -6;
        limiter.knee.value = 6;
        limiter.ratio.value = 16;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.15;
        const output = context.createGain();
        output.gain.value = 0.9;
        gain.connect(limiter);
        limiter.connect(output);
        output.connect(context.destination);
        context.createMediaElementSource(audio).connect(gain);
      }).catch(() => {
        if (contextRef.current === context) contextRef.current = null;
        if (context.state !== 'closed') void context.close().catch(() => {});
      });
    } catch {
      // Native playback remains available on browsers without Web Audio.
    }
  };

  return (
    <audio
      className="mx-auto mt-4 w-full max-w-md"
      src={src}
      controls
      preload="metadata"
      aria-label="الصوت المعكوس"
      onLoadedMetadata={(event) => setSpeed(event.currentTarget)}
      onPlay={(event) => play(event.currentTarget)}
    />
  );
}
