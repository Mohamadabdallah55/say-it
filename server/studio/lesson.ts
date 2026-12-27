import { writer, critic, polish, rank } from './editorial';
import type { QuizQuestion } from '../../src/game/types';
import {
  cells,
  clean,
  issue,
  makeQuestion,
  norm,
  supports,
  type Source,
  type Topic,
} from '../../src/studio/model';
import { detectSelfAnsweringLeak, detectTrivialQuestion } from '../questionQualityGuard';
import { StudioError, type Ask } from './gateway';
const list = (a: unknown): any[] => (Array.isArray(a) ? a : []);
const strings = (a: unknown) =>
  list(a)
    .map((x) => clean(x, 160))
    .filter(Boolean)
    .slice(0, 12);
const invalid = () => new StudioError('راجع الصفحات والفئات المطلوبة. النص غير كافٍ أو غير صالح.');
export function sources(input: unknown, limit = 12000): Source[] {
  const a = list(input);
  if (!a.length || a.length > 100 || new Set(a.map((p) => p?.id)).size !== a.length) throw invalid();
  return a.map((p) => {
    if (
      !clean(p?.text, limit) ||
      !norm(p.text) ||
      !clean(p.id, 100) ||
      !clean(p.file, 220) ||
      !Number.isInteger(p.num) ||
      p.num < 1 ||
      p.num > 80
    )
      throw invalid();
    return {
      id: p.id,
      doc: clean(p.doc, 80),
      num: p.num,
      file: p.file,
      method: clean(p.method),
      text: p.text,
      visual: p.visual === true,
    };
  });
}
// Keep document fingerprints and filenames off provider requests. Use small local aliases.
const context = (pages: Source[]) =>
  pages.map((p, i) => ({ id: 'p' + (i + 1), text: p.text, visual: p.visual }));
const ref = (key: unknown, ids: string[]) =>
  typeof key === 'string' && /^p[1-9]\d*$/.test(key)
    ? (ids[Number(key.slice(1)) - 1] ?? '')
    : typeof key === 'string'
      ? key
      : '';

