import { Visual } from './Visual';
import { useState } from 'react';
import { Check, ImagePlus, RefreshCw } from 'lucide-react';
import type { QuizQuestion, QuizDeck } from '../game/types';
import { pointsForDifficulty, validateQuizQuestion } from '../game/pdfValidation';
import { cells, makeQuestion, issue, type Cell } from './model';
import type { Job } from './jobs';
import { identify, image } from './documents';
export function Review({
  job: j,
  edit,
  regenerate,
  illustrate,
}: {
  job: Job;
  edit: (v: Partial<Job>) => void;
  illustrate: (id: string) => void;
  regenerate: (id: string) => void;
}) {
  const slots = cells(j.config, j.plan.topics.length);
  const [id, select] = useState(
    slots.find((c) => !j.items.some((q) => q.id === c.id && q.status === 'approved'))?.id || slots[0].id,
  );
  const cell = slots.find((c) => c.id === id) || slots[0];
  const q = j.items.find((q) => q.id === cell.id);
  return (
    <div className="studio-review">
      <div className="studio-grid">
        {j.plan.topics.map((t, i) => (
          <section key={i}>
            <h3>{t.name}</h3>
            {Array.from({ length: j.config.teams }, (_, team) => (
              <div key={team} className="studio-team">
                <b>فريق {team + 1}</b>
                {slots
                  .filter((c) => c.cat === i && c.team === team)
                  .map((c) => {
                    const item = j.items.find((q) => q.id === c.id);
                    return (
                      <button
                        key={c.id}
                        aria-pressed={cell.id === c.id}
                        className={item?.status === 'approved' ? 'ok' : item ? 'pending' : ''}
                        onClick={() => select(c.id)}
                      >
                        {pointsForDifficulty(c.level)}{' '}
                        <small>
                          {j.proposals?.[c.id] && j.proposals[c.id].original === item?.prompt
                            ? 'صورة مقترحة'
                            : item?.status === 'approved'
                              ? 'معتمد'
                              : item
                                ? 'للمراجعة'
                                : 'فارغ'}
                        </small>
                      </button>
                    );
                  })}
              </div>
            ))}
          </section>
        ))}
      </div>
      <Editor
        key={cell.id + String(q?.prompt)}
        cell={cell}
        job={j}
        q={q}
        illustrate={() => illustrate(cell.id)}
        regenerate={() => regenerate(cell.id)}
        save={(item) => {
          const proposals = { ...j.proposals };
          delete proposals[item.id];
          edit({
            proposals,
            items: [...j.items.filter((q) => q.id !== item.id), item],
            pending: j.pending.filter((k) => k !== item.id),
          });
          const next = slots.find(
            (c) => c.id !== cell.id && !j.items.some((x) => x.id === c.id && x.status === 'approved'),
          );
          if (next) select(next.id);
        }}
      />
    </div>
  );
}
function Editor({
  cell,
  job: j,
  q,
  save,
  regenerate,
  illustrate,
}: {
  cell: Cell;
  job: Job;
  q?: QuizQuestion;
  save: (q: QuizQuestion) => void;
  illustrate: () => void;
  regenerate: () => void;
}) {
  const [draft, set] = useState<Partial<QuizQuestion>>(
    q || { questionType: j.config.kind, sourceRef: j.pages[0]?.id },
  );
  const [error, warn] = useState('');
  const page = j.pages.find((p) => p.id === draft.sourceRef);
  const topic = j.plan.topics[cell.cat];
  const proposal = j.proposals?.[cell.id];
  function update(p: Partial<QuizQuestion>) {
    warn('');
    set({ ...draft, ...p, verificationStatus: 'unverified' });
  }
  function accept() {
    const item = makeQuestion(cell, topic, draft, page);
    const problem = issue(item, j.items, j.pages);
    if (problem) return warn(problem);
    item.status = 'approved';
    item.verificationStatus = draft.verificationStatus || 'unverified';
    save(item);
  }
  async function attach(file: File) {
    try {
      await identify(file);
      update({ imageBase64: await image(file, 1, 950) });
    } catch {
      warn('اختر صورة صالحة.');
    }
  }
  return (
    <section className="studio-editor">
      <div className="studio-row">
        <h3>
          {topic.name} · فريق {cell.team + 1} · {pointsForDifficulty(cell.level)}
        </h3>
        <small>
          {draft.verificationStatus === 'verified'
            ? 'اجتاز التدقيق الآلي'
            : q
              ? 'مراجعة بشرية'
              : 'إضافة سؤال'}
        </small>
      </div>
      {q &&
        page?.visual &&
        (proposal && proposal.original === q.prompt && proposal.pageId === q.sourceRef ? (
          <aside className="studio-art">
            <strong>اقتراح مصوّر من الصفحة {page.num}</strong>
            <img src={proposal.imageBase64} alt="معاينة الجزء المقترح من الدرس" />
            <p>{proposal.prompt}</p>
            <small>
              تأكّد من وضوح التفاصيل وأن الرسم لا يكشف الجواب. التعديل ما بينحفظ إلا عند الاعتماد.
            </small>
            <div className="studio-row">
              <button
                onClick={() =>
                  set({
                    ...q,
                    prompt: proposal.prompt,
                    imageBase64: proposal.imageBase64,
                    verificationStatus: 'unverified',
                  })
                }
              >
                استخدام الاقتراح
              </button>
              <button onClick={() => set(q)}>استعادة الأصل</button>
            </div>
          </aside>
        ) : (
          j.visualConsent &&
          j.consent && <button onClick={illustrate}>اقترح صورة من صفحة السؤال الأصلي</button>
        ))}
      {j.notes[cell.id] && <p>{j.notes[cell.id]}</p>}
      <label>
        السؤال
        <textarea value={draft.prompt || ''} onChange={(e) => update({ prompt: e.target.value })} />
      </label>
      <label>
        الإجابة
        <input value={draft.answer || ''} onChange={(e) => update({ answer: e.target.value })} />
      </label>
      {draft.questionType === 'multiple_choice' && (
        <label>
          الخيارات، كل خيار بسطر
          <textarea
            value={draft.options?.join('\n') || ''}
            onChange={(e) => update({ options: e.target.value.split('\n') })}
          />
        </label>
      )}
      <label>
        الإجابات البديلة، افصل بفاصلة عربية
        <input
          value={draft.acceptableAnswers?.join('،') || ''}
          onChange={(e) => update({ acceptableAnswers: e.target.value.split('،') })}
        />
      </label>
      <label>
        التفسير
        <textarea
          value={draft.explanation || ''}
          onChange={(e) => update({ explanation: e.target.value })}
        />
      </label>
      {!!j.pages.length && (
        <>
          <label>
            المصدر
            <select
              value={page?.id || ''}
              onChange={(e) =>
                update({ sourceRef: e.target.value, sourceSnippet: '', imageBase64: undefined })
              }
            >
              {j.pages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.file} • ص {p.num}
                </option>
              ))}
            </select>
          </label>
          {page && j.docs.find((d) => d.id === page.doc) && (
            <Visual
              key={page.id}
              page={page}
              file={j.docs.find((d) => d.id === page.doc)!.file}
              attach={(imageBase64) => update({ imageBase64 })}
            />
          )}
          <details>
            <summary>عرض الصفحة لاختيار الدليل</summary>
            <p className="studio-copy">{page?.text}</p>
          </details>
          <label>
            الدليل من الصفحة
            <textarea
              value={draft.sourceSnippet || ''}
              onChange={(e) => update({ sourceSnippet: e.target.value })}
            />
          </label>
        </>
      )}
      {draft.imageBase64 && (
        <>
          <img src={draft.imageBase64} alt="صورة السؤال" />
          <button onClick={() => update({ imageBase64: undefined })}>إزالة الصورة</button>
        </>
      )}
      <div className="studio-row">
        <label className="studio-upload">
          <ImagePlus size={17} />
          إرفاق صورة
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => e.target.files?.[0] && attach(e.target.files[0])}
          />
        </label>
        {page && (
          <button
            onClick={async () => {
              const d = j.docs.find((d) => d.id === page.doc);
              if (d)
                try {
                  update({ imageBase64: await image(d.file, page.num, 950) });
                } catch {
                  warn('تعذّر إرفاق الصفحة.');
                }
            }}
          >
            إرفاق الصفحة
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="studio-row">
        <button className="primary" onClick={accept}>
          <Check size={16} />
          اعتماد السؤال
        </button>
        {!j.manual && (
          <button onClick={regenerate}>
            <RefreshCw size={15} />
            توليد بديل
          </button>
        )}
      </div>
    </section>
  );
}
export function Saved({
  deck,
  onSave,
  play,
}: {
  deck: QuizDeck;
  onSave: (d: QuizDeck) => void;
  play: (d: QuizDeck) => void;
}) {
  const [d, set] = useState(deck),
    [index, pick] = useState(0),
    [err, message] = useState('');
  const q = d.questions[index];
  const [draft, edit] = useState(q);
  async function save() {
    const v = validateQuizQuestion(draft);
    if (!v.valid) return message(v.reason || 'راجع السؤال.');
    try {
      const res = await fetch(
        '/api/decks/' + encodeURIComponent(d.id) + '/questions/' + encodeURIComponent(q.id),
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: draft.prompt,
            answer: draft.answer,
            status: 'approved',
            verificationStatus: 'unverified',
          }),
        },
      );
      const result = await res.json();
      if (!res.ok) throw Error();
      set(result.deck);
      onSave(result.deck);
      message('تم حفظ السؤال.');
    } catch {
      message('تعذر الحفظ. تأكد من توفر المسابقة في مكتبتك.');
    }
  }
  return (
    <section className="studio-sheet">
      <h2>{d.title}</h2>
      {q && (
        <>
          <select
            aria-label="السؤال"
            value={index}
            onChange={(e) => {
              const i = +e.target.value;
              pick(i);
              edit(d.questions[i]);
              message('');
            }}
          >
            {d.questions.map((item, i) => (
              <option key={item.id} value={i}>
                {i + 1} · {item.categoryName} · {item.points}
              </option>
            ))}
          </select>
          <label>
            السؤال
            <textarea
              value={draft.prompt}
              onChange={(e) => edit({ ...draft, prompt: e.target.value })}
            />
          </label>
          <label>
            الجواب
            <textarea
              value={draft.answer}
              onChange={(e) => edit({ ...draft, answer: e.target.value })}
            />
          </label>
          <p>
            {q.sourceFileName} {q.pageNumber} • {q.sourceSnippet}
          </p>
          <button onClick={save}>اعتماد التعديل</button>
          <button className="primary" onClick={() => play(d)}>
            ابدأ اللعب
          </button>
          <p role="status">{err}</p>
        </>
      )}
    </section>
  );
}
