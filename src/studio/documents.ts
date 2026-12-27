import { digest, type DocumentFile, type Job, type RequestFn } from './jobs';
import type { Source } from './model';
import { norm } from './model';
const pdf = 'application/pdf';
export async function identify(file: File) {
  if (!file.size || file.size > 25 * 1024 * 1024)
    throw Error('حجم الملف يجب أن يكون بين بايت واحد و٢٥ ميجابايت.');
  const buf = await file.arrayBuffer();
  const header = String.fromCharCode(...new Uint8Array(buf.slice(0, 12)));
  const mime = header.startsWith('%PDF-')
    ? pdf
    : header.startsWith('\x89PNG\r\n\x1a\n')
      ? 'image/png'
      : header.startsWith('\xff\xd8\xff')
        ? 'image/jpeg'
        : header.startsWith('RIFF') && header.slice(8) === 'WEBP'
          ? 'image/webp'
          : '';
  if (!mime || file.type !== mime) throw Error('الصيغة لا تطابق محتوى الملف.');
  return digest(buf);
}
async function openPDF(file: File) {
  const lib = await import('pdfjs-dist');
  lib.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const task = lib.getDocument({ data: await file.arrayBuffer(), maxImageSize: 16000000 });
  try {
    const doc = await task.promise;
    if (!doc.numPages || doc.numPages > 80) throw Error();
    return doc;
  } catch {
    await task.destroy();
    throw Error('تعذّر فتح PDF. تأكد أنه غير مشفّر ولا يتجاوز ٨٠ صفحة.');
  }
}
function canvas(w: number, h: number, max: number) {
  const ratio = Math.min(2, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * ratio));
  c.height = Math.max(1, Math.round(h * ratio));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  return { c, ctx, ratio };
}
async function draw(file: File, num: number, max: number, doc?: Awaited<ReturnType<typeof openPDF>>) {
  if (doc) {
    const p = await doc.getPage(num);
    try {
      const view = p.getViewport({ scale: 1 }),
        { c, ctx, ratio } = canvas(view.width, view.height, max);
      await p.render({ canvas: c, canvasContext: ctx, viewport: p.getViewport({ scale: ratio }) })
        .promise;
      return c;
    } finally {
      p.cleanup();
    }
  }
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 16000000)
      throw Error('الصورة كبيرة جدًا. استخدم صورة أصغر من ١٦ ميجابكسل.');
    const { c, ctx } = canvas(bitmap.width, bitmap.height, max);
    ctx.drawImage(bitmap, 0, 0, c.width, c.height);
    return c;
  } finally {
    bitmap.close();
  }
}
export async function image(file: File, num = 1, max = 1800) {
  const doc = file.type === pdf ? await openPDF(file) : undefined;
  try {
    return (await draw(file, num, max, doc)).toDataURL('image/jpeg', 0.88);
  } finally {
    await doc?.loadingTask.destroy();
  }
}
export async function describe(file: File): Promise<DocumentFile> {
  const id = await identify(file),
    doc = file.type === pdf ? await openPDF(file) : undefined;
  try {
    return {
      id,
      file,
      count: doc?.numPages || 1,
      preview: (await draw(file, 1, 220, doc)).toDataURL('image/jpeg', 0.8),
    };
  } finally {
    await doc?.loadingTask.destroy();
  }
}
export function usable(text: string) {
  return (
    norm(text).length >= 35 &&
    !/�|[\u0000-\u0008]|(?:\b\w\s){8}|(?:\p{Script=Arabic}\s){8}|(?:هللا|ةنجل|مالسإلا)/u.test(text)
  );
}
export async function extract(
  job: Job,
  request: RequestFn,
  save: (j: Job) => Promise<void>,
  signal: AbortSignal,
) {
  let j = job;
  for (const d of job.docs) {
    if (j.pages.filter((p) => p.doc === d.id).length === d.count) continue;
    const doc = d.file.type === pdf ? await openPDF(d.file) : undefined;
    try {
      let details: any[] = [];
      if (doc) {
        const form = new FormData();
        form.append('file', d.file);
        details = (await request('extract', form)).pages;
        if (details.length !== d.count) throw Error('عدد صفحات الملف غير متطابق. راجع الملف.');
      }
      for (let num = 1; num <= d.count; num++) {
        signal.throwIfAborted();
        const id = d.id + ':' + num;
        if (j.pages.some((p) => p.id === id)) continue;
        const base = details[num - 1];
        const c = await draw(d.file, num, 1800, doc);
        const { c: small, ctx } = canvas(c.width, c.height, 192);
        ctx.drawImage(c, 0, 0, small.width, small.height);
        const blank = ctx
          .getImageData(0, 0, small.width, small.height)
          .data.every((v, i) => i % 4 === 3 || v > 248);
        let text = base?.text || '',
          method = 'PyMuPDF',
          warning = '',
          review = false;
        if ((base?.broken || !usable(text)) && !blank) {
          const ocr = await request('ocr', { image: c.toDataURL('image/jpeg', 0.9) });
          if (ocr.text) {
            text = ocr.text;
            method = 'OCR';
            review = ocr.confidence < 68 || !!base?.broken;
          } else {
            review = true;
            warning = 'القراءة غير مؤكدة. صحّحها يدويًا أو جرّب القراءة البصرية.';
          }
        }
        if (blank && !text.trim()) {
          method = 'فارغة';
          warning = 'صفحة فارغة';
        } else if (!usable(text)) warning = 'راجع ترتيب النص وجودة القراءة قبل التحليل.';
        else if (base?.table || base?.visual || method === 'OCR')
          warning = 'راجع النص والأرقام والعناصر البصرية قبل التحليل.';
        if (!blank && !usable(text)) review = true;
        if (review) warning = 'قراءة منخفضة الثقة. صحّح النص ثم أكّد مراجعته، أو استخدم القراءة البصرية.';
        const page: Source = {
          id,
          doc: d.id,
          file: d.file.name,
          num,
          text,
          method,
          review,
          nativeText: base?.broken ? base.text : undefined,
          thumb: small.toDataURL('image/jpeg', 0.8),
          visual: base?.visual || !doc,
          warning,
        };
        j = { ...j, pages: [...j.pages, page] };
        await save(j);
      }
    } finally {
      await doc?.loadingTask.destroy();
    }
  }
  await save({ ...j, stage: 1 });
}