export function parsePlan(value: any, ids: string[]) {
  const topics: Topic[] = list(value?.topics).map((t) => ({
    name: clean(t?.name, 90),
    objectives: strings(t?.objectives),
    facts: strings(t?.facts),
    refs: [
      ...new Set<string>(
        list(t?.refs)
          .map((id) => ref(id, ids))
          .filter((id) => ids.includes(id)),
      ),
    ],
  }));
  if (
    !clean(value?.title, 160) ||
    topics.length !== 3 ||
    new Set(topics.map((t) => norm(t.name))).size !== 3 ||
    topics.some(
      (t) =>
        !norm(t.name) ||
        !t.refs.length ||
        /^(الفئة|المحور|القسم|أسئلة عامة|معلومات عامة)(\s*(الأول|الثاني|الثالث|[0-9]+))?$/.test(t.name),
    )
  )
    throw invalid();
  return { title: clean(value.title), subject: clean(value.subject), topics };
}
function valid(f: () => unknown) {
  try {
    return !!f();
  } catch {
    return false;
  }
}
export async function lesson(action: string, b: any, ask: Ask) {
  if (action === 'combine') {
    const chunks = list(b.chunks);
    if (!chunks.length || chunks.length > 80) throw invalid();
    const ids = [...new Set<string>(chunks.flatMap((c) => list(c?.ids).filter((x) => clean(x, 100))))];
    const args = chunks.map((c) => ({
      ids: c.ids.map((id: string) => 'p' + (ids.indexOf(id) + 1)),
      summary: strings(c.summary),
      facts: strings(c.facts),
    }));
    return plan(args, ids, ask);
  }
  const pages = sources(b.pages);
  if (pages.reduce((n, p) => n + norm(p.text).length, 0) < 35) throw invalid();
  const ids = pages.map((p) => p.id);
  if (action === 'summary') {
    const result = await ask(
      'لخّص كل صفحة ومفاهيمها وأهدافها مع معرّفها. احتفظ بالتعريفات والعلاقات والأمثلة والأسماء والأرقام والتواريخ والجداول. JSON {"summary":["..."],"facts":["..."]}',
      context(pages),
      1200,
      (x) => strings(x.summary).length > 0,
    );
    return { summary: strings(result.summary), facts: strings(result.facts), ids };
  }
  if (action === 'analyze') return plan(context(pages), ids, ask);
  if (action === 'rename') {
    const r = await ask(
      'اقترح اسم فئة تعليمية محددة من الصفحات مختلفًا عن الأسماء السابقة. JSON {"name":"..."}',
      { previous: strings(b.names), pages: context(pages) },
      150,
      (x) => !!clean(x.name, 90) && !strings(b.names).includes(x.name),
    );
    return { name: clean(r.name, 90) };
  }
  const cfg = b.config,
    slots = cells(cfg);
  const requested = slots.filter((c) => list(b.slots).includes(c.id));
  const topic: Topic = { name: clean(b.name, 90), refs: ids, objectives: [], facts: [] };
  if (
    !requested.length ||
    requested.length > 9 ||
    new Set(requested.map((c) => c.cat)).size !== 1 ||
    !topic.name
  )
    throw invalid();
  const prev = list(b.previous)
    .slice(0, 72)
    .map(
      (q) => ({ id: clean(q?.id), prompt: clean(q?.prompt), answer: clean(q?.answer) }) as QuizQuestion,
    );
  function read(items: unknown) {
    const candidates: QuizQuestion[] = [];
    for (const raw of list(items).slice(0, 25)) {
      const c = requested.find((c) => c.id === raw?.id),
        p = pages.find((p) => p.id === ref(raw?.sourceRef, ids));
      if (
        !c ||
        !p ||
        raw.difficulty !== c.level ||
        !clean(raw.explanation, 700) ||
        !supports(p, clean(raw.sourceSnippet, 900))
      )
        continue;
      const q = makeQuestion(
        c,
        topic,
        { ...raw, prompt: polish(raw.prompt), imageBase64: undefined, questionType: cfg.kind },
        p,
      );
      if (
        issue(q, prev, pages) ||
        detectSelfAnsweringLeak(q.prompt, q.answer, q.questionType) ||
        detectTrivialQuestion(q.prompt, q.answer, q.questionType)
      )
        continue;
      const answer = norm(q.answer).split(' '),
        quote = new Set(norm(q.sourceSnippet!).split(' '));
      if (
        answer.length <= 3
          ? !answer.every((w) => quote.has(w))
          : answer.filter((w) => quote.has(w)).length < Math.ceil(answer.length * 0.45)
      )
        continue;
      candidates.push(q);
    }
    const accepted: QuizQuestion[] = [];
    // First reserve slots with fewer options to avoid starving a team.
    const choices = requested.map((c) => candidates.filter((q) => q.id === c.id));
    for (const group of choices.sort((a, b) => a.length - b.length)) {
      const used = [...prev, ...accepted];
      const best = group
        .sort((a, b) => rank(b, used) - rank(a, used))
        .find((q) => !issue(q, used, pages));
      if (best) accepted.push(best);
    }
    return accepted;
  }
  if (action === 'generate') {
    const result = await ask(
      writer,
      {
        category: topic.name,
        age: cfg.age,
        kind: cfg.kind,
        objectives: strings(b.objectives).slice(0, 4),
        feedback: requested.map((c) => clean(b.feedback?.[c.id], 160)).filter(Boolean),
        slots: requested.map((c) => ({ id: c.id, difficulty: c.level })),
        avoid: prev.map((q) => [q.prompt.slice(0, 80), q.answer.slice(0, 40)]),
        pages: context(pages),
      },
      Math.min(5800, requested.length * 530 + 420),
      (x) => Array.isArray(x.items) && read(x.items).length > 0,
    );
    const items = read(result.items);
    return { items, rejected: requested.length - items.length };
  }
  if (action === 'verify') {
    const qs = read(b.items);
    if (!qs.length) throw invalid();
    const result = await ask(
      critic,
      {
        age: cfg.age,
        category: topic.name,
        previous: prev.map((q) => q.prompt.slice(0, 90)),
        questions: qs.map((q) => ({
          id: q.id,
          difficulty: q.difficulty,
          prompt: q.prompt,
          answer: q.answer,
          options: q.options,
          variants: q.acceptableAnswers,
          explanation: q.explanation,
          evidence: q.sourceSnippet,
          context: pages.find((p) => p.id === q.sourceRef)?.text.slice(0, 320),
        })),
      },
      1900,
      (x) =>
        Array.isArray(x.checks) &&
        x.checks.some((r: any) => qs.some((q) => q.id === r?.id) && typeof r.pass === 'boolean'),
    );
    return {
      checks: qs.map((q) => {
        const matches = result.checks.filter((r: any) => r?.id === q.id);
        const r = matches.length === 1 ? matches[0] : null;
        return {
          id: q.id,
          pass: typeof r?.pass === 'boolean' ? r.pass : null,
          reason: clean(r?.reason, 160),
        };
      }),
    };
  }
  throw invalid();
}
async function plan(input: unknown, ids: string[], ask: Ask) {
  const result = await ask(
    'حلل الدرس وحدد ثلاث فئات تعليمية متمايزة ومتوازنة من المحتوى فقط. غطِّ جميع معرّفات الصفحات في refs ويمكن تداخلها. أدرج الأهداف والمحاور الفرعية والحقائق المهمة بما فيها التعريفات والأمثلة والأسماء والتواريخ والعلاقات والصور والجداول. JSON {"title":"","subject":"","topics":[{"name":"","refs":["id"],"objectives":[""],"facts":[""]}]}',
    input,
    2600,
    (x) => valid(() => parsePlan(x, ids)),
  );
  return parsePlan(result, ids);
}
