import { useEffect, useRef, useState } from 'react';
import { computePixelCropRect, type NormalizedBoundingBox } from '../utils/pdfImageCropMath';
import { image } from './documents';
import type { Source } from './model';

export function Visual({
  file,
  page,
  attach,
}: {
  file: File;
  page: Source;
  attach?: (image: string) => void;
}) {
  const [open, toggle] = useState(false),
    [source, set] = useState<HTMLImageElement>(),
    [failed, fail] = useState(false);
  const [area, adjust] = useState<NormalizedBoundingBox>([0, 0, 1000, 1000]);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    image(file, page.num, 1550)
      .then(async (data) => {
        const img = new Image();
        img.src = data;
        await img.decode();
        if (live) set(img);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [file, page.num, open]);
  useEffect(() => {
    const canvas = ref.current;
    if (!source || !canvas) return;
    const { sx, sy, sw, sh } = computePixelCropRect(area, source.width, source.height, 0);
    const scale = Math.min(1, (attach ? 980 : 1550) / Math.max(sw, sh));
    canvas.width = Math.round(sw * scale);
    canvas.height = Math.round(sh * scale);
    canvas.getContext('2d')?.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  }, [source, area, open, attach]);
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>{attach ? 'اقتصاص صورة أو جدول للسؤال' : 'معاينة الصفحة الأصلية'}</summary>
      {open && (
        <>
          <canvas ref={ref} aria-label="معاينة المصدر" className="studio-preview" />
          {failed && <p>تعذر عرض هذه الصفحة.</p>}
          {attach && source && (
            <>
              <p>اضبط الحواف لإخفاء الإجابة، ثم راجع وضوح الرسم.</p>
              {['أعلى', 'يسار', 'أسفل', 'يمين'].map((label, i) => (
                <label key={label}>
                  {label}
                  <input
                    dir="ltr"
                    type="range"
                    min={i < 2 ? 0 : area[i - 2] + 65}
                    max={i < 2 ? area[i + 2] - 65 : 1000}
                    value={area[i]}
                    onChange={(e) => {
                      const next: NormalizedBoundingBox = [...area];
                      next[i] = +e.target.value;
                      adjust(next);
                    }}
                  />
                </label>
              ))}
              <button onClick={() => attach(ref.current!.toDataURL('image/jpeg', 0.85))}>
                إرفاق الجزء المحدد
              </button>
            </>
          )}
        </>
      )}
    </details>
  );
}