// XHR exposes byte-level upload events. File inspection and OCR have their own counters.
export function uploadPdf(
  data: FormData,
  jobId: string,
  token: string | undefined,
  signal: AbortSignal | undefined,
  progress: (pct: number) => void,
) {
  return new Promise<any>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const cancel = () => xhr.abort();
    xhr.open('POST', '/api/pdf/v2/extract');
    xhr.timeout = 115000;
    xhr.responseType = 'json';
    xhr.setRequestHeader('X-Studio-Job', jobId);
    if (token) xhr.setRequestHeader('Authorization', 'Bearer ' + token);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) progress(Math.floor((100 * e.loaded) / e.total));
    };
    xhr.onerror = xhr.ontimeout = () =>
      reject(Error('تعذّر رفع هذا الملف. أعد المحاولة عند استقرار الاتصال.'));
    xhr.onabort = () => reject(new DOMException('', 'AbortError'));
    xhr.onloadend = () => signal?.removeEventListener('abort', cancel);
    xhr.onload = () =>
      xhr.status === 200 && Array.isArray(xhr.response?.pages)
        ? resolve(xhr.response)
        : reject(Error(xhr.response?.error || 'تعذّر قراءة ملف PDF.'));
    signal?.throwIfAborted();
    signal?.addEventListener('abort', cancel, { once: true });
    xhr.send(data);
  });
}
