import { memo, useEffect, useRef } from 'react';

// Cache complete trails. A frame only moves a few small bitmaps, even on a TV.
export const Signal = memo(function Signal({ tint = '#75ebdc', scene = 0 }: { tint?: string; scene?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pulse = useRef(0);
  useEffect(() => { pulse.current = performance.now(); }, [scene]);
  useEffect(() => {
    if (matchMedia('(pointer: coarse), (max-width: 959px)').matches) return;
    const el = canvas.current!;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false, frame = 0, previous = 0, offset = 0;
    const letters = Array.from('سجدطبعفهكويزمرصقلت٠١٢٣٤٥٦٧٨٩');
    const trails = Array.from({length: 9}, (_, i) => {
      const strip = document.createElement('canvas');
      strip.width = 32;
      strip.height = 32 * (8 + i);
      const pen = strip.getContext('2d')!;
      pen.font = 'bold 22px sans-serif';
      pen.textAlign = 'center';
      for (let j = 0; j < 8 + i; j++) {
        pen.globalAlpha = ((j + 1) / (8 + i)) ** 1.6;
        pen.fillStyle = j === 7 + i ? '#fff' : tint;
        pen.fillText(letters[(i * 13 + j * 7 + j * i) % letters.length], 16, 32 * j + 22);
      }
      return strip;
    });
    function draw(time: number) {
      frame = 0;
      if (!visible || document.hidden || reduced.matches) return;
      if (time - previous >= 48) {
        const speed = 1 + 6 * Math.max(0, 1 - (time - pulse.current) / 650) ** 2;
        offset += Math.min(80, time - previous) * .043 * speed;
        previous = time;
        const {width, height} = el;
        ctx!.clearRect(0, 0, width, height);
        for (let x = 8, i = 1; x < width; x += 23, i++) {
          const image = trails[i * 7 % trails.length];
          const size = i % 3 === 0 ? .55 : .43;
          const length = image.height * size;
          const y = ((i * 397 + offset * (.6 + i % 7 / 5)) % (height + length)) - length;
          ctx!.globalAlpha = .28 + (i * 37 % 11) / 16;
          ctx!.drawImage(image, x, y, image.width * size, length);
        }
      }
      frame = requestAnimationFrame(draw);
    }
    function sync() {
      cancelAnimationFrame(frame);
      previous = 0;
      if (reduced.matches) ctx!.clearRect(0, 0, el.width, el.height);
      else if (visible && !document.hidden) frame = requestAnimationFrame(draw);
    }
    const resize = new ResizeObserver(([{contentRect}]) => {
      const scale = Math.min(1, 1600 / Math.max(1, contentRect.width));
      el.width = Math.round(contentRect.width * scale);
      el.height = Math.round(contentRect.height * scale);
    });
    const view = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); });
    resize.observe(el);
    view.observe(el);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
    return () => {
      cancelAnimationFrame(frame);
      view.disconnect();
      resize.disconnect();
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
    };
  }, [tint]);
  return <canvas aria-hidden="true" ref={canvas} className="game-signal" />;
});
