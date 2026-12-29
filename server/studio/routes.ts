import { artwork } from './artwork';
import express from 'express';
import multer from 'multer';
import { createHash } from 'node:crypto';
import firebase from '../../firebase-applet-config.json';
import { inspectPdfWithPyMuPdf, readStudioImage } from '../pymupdfBridge';
import { saveDeck } from '../storage';
import { assemble, clean, makeQuestion, cells } from '../../src/studio/model';
import { StudioError } from './gateway';
import { engineStatus, lessonEngine } from './lessonEngine';
import { lesson, sources } from './lesson';

const router = express.Router();
export const studioRouter = router;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 25 * 1024 * 1024, fields: 0 },
}).single('file');
const users = new Map<string, { until: number; uid: string; admin: boolean }>();
const limits = new Map<string, { until: number; n: number }>();
const active = new Set<string>();
let extracting = false;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
function allow(id: string, limit: number) {
  const now = Date.now();
  if (limits.size > 2000) for (const [k, v] of limits) if (v.until < now) limits.delete(k);
  let cur = limits.get(id);
  if (!cur || cur.until < now) {
    cur = { until: now + 60000, n: 0 };
    limits.set(id, cur);
  }
  if (++cur.n > limit || limits.size > 4000)
    throw new StudioError('انتظر قليلًا قبل المحاولة مجددًا.', 429, cur.until, true);
}
async function identity(req: express.Request) {
  if (
    process.env.YEMKEN_LOCAL_ONLY === 'true' &&
    process.env.STUDIO_LOCAL_TEST === 'true' &&
    !process.env.RENDER &&
    req.socket.remoteAddress === '127.0.0.1' &&
    ['localhost', '127.0.0.1'].includes(req.hostname) &&
    !req.headers['x-forwarded-for']
  )
    return { uid: 'local', admin: true };
  const token = req.get('Authorization')?.match(/^Bearer (\S{20,10000})$/)?.[1];
  if (!token) throw new StudioError('سجّل الدخول لاستخدام الاستوديو.', 401);
  const key = hash(token),
    cached = users.get(key);
  if (cached && cached.until > Date.now()) return cached;
  const response = await fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' +
      encodeURIComponent(firebase.apiKey),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token }),
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    },
  );
  if (response.status >= 500) throw new StudioError('تعذر الاتصال بخدمة الحسابات.', 503);
  const user = (await response.json())?.users?.[0];
  if (!response.ok || !user?.localId || user.disabled)
    throw new StudioError('انتهت جلسة الحساب. سجّل الدخول مجددًا.', 401);
  const admin =
    user.emailVerified === true &&
    (user.email?.toLowerCase() === 'yazanmohaamed070@gmail.com' ||
      process.env.PDF_ADMIN_UIDS?.split(',')
        .map((x) => x.trim())
        .includes(user.localId));
  const info = { uid: user.localId, admin: !!admin, until: Date.now() + 60000 };
  if (users.size >= 500) users.clear();
  users.set(key, info);
  return info;
}
export function owns(uid: string, job: string) {
  return (
    typeof job === 'string' &&
    job.startsWith(hash(uid).slice(0, 24) + '-') &&
    /^[0-9a-f]{24}-[0-9a-f-]{36}$/.test(job)
  );
}
function reply(res: express.Response, e: unknown) {
  if (res.destroyed) return;
  const err =
    e instanceof StudioError
      ? e
      : new StudioError('تعذّرت معالجة هذه الخطوة. راجع المدخلات وأعد المحاولة.', 422);
  if (err.until > Date.now()) res.set('Retry-After', String(Math.ceil((err.until - Date.now()) / 1000)));
  res.status(err.status).json({ error: err.message, until: err.until, retryable: err.resumable });
}
router.use(async (req, res, next) => {
  try {
    res.set('Cache-Control', 'private, no-store');
    const user = await identity(req);
    if (!owns(user.uid, req.get('X-Studio-Job') || ''))
      throw new StudioError('لا يمكنك فتح هذه المسودة.', 403);
    allow(user.uid, 90);
    res.locals.user = user;
    next();
  } catch (e) {
    reply(res, e);
  }
});
router.get('/status', (_req, res) => {
  res.json({
    admin: res.locals.user.admin,
    providers: res.locals.user.admin ? engineStatus() : undefined,
  });
});
router.post('/extract', (req, res) => {
  if (extracting)
    return reply(
      res,
      new StudioError('تجري قراءة ملف آخر. أعد المحاولة بعد ثوانٍ.', 429, Date.now() + 3000),
    );
  extracting = true;
  upload(req, res, async (err) => {
    try {
      const f = req.file;
      if (
        err ||
        !f ||
        f.mimetype !== 'application/pdf' ||
        !f.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))
      )
        throw new StudioError('ملف PDF غير صالح أو حجمه أكبر من ٢٥ ميجابايت.');
      const result = await inspectPdfWithPyMuPdf(f.buffer, {
        studio: true,
        maxRenderPages: 0,
        maxEmbeddedImages: 0,
      });
      if (
        !result.available ||
        !result.totalPages ||
        result.totalPages > 80 ||
        result.totalPages !== result.pages.length
      )
        throw new StudioError('تعذّر فتح هذا الملف. تحقّق من سلامته ومن عدم تشفيره وعدد صفحاته.');
      res.json({
        pages: result.pages.map((p) => ({
          num: p.num,
          text: p.text,
          visual: p.hasVisuals || p.hasTables || !!p.imageCount || !!p.drawingsCount,
          table: p.hasTables,
          broken: p.brokenMap,
        })),
      });
    } catch (e) {
      reply(res, e);
    } finally {
      extracting = false;
    }
  });
});
function jpeg(data: unknown) {
  if (
    typeof data !== 'string' ||
    data.length > 4200000 ||
    !data.startsWith('data:image/jpeg;base64,/9j/') ||
    !/^[A-Za-z0-9+/]+=*$/.test(data.slice(23))
  )
    throw new StudioError('الصورة غير صالحة أو كبيرة.');
  return data;
}
router.post('/ocr', async (req, res) => {
  try {
    allow('ocr:' + res.locals.user.uid, 45);
    const text = await readStudioImage(jpeg(req.body.image).slice(23));
    res.json(text || { text: '', confidence: 0 });
  } catch (e) {
    reply(res, e);
  }
});
router.post('/save', (req, res) => {
  try {
    const { plan, config, items, pages } = req.body;
    const docs = pages?.length ? sources(pages, 200000) : [];
    if (!Array.isArray(plan?.topics) || !Array.isArray(items) || !clean(plan.title, 160))
      throw new StudioError('بيانات المسابقة غير كاملة.');
    const expected = cells(config, plan.topics.length);
    if (items.length !== expected.length) throw new StudioError('المسابقة غير مكتملة.');
    const safe = {
      title: plan.title,
      subject: clean(plan.subject),
      topics: plan.topics.map((t: any) => ({
        name: clean(t.name, 90),
        objectives: [],
        facts: [],
        refs: [],
      })),
    };
    const qs = expected.map((c) => {
      const q = items.find((x: any) => x?.id === c.id);
      if (q?.status !== 'approved' || q.difficulty !== c.level || q.teamIndex !== c.team)
        throw new StudioError('راجع الخانات قبل الحفظ.');
      const item = makeQuestion(
        c,
        safe.topics[c.cat],
        {
          ...q,
          sourceSnippet: clean(q.sourceSnippet, 900),
          imageBase64: q.imageBase64 ? jpeg(q.imageBase64) : undefined,
        },
        docs.find((p) => p.id === q.sourceRef),
      );
      item.status = 'approved';
      return item;
    });
    const deck = assemble('pdf_' + req.get('X-Studio-Job'), safe, config, qs, docs);
    saveDeck(deck);
    res.json({ deck });
  } catch (e) {
    reply(res, e);
  }
});
router.post('/:action', async (req, res) => {
  const user = res.locals.user;
  if (active.size >= 2 || active.has(user.uid))
    return reply(
      res,
      new StudioError('يجري تنفيذ طلب آخر. انتظر حتى يكتمل.', 429, Date.now() + 5000, true),
    );
  active.add(user.uid);
  const abort = new AbortController();
  res.once('close', () => {
    if (!res.writableEnded) abort.abort();
  });
  try {
    if (req.body.consent !== 'groq-lesson') throw new StudioError('المعالجة الخارجية تحتاج موافقتك.', 403);
    allow('ai:' + user.uid, 16);
    const action = req.params.action;
    const used = (name: string) => res.set('X-Lesson-Engine', name);
    const ask = lessonEngine(abort.signal, req.body.allowNvidia === true, used);
    if (action === 'test') {
      if (!user.admin || !['Groq', 'NVIDIA'].includes(req.body.provider))
        throw new StudioError('للمشرفين فقط.', 403);
      await lessonEngine(abort.signal, false, used, req.body.provider)(
        'أعد JSON {"ok":true}',
        {},
        64,
        (x) => x.ok === true,
      );
      res.json({ providers: engineStatus() });
    } else if (action === 'compose' || action === 'inspect') {
      if (req.body.visualConsent !== true) throw new StudioError('تحتاج الصورة إلى موافقة مستقلة.', 403);
      const [page] = sources([req.body.page], 200000);
      res.json(await artwork(action, page, req.body, jpeg(req.body.image), ask));
    } else if (action === 'vision') {
      const r = await ask(
        'انسخ النص والجدول من الصورة بأمانة. اترك غير المقروء فارغًا. أعد JSON {"text":""}',
        {},
        3200,
        (x) => !!clean(x.text, 12000),
        jpeg(req.body.image),
      );
      res.json({ text: r.text });
    } else res.json(await lesson(action, req.body, ask));
  } catch (e) {
    reply(res, e);
  } finally {
    active.delete(user.uid);
  }
});
