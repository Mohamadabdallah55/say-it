import { computePixelCropRect, normalizeBoundingBox } from '../utils/pdfImageCropMath';
import type { QuizQuestion } from '../game/types';
import type { Job, RequestFn } from './jobs';
import { issue, norm } from './model';
import { image } from './documents';

export type Proposal = { prompt: string; imageBase64: string; original: string; pageId: string };

export function shortlist(j: Job) {
  const pages = new Set<string>();
  const topics = new Set<string>();
  const score = (q: QuizQuestion) => {
    const text = norm(q.prompt + ' ' + q.sourceSnippet);
    return (
      (/(?:جدول|رسم|مخطط|شكل|خريطه|خريطة|منحني|محور|بياني|دائره|مثلث|عمود|اتجاه|نسبه|ارتفاع|موقع)/u.test(
        text,
      )
        ? 4
        : 0) + (q.difficulty === 'medium' ? 2 : q.difficulty === 'hard' ? 1 : 0)
    );
  };
  // Keep vision optional and bounded even on 80-page books.
  return [...j.items]
    .sort((a, b) => score(b) - score(a))
    .filter((q) => {
      const p = j.pages.find((p) => p.id === q.sourceRef);
      if (
        !p?.visual ||
        score(q) < 4 ||
        q.imageBase64 ||
        q.verificationStatus !== 'verified' ||
        pages.has(p.id) ||
        topics.has(q.categoryId) ||
        j.proposals?.[q.id]
      )
        return false;
      pages.add(p.id);
      topics.add(q.categoryId);
      return true;
    })
    .slice(0, 3);
}
export async function cropPage(data: string, raw: unknown) {
  const box = normalizeBoundingBox(raw, 80);
  if (!box) return;
  const img = new Image();
  img.src = data;
  await img.decode();
  const { sx, sy, sw, sh } = computePixelCropRect(box, img.width, img.height, 0);
  if (Math.min(sw, sh) < 110 || Math.max(sw, sh) < 260) return;
  const scale = Math.min(1, 1200 / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale);
  c.height = Math.round(sh * scale);
  const ctx = c.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.92);
}
export async function propose(
  j: Job,
  q: QuizQuestion,
  request: RequestFn,
  render = image,
  crop = cropPage,
): Promise<Proposal | undefined> {
  const page = j.pages.find((p) => p.id === q.sourceRef);
  const doc = j.docs.find((d) => d.id === page?.doc);
  if (!j.consent || !j.visualConsent || !page || !doc || !q.sourceSnippet) return;
  const data = await render(doc.file, page.num, 1800);
  const { id, num, file, text } = page;
  const body = { page: { id, num, file, text, doc: page.doc }, age: j.config.age, visualConsent: true };
  const { imageBase64: _, ...question } = q;
  const suggestion = await request('compose', { ...body, question, image: data });
  if (!suggestion.found) return;
  const imageBase64 = await crop(data, suggestion.box);
  if (!imageBase64 || issue({ ...q, prompt: suggestion.prompt, imageBase64 }, j.items, j.pages)) return;
  const { pass } = await request('inspect', {
    ...body,
    question: { ...question, prompt: suggestion.prompt },
    image: imageBase64,
  });
  if (pass !== true) return;
  return { original: q.prompt, pageId: id, prompt: suggestion.prompt, imageBase64 };
}
