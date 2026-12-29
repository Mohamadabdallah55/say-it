import { countdown, retryDelay } from '../studio/retry';
import { propose, shortlist } from '../studio/illustrations';
import { Visual } from '../studio/Visual';
import { knowledge } from '../studio/knowledge';
import { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase';
import { TopNavHeader } from './TopNavHeader';
import {
  Play,
  ArrowLeft,
  ArrowRight,
  Trash2,
  Upload,
  Pause,
  Check,
  FileText,
  PenLine,
  RefreshCw,
} from 'lucide-react';
import type { QuizDeck } from '../game/types';
import { pointsForDifficulty, sanitizeDeckForExport } from '../game/pdfValidation';
import { assemble, cells, duplicate, levels, norm, type Source } from '../studio/model';
import {
  analyze,
  generate,
  checkpoint,
  compact,
  fresh,
  readable,
  focused,
  chunks,
  type Job,
} from '../studio/jobs';
import { describe, extract, image, uploadPdf } from '../studio/documents';
import { Review, Saved } from '../studio/Review';
import '../studio/studio.css';

interface Props {
  initialDeck?: QuizDeck | null;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  onStartQuick?: () => void;
  onOpenLibrary?: () => void;
  onOpenSavedMatches?: () => void;
  onBack: () => void;
  onDeckSaved: (deck: QuizDeck) => void;
  onPlayDeck: (deck: QuizDeck) => void;
}
const steps = ['رفع الدرس', 'فهم الدرس', 'إعداد المسابقة', 'صناعة الأسئلة', 'المراجعة واللعب'];
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
export function PdfStudio(p: Props) {
  const [uid, user] = useState('');
  useEffect(() => onAuthStateChanged(auth, (u) => user(u?.uid || (local ? 'local' : ''))), []);
  return (
    <div dir="rtl" className="studio-wrap">
      <TopNavHeader
        activePage="pdf_studio"
        soundEnabled={p.soundEnabled}
        onToggleSound={p.onToggleSound}
        onHome={p.onBack}
        onBack={p.onBack}
        onStartQuick={p.onStartQuick || p.onBack}
        onOpenPdfStudio={() => {}}
        onOpenLibrary={p.onOpenLibrary || p.onBack}
        onOpenSavedMatches={p.onOpenSavedMatches || p.onBack}
      />
      <main className="studio">
        {p.initialDeck ? (
          <Saved deck={p.initialDeck} onSave={p.onDeckSaved} play={p.onPlayDeck} />
        ) : uid ? (
          <Workspace {...p} uid={uid} key={uid} />
        ) : (
          <div className="studio-sheet">
            <h2>قَلْبة</h2>سجّل دخولك من القائمة لبدء مسابقة واستعادة مسوّدتك.
          </div>
        )}
      </main>
    </div>
  );
}
function Workspace({ uid, onDeckSaved, onPlayDeck }: Props & { uid: string }) {
  const [job, set] = useState<Job>(),
    [busy, work] = useState(''),
    [msg, tell] = useState(''),
    [index, pick] = useState(0),
    [usedFallback, showFallback] = useState(false),
    [stats, status] = useState<any[]>([]),
    [unsafe, warn] = useState(false);
  const current = useRef<Job | undefined>(undefined),
    task = useRef<AbortController | undefined>(undefined),
    writes = useRef(Promise.resolve());
  useEffect(() => {
    let live = true;
    (async () => {
      const restored = await checkpoint(uid).catch(() => {
        warn(true);
        return undefined;
      });
      const start = restored || (await fresh(uid));
      if (!live) return;
      current.current = start;
      set(start);
      if (restored) tell('استعدنا مسوّدتك من هذا المتصفح. جدّد الموافقة قبل المتابعة بالذكاء الاصطناعي.');
      request('status', null)
        .then((r) => {
          if (live) status(r.providers || []);
        })
        .catch(() => {});
    })();
    return () => {
      live = false;
      task.current?.abort();
    };
  }, [uid]);
  async function save(next: Job) {
    if (task.current?.signal.aborted) throw new DOMException('', 'AbortError');
    const files = current.current?.docs !== next.docs;
    current.current = next;
    set(next);
    writes.current = writes.current
      .then(async () => {
        await checkpoint(uid, next, files);
      })
      .catch(() => warn(true));
    await writes.current;
  }
  function edit(patch: Partial<Job>) {
    void save({ ...current.current!, ...patch });
  }
  async function request(action: string, body: any, attempt = 0): Promise<any> {
    const j = current.current!,
      sig = task.current?.signal;
    if (!['status', 'extract', 'ocr', 'save', 'test'].includes(action) && !j.consent)
      throw Error('فعّل الموافقة لإرسال محتوى الدرس.');
    const token = await auth.currentUser?.getIdToken();
    if (body instanceof FormData) {
      try {
        return await uploadPdf(body, j.id, token, sig, (pct) =>
          work(pct === 100 ? 'استخراج النص من الملف' : 'رفع الملف ' + pct + '٪'),
        );
      } finally {
        work('قراءة الصفحات');
      }
    }
    const res = await fetch('/api/pdf/v2/' + action, {
      method: body ? 'POST' : 'GET',
      signal: sig,
      headers: {
        'X-Studio-Job': j.id,
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: !body ? undefined : JSON.stringify({
        ...body,
        consent: j.consent || action === 'test' ? 'groq-lesson' : false,
        allowNvidia: j.consent && j.allowNvidia === true,
      }),
    });
    if (action !== 'test' && res.headers.get('X-Lesson-Engine') === 'NVIDIA') showFallback(true);
    const result = await res.json().catch(() => null);
    if (!res.ok || !result) {
      const delay = retryDelay(action, res.status, result, attempt);
      if (delay && sig) {
        await countdown(delay, sig, (seconds) =>
          work('ضغط مؤقت. سنعيد نفس الطلب تلقائيًا بعد ' + seconds + ' ثانية'),
        );
        sig.throwIfAborted();
        work('استئناف الخطوة الحالية');
        return request(action, body, attempt + 1);
      }
      const until = Number(result?.until);
      const resume =
        Number.isFinite(until) && until > Date.now()
          ? ' • المحاولة التالية بعد ' + new Date(until).toLocaleString('ar-JO')
          : '';
      throw Error(
        (result?.error || 'تعذّر الاتصال بالخادم. المحاولة التالية تبدأ من آخر خطوة محفوظة.') + resume,
      );
    }
    return result;
  }
  async function run(label: string, fn: (signal: AbortSignal) => Promise<void>) {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    showFallback(false);
    work(label);
    tell('');
    try {
      const execute = () => fn(controller.signal);
      if (navigator.locks)
        await navigator.locks.request('studio-' + uid, { ifAvailable: true }, async (lock) => {
          if (!lock) throw Error('الاستوديو يعمل في نافذة أخرى. انتظر حتى تكتمل الخطوة.');
          await execute();
        });
      else await execute();
    } catch (e) {
      tell(
        controller.signal.aborted
          ? 'توقّف العمل. يمكنك المتابعة من آخر دفعة محفوظة.'
          : e instanceof Error && /[\u0600-\u06ff]/.test(e.message)
            ? e.message
            : 'تعذّر إكمال الخطوة. افحص الملف والاتصال ثم أعد المحاولة.',
      );
    } finally {
      task.current = undefined;
      work('');
    }
  }
  if (!job) return <p role="status">فتح المسوّدة…</p>;
  const j = job,
    step = j.stage,
    total = j.docs.reduce((n, d) => n + d.count, 0),
    good = readable(j),
    page = j.pages[index],
    slots = cells(j.config, j.plan.topics.length),
    approved = j.items.filter((q) => q.status === 'approved').length;
  const covered = new Set(j.plan.topics.flatMap((t) => t.refs));
  const canPlan =
    j.plan.topics.every((t) => norm(t.name)) &&
    new Set(j.plan.topics.map((t) => norm(t.name))).size === 3 &&
    norm(j.plan.title);
  function reset() {
    if (!confirm('حذف المسوّدة وملفاتها من هذا المتصفح؟ المسابقات المحفوظة ستبقى في المكتبة.')) return;
    run('مسح المسوّدة', async () => {
      await writes.current;
      await checkpoint(uid, null);
      pick(0);
      await save(await fresh(uid));
    });
  }
  function add(files: File[]) {
    run('فحص الملفات', async (signal) => {
      const docs = [...j.docs],
        errors: string[] = [];
      for (const file of files) {
        signal.throwIfAborted();
        if (
          docs.length >= 16 ||
          docs.reduce((n, d) => n + d.file.size, 0) + file.size > 40 * 1024 * 1024
        ) {
          errors.push('الحد ١٦ ملفًا و٤٠ ميجابايت بالمجموع.');
          break;
        }
        try {
          const d = await describe(file);
          if (docs.some((x) => x.id === d.id)) throw Error('الملف مكرّر.');
          if (docs.reduce((n, d) => n + d.count, 0) + d.count > 80)
            throw Error('الحد ٨٠ صفحة بالمجموع.');
          docs.push(d);
        } catch (e) {
          errors.push(
            file.name +
              ' — ' +
              (e instanceof Error && /[\u0600-\u06ff]/.test(e.message) ? e.message : 'تعذّر فتح الملف.'),
          );
        }
      }
      await save({ ...j, docs });
      tell(errors.join(' • '));
    });
  }
  function changePage(update: Partial<Source>) {
    edit({
      pages: j.pages.map((p) => (p.id === page.id ? { ...p, ...update } : p)),
      summaries: [],
      plan: {
        ...j.plan,
        title: '',
        topics: j.plan.topics.map((t) => ({ name: '', facts: [], objectives: [], refs: [] })),
      },
    });
  }
  function topic(i: number, name: string) {
    edit({ plan: { ...j.plan, topics: j.plan.topics.map((t, k) => (k === i ? { ...t, name } : t)) } });
  }
  async function illustrations(only?: string) {
    const source = current.current!;
    if (!source.consent || !source.visualConsent) return;
    const candidates = only ? source.items.filter((q) => q.id === only) : shortlist(source);
    let added = 0;
    for (const q of candidates) {
      work('اختيار رسم من الصفحة ' + q.pageNumber + ' وفحص وضوحه');
      const proposal = await propose(source, q, request);
      if (proposal) {
        const latest = current.current!;
        await save({ ...latest, proposals: { ...latest.proposals, [q.id]: proposal } });
        added++;
      }
    }
    if (candidates.length)
      tell(
        added
          ? 'اقتراحات مصوّرة جاهزة للمراجعة (' + added + '). احتفظنا بالأصل حتى تعتمد التعديل.'
          : 'لم نجد رسمًا مناسبًا اجتاز الفحص. بقيت الأسئلة النصية كما هي.',
      );
  }
  function start(only?: string) {
    run('صناعة الأسئلة وتدقيقها', async () => {
      const next = {
        ...j,
        stage: 3,
        attempts: only ? { ...j.attempts, [only]: 0 } : {},
        items: j.items.filter((q) => q.id !== only),
        pending: j.pending.filter((id) => id !== only),
      };
      const old = j.items.find((q) => q.id === only);
      if (!j.consent) throw Error('فعّل الموافقة أولًا.');
      if (!j.manual && j.pages.some((p) => p.review)) throw Error('راجع الصفحات غير المؤكدة أولًا.');
      if (!only) await save(next);
      try {
        // A one-slot replacement is provisional. Keep the last approved draft on disk until it passes.
        if (only && old) {
          let candidate = next as Job;
          await generate(
            next,
            request,
            async (state) => {
              candidate = state;
            },
            only,
          );
          if (
            candidate.items.some(
              (q) => q.id === only && q.prompt !== old.prompt && q.verificationStatus === 'verified',
            )
          ) {
            const proposals = { ...candidate.proposals };
            delete proposals[only];
            await save({ ...candidate, proposals });
          }
        } else await generate(next, request, save, only);
        if (!only && current.current?.items.length === slots.length) await illustrations();
      } finally {
        if (
          !task.current?.signal.aborted &&
          only &&
          old &&
          (!current.current!.items.find(
            (q) => q.id === only && q.prompt !== old.prompt && q.verificationStatus === 'verified',
          ) ||
            current.current!.pending.includes(only))
        ) {
          const fallback = { ...j, stage: 4 };
          current.current = fallback;
          set(fallback);
          await checkpoint(uid, fallback);
          tell('لم يكتمل تدقيق البديل. احتفظنا بالسؤال السابق.');
        }
      }
    });
  }
  function download() {
    const deck = assemble('pdf_' + j.id, j.plan, j.config, j.items, j.pages);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(sanitizeDeckForExport(deck))], { type: 'application/json' }),
    );
    link.download = 'yemken-' + j.id + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  function finish(play: boolean) {
    run('حفظ المسابقة', async () => {
      assemble(j.id, j.plan, j.config, j.items, j.pages);
      const { deck } = await request('save', {
        items: j.items,
        plan: j.plan,
        config: j.config,
        pages: compact(good),
      });
      onDeckSaved(deck);
      tell('حُفظت المسابقة في المكتبة.');
      if (play) onPlayDeck(deck);
    });
  }
  const consent = (
    <>
      <label className="studio-check">
        <input
          type="checkbox"
          checked={j.consent}
          onChange={(e) => edit({ consent: e.target.checked, visualConsent: false, allowNvidia: false })}
        />
        أوافق على إرسال نص الدرس إلى Groq لصناعة المسابقة، وصور الصفحات عند طلب القراءة البصرية.
        احذف بيانات الطلاب قبل الإرسال.
      </label>
      {j.consent && (
        <label className="studio-check">
          <input
            type="checkbox"
            checked={!!j.allowNvidia}
            onChange={(e) => edit({ allowNvidia: e.target.checked, until: 0 })}
          />
          إذا تعذّر إكمال خطوة عبر Groq، أسمح بإرسال محتواها إلى NVIDIA لإكمالها.
        </label>
      )}
      {step >= 2 && j.pages.some((p) => p.visual) && (
        <label className="studio-check">
          <input
            type="checkbox"
            disabled={!j.consent}
            checked={!!j.visualConsent && j.consent}
            onChange={(e) => edit({ visualConsent: e.target.checked })}
          />
          اقترح أسئلة مصوّرة من الدرس. أوافق على إرسال الصفحات المرشّحة وقصاصاتها إلى Groq{j.allowNvidia ? ' أو NVIDIA' : ''} للفحص. حتى
          ٣ اقتراحات تلقائية، وأختار بنفسي ما يُعتمد.
        </label>
      )}
    </>
  );
  return (
    <>
      <div className="studio-head">
        <div>
          <span>يمكن هاي &nbsp; / &nbsp; {step === 0 ? 'صناعة المسابقات' : 'قَلْبة'}</span>
          <h1>{step === 0 ? 'قَلْبة' : steps[step]}</h1>
        </div>
        <button disabled={!!busy} onClick={reset}>
          <Trash2 size={16} />
          مسح المسوّدة
        </button>
      </div>
      <ol className="studio-track">
        {steps.map((s, i) => (
          <li key={s} aria-current={step === i ? 'step' : undefined} data-done={i < step}>
            <b>{i < step ? <Check size={15} /> : i + 1}</b>
            <span>{s}</span>
          </li>
        ))}
      </ol>
      {usedFallback && <p role="status" className="studio-info">تعذّر إكمال طلب عبر Groq، فأكملته NVIDIA.</p>}
      {unsafe && <p role="alert">التخزين المحلي غير متاح. لا تغلق الصفحة قبل حفظ المسابقة.</p>}
      {msg && (
        <p className="studio-info" role="status">
          {msg}
        </p>
      )}
      {busy && (
        <div className="studio-row studio-info" role="status">
          {busy}{' '}
          {step === 0 && total > 0
            ? j.pages.length + ' / ' + total
            : step === 1 && j.summaries.length
              ? j.summaries.length + ' دفعات'
              : ''}
          <button onClick={() => task.current?.abort()}>
            <Pause size={15} />
            إيقاف مؤقت
          </button>
        </div>
      )}
      <fieldset className="studio-sheet" disabled={!!busy}>
        {step === 0 && (
          <>
            <div className="studio-intro">
              <div>
                <h2>اقلب درسك مسابقة</h2>
                <p>رتّب الملفات حسب تسلسل الدرس. سنراجع النص معك قبل صناعة الأسئلة.</p>
              </div>
              <img alt="" src="/assets/aistudio/Vibrant_3D_Quiz_Learning_Icon_ef31ae67.png.webp" />
            </div>
            <label
              className="studio-drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!busy) add([...e.dataTransfer.files]);
              }}
            >
              <Upload size={30} />
              <strong>اسحب الملفات هون أو اختر من جهازك</strong>
              <span>PDF · PNG · JPG · WEBP</span>
              <small>١٦ ملفًا كحد أقصى · ٢٥ ميجابايت للملف · ٤٠ للمجموع · ٨٠ صفحة</small>
              <input
                type="file"
                multiple
                accept="application/pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  add(Array.from(e.target.files || []));
                  e.target.value = '';
                }}
              />
            </label>
            {!!j.docs.length && (
              <>
                <h3>
                  {j.docs.length} ملفات · {total} صفحة
                </h3>
                <div className="studio-files">
                  {j.docs.map((d, i) => (
                    <article key={d.id}>
                      <img alt="" src={d.preview} />
                      <strong dir="auto">{d.file.name}</strong>
                      <small>{d.count} صفحة</small>
                      <div className="studio-row">
                        {[-1, 1].map((n) => (
                          <button
                            key={n}
                            aria-label={n === -1 ? 'تقديم الملف' : 'تأخير الملف'}
                            disabled={!j.docs[i + n]}
                            onClick={() => {
                              const docs = [...j.docs];
                              docs.splice(i, 1);
                              docs.splice(i + n, 0, d);
                              edit({ docs, pages: [], summaries: [] });
                            }}
                          >
                            {n === -1 ? <ArrowRight size={15} /> : <ArrowLeft size={15} />}
                          </button>
                        ))}
                        <button
                          aria-label="إزالة الملف"
                          onClick={() =>
                            edit({
                              docs: j.docs.filter((x) => x.id !== d.id),
                              pages: j.pages.filter((p) => p.doc !== d.id),
                              summaries: [],
                            })
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </>
            )}
            <p>تتم القراءة على جهازك وخادم اللعبة. تُحفظ المسوّدة والملفات في هذا المتصفح حتى تمسحها.</p>
            {consent}
            <div className="studio-row">
              <button
                className="primary"
                disabled={!total}
                onClick={() => run('قراءة الصفحات', (signal) => extract(j, request, save, signal))}
              >
                <FileText size={17} />
                {j.pages.length ? 'متابعة القراءة' : 'اقرأ الدرس'}
              </button>
              <button onClick={() => edit({ stage: 2, manual: true, pages: [], summaries: [] })}>
                <PenLine size={16} />
                مسابقة يدوية بدون ملف
              </button>
            </div>
          </>
        )}
        {step === 1 && page && (
          <>
            {j.pages.some((p) => p.review) && (
              <div className="studio-row">
                <b>صفحات تحتاج تأكيدًا قبل التحليل</b>
                {j.pages.map(
                  (p, i) =>
                    p.review && (
                      <button key={p.id} onClick={() => pick(i)}>
                        {i + 1}
                      </button>
                    ),
                )}
              </div>
            )}
            <h2>
              {good.length} من {total} صفحة بنص فريد
            </h2>
            <div className="studio-thumbs">
              {j.pages.map((p, i) => (
                <button key={p.id} aria-pressed={index === i} onClick={() => pick(i)}>
                  <img src={p.thumb} alt="" />
                  {i + 1}
                  {p.review || !p.text || duplicate(p, j.pages) ? ' !' : ''}
                </button>
              ))}
            </div>
            <h3>
              {page.file} · ص {page.num} · {page.method}
            </h3>
            <p>{duplicate(page, j.pages) ? 'صفحة مكرّرة. لن تُرسل مرة أخرى.' : page.warning}</p>
            {j.docs.some((d) => d.id === page.doc) && (
              <Visual key={page.id} page={page} file={j.docs.find((d) => d.id === page.doc)!.file} />
            )}
            {page.nativeText && (
              <details>
                <summary>مقارنة الأرقام والرموز بالنص الأصلي قبل التصحيح</summary>
                <p className="studio-copy">{page.nativeText}</p>
              </details>
            )}
            <details>
              <summary>شواهد من نص الصفحة</summary>
              {knowledge(page).entries.map((e) => (
                <div key={e.kind}>
                  <b>{e.kind}</b>
                  {e.quotes.map((x, i) => (
                    <p key={i}>{x}</p>
                  ))}
                </div>
              ))}
            </details>
            <textarea
              className="studio-text"
              aria-label="نص الصفحة"
              dir="auto"
              value={page.text}
              onChange={(e) => changePage({ text: e.target.value, method: 'تصحيح يدوي', warning: '' })}
            />
            {page.review && (
              <button
                onClick={() =>
                  changePage({
                    review: false,
                    warning: page.text ? 'تمت المراجعة' : 'تجاهلت الصفحة الفارغة',
                  })
                }
              >
                {norm(page.text) ? 'راجعت النص وأؤكد صحته' : 'استبعاد الصفحة غير المقروءة'}
              </button>
            )}
            {consent}
            <div className="studio-row">
              <button
                className="primary"
                disabled={!good.length || !j.consent || j.pages.some((p) => p.review)}
                onClick={() => run('تحليل الدرس', () => analyze(j, request, save))}
              >
                تحليل الدرس واقتراح الفئات
              </button>
              <button
                disabled={!j.consent || (!page.visual && !page.review && !!page.text)}
                onClick={() =>
                  run('قراءة بصرية', async () => {
                    const file = j.docs.find((d) => d.id === page.doc)!.file;
                    const data = await request('vision', { image: await image(file, page.num) });
                    changePage({
                      text: data.text,
                      method: 'قراءة بصرية',
                      review: true,
                      warning: 'راجع النقل قبل الاعتماد.',
                    });
                  })
                }
              >
                قراءة بصرية لهذه الصفحة
              </button>
              <button onClick={() => edit({ stage: 2, manual: true })}>إعداد يدوي</button>
              <button
                onClick={() => {
                  run('تجهيز الملفات', async () => {
                    const empty = await fresh(uid);
                    pick(0);
                    await save({ ...empty, docs: j.docs, config: j.config });
                  });
                }}
              >
                تغيير الملفات
              </button>
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <label>
              اسم المسابقة
              <input
                maxLength={160}
                value={j.plan.title}
                onChange={(e) => edit({ plan: { ...j.plan, title: e.target.value } })}
              />
            </label>
            {!j.manual && (
              <p>
                {j.plan.subject} • الصفحات المرتبطة بالفئات{' '}
                {good.filter((p) => covered.has(p.id)).length} / {good.length} • {chunks(good).length}{' '}
                دفعات
                {good.some((p) => !covered.has(p.id)) && (
                  <strong>
                    {' '}
                    · لم تشمل الخطة الصفحات{' '}
                    {j.pages
                      .flatMap((p, i) => (good.includes(p) && !covered.has(p.id) ? [i + 1] : []))
                      .join('، ')}
                  </strong>
                )}
              </p>
            )}
            <div className="studio-cats">
              {j.plan.topics.map((t, i) => (
                <section key={i}>
                  <label>
                    الفئة {i + 1}
                    <input maxLength={90} value={t.name} onChange={(e) => topic(i, e.target.value)} />
                  </label>
                  {!j.manual && (
                    <>
                      <small>
                        الصفحات{' '}
                        {j.pages.flatMap((p, k) => (t.refs.includes(p.id) ? [k + 1] : [])).join('، ')}
                      </small>
                      <p>{t.objectives.join(' · ')}</p>
                      <details>
                        <summary>المحاور والحقائق</summary>
                        {t.facts.map((f, k) => (
                          <p key={k}>{f}</p>
                        ))}
                      </details>
                      <button
                        onClick={() =>
                          run('اقتراح فئة', async () => {
                            const r = await request('rename', {
                              names: j.plan.topics.map((t) => t.name),
                              pages: focused(
                                j,
                                slots.find((c) => c.cat === i)!,
                              ),
                            });
                            topic(i, r.name);
                          })
                        }
                      >
                        <RefreshCw size={14} />
                        اقتراح اسم آخر
                      </button>
                    </>
                  )}
                </section>
              ))}
            </div>
            <div className="studio-cats">
              <label>
                الفرق
                <select
                  value={j.config.teams}
                  onChange={(e) => edit({ config: { ...j.config, teams: +e.target.value } })}
                >
                  {[2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                الأعمار
                <select
                  value={j.config.age}
                  onChange={(e) =>
                    edit({ config: { ...j.config, age: e.target.value as Job['config']['age'] } })
                  }
                >
                  <option value="mixed">مختلطة</option>
                  <option value="kids_8_12">٨–١٢ سنة</option>
                  <option value="teens_13_16">١٣–١٦ سنة</option>
                  <option value="adults">بالغون</option>
                </select>
              </label>
              <label>
                النمط
                <select
                  value={j.config.kind}
                  onChange={(e) =>
                    edit({ config: { ...j.config, kind: e.target.value as Job['config']['kind'] } })
                  }
                >
                  <option value="direct_qa">سؤال مباشر</option>
                  <option value="multiple_choice">اختيار من متعدد</option>
                </select>
              </label>
            </div>
            <div className="studio-row">
              {levels.map((l, i) => (
                <button
                  key={l}
                  aria-pressed={j.config.levels.includes(l)}
                  onClick={() => {
                    const selected = levels.filter((v) =>
                      v === l ? !j.config.levels.includes(l) : j.config.levels.includes(v),
                    );
                    if (selected.length) edit({ config: { ...j.config, levels: selected } });
                  }}
                >
                  {['سهل', 'متوسط', 'صعب'][i]} · {pointsForDifficulty(l)}
                </button>
              ))}
              <strong>{slots.length} سؤالًا</strong>
            </div>
            {!j.manual && consent}
            <div className="studio-row">
              <button
                className="primary"
                disabled={!canPlan || (!j.manual && !j.consent)}
                onClick={() => (j.manual ? edit({ stage: 4 }) : start())}
              >
                {j.manual ? 'تعبئة الخانات' : 'اصنع الأسئلة'}
                <ArrowLeft size={17} />
              </button>
              <button onClick={() => edit({ stage: j.pages.length ? 1 : 0, manual: false })}>
                رجوع
              </button>
            </div>
          </>
        )}
        {step >= 3 && (
          <>
            <div className="studio-row">
              <h2>{j.plan.title}</h2>
              <b>
                {approved} / {slots.length} معتمد
              </b>
            </div>
            <progress value={approved} max={slots.length} />
            <p>
              {!j.manual && (
                <>
                  مصادر الأسئلة {new Set(j.items.map((q) => q.sourceRef)).size} / {good.length} ·{' '}
                </>
              )}
              {j.items.length - approved} للمراجعة · {slots.length - j.items.length} خانات فارغة ·{' '}
              {j.rejected} محاولات مرفوضة
            </p>
            {step === 3 && (
              <div className="studio-cats">
                {j.plan.topics.map((t, i) => (
                  <section key={i}>
                    <h3>{t.name}</h3>
                    {j.items.filter((q) => q.categoryId === 'studio-' + i).length} /{' '}
                    {slots.filter((c) => c.cat === i).length}
                  </section>
                ))}
              </div>
            )}
            {!j.manual && consent}
            <div className="studio-row">
              {!j.manual && (j.items.length < slots.length || j.pending.length > 0) && (
                <button className="primary" disabled={!j.consent} onClick={() => start()}>
                  متابعة الخانات المتبقية
                </button>
              )}
              {step === 3 && (
                <button onClick={() => edit({ stage: 4 })}>المراجعة والإكمال اليدوي</button>
              )}
              {step === 4 && (
                <>
                  <button
                    disabled={approved !== slots.length}
                    className="primary"
                    onClick={() => finish(true)}
                  >
                    <Play size={16} />
                    حفظ وبدء اللعب
                  </button>
                  <button disabled={approved !== slots.length} onClick={() => finish(false)}>
                    حفظ المسابقة
                  </button>
                  <button disabled={approved !== slots.length} onClick={download}>
                    تنزيل نسخة للّعب لاحقًا
                  </button>
                </>
              )}
              <button
                onClick={() =>
                  run('حفظ المسوّدة', async () => {
                    await checkpoint(uid, j, true);
                    warn(false);
                    tell('حُفظت المسوّدة على هذا الجهاز.');
                  })
                }
              >
                حفظ المسوّدة
              </button>
              {!j.items.length && <button onClick={() => edit({ stage: 2 })}>تعديل الإعدادات</button>}
            </div>
            {step === 4 && (
              <Review
                job={j}
                edit={edit}
                illustrate={(id) => run('مراجعة الرسم', () => illustrations(id))}
                regenerate={(id) => start(id)}
              />
            )}
          </>
        )}
      </fieldset>
      {!!stats.length && (
        <details className="studio-admin">
          <summary>للمشرف · حالة الخدمات منذ تشغيل الخادم</summary>
          <p>
            {j.pages.length} صفحات · {Array.from(new Set(j.pages.map((p) => p.method))).join('، ')} ·{' '}
            {steps[step]}
          </p>
          {stats.map((s) => (
            <section key={s.name}>
              <b>
                {s.name} · {s.state}
              </b>
              <p dir="ltr">{s.model}</p>
              <p>
                نجاح {s.ok} · فشل {s.failed} · حدود {s.limited} · متوسط {Math.round(s.averageMs / 100) / 10} ث
              </p>
              <p>
                آخر نجاح {s.success ? new Date(s.success).toLocaleString('ar-JO') : '—'} {s.last}{' '}
                {s.until > Date.now() ? new Date(s.until).toLocaleString('ar-JO') : ''}
              </p>
              <button
                disabled={!!busy || !s.enabled}
                onClick={() =>
                  run('فحص الخدمة', async () =>
                    status((await request('test', { provider: s.name })).providers),
                  )
                }
              >
                اختبار الخدمة
              </button>
            </section>
          ))}
          <button
            onClick={() => run('تحديث', async () => status((await request('status', null)).providers))}
          >
            تحديث العدّادات
          </button>
        </details>
      )}
    </>
  );
}
