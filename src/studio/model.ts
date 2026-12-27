import type { AgeGroup, Difficulty, QuizQuestion, QuizDeck, DeckCategory } from '../game/types';
import {
  normalizeArabicText,
  pointsForDifficulty,
  validateQuizQuestion,
  questionList,
} from '../game/pdfValidation';

export type Source = {
  id: string;
  doc: string;
  file: string;
  num: number;
  text: string;
  method: string;
  visual?: boolean;
  thumb?: string;
  warning?: string;
  review?: boolean;
  nativeText?: string;
};
export type Topic = { name: string; refs: string[]; facts: string[]; objectives: string[] };
export type Config = {
  teams: number;
  levels: Difficulty[];
  age: AgeGroup;
  kind: 'direct_qa' | 'multiple_choice';
};
export type Cell = { id: string; cat: number; team: number; level: Difficulty };
export type Plan = { title: string; subject: string; topics: Topic[] };
export const levels: Difficulty[] = ['easy', 'medium', 'hard'];
export const defaultConfig: Config = { teams: 2, levels, age: 'mixed', kind: 'direct_qa' };
export const clean = (s: unknown, max = 500) =>
  typeof s === 'string' && s.trim().length <= max ? s.trim() : '';
export function norm(s: string) {
  return normalizeArabicText(s.normalize('NFKC'))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
// Do not conflate different equations or decimal values when comparing evidence.
export function evidenceText(text: string) {
  return normalizeArabicText(text.normalize('NFC'))
    .replace(/[،؛؟!"«»“”]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}
export function duplicate(page: Source, all: Source[]) {
  return (
    !!norm(page.text) &&
    all.findIndex((p) => evidenceText(p.text) === evidenceText(page.text)) !== all.indexOf(page)
  );
}
export function cells(config: Config, count = 3): Cell[] {
  if (
    !Number.isInteger(config.teams) ||
    config.teams < 2 ||
    config.teams > 4 ||
    !Array.isArray(config.levels) ||
    !config.levels.length ||
    new Set(config.levels).size !== config.levels.length ||
    !config.levels.every((l) => levels.includes(l)) ||
    !['mixed', 'kids_8_12', 'teens_13_16', 'adults'].includes(config.age) ||
    !['direct_qa', 'multiple_choice'].includes(config.kind) ||
    count < 3 ||
    count > 6
  )
    throw Error('إعدادات المسابقة غير صالحة.');
  return Array.from({ length: count }, (_, cat) =>
    Array.from({ length: config.teams }, (_, team) =>
      config.levels.map((level) => ({ id: [cat, team, level].join('-'), cat, team, level })),
    ),
  ).flat(2);
}
export function category(topic: Topic, i: number): DeckCategory {
  return {
    id: 'studio-' + i,
    name: topic.name,
    description: topic.objectives.join(' • '),
    iconKey: 'pdf',
    accentColor: ['#7542b6', '#087769', '#ae4e12'][i % 3],
  };
}
export function supports(page: Source, evidence: string) {
  const quote = evidenceText(evidence);
  if (norm(quote).length < 10) return false;
  const text = evidenceText(page.text);
  let start = text.indexOf(quote);
  while (start >= 0) {
    const before = text.slice(0, start),
      after = text.slice(start + quote.length);
    if (
      !/[\p{L}\p{N}]$/u.test(before) &&
      !/^[\p{L}\p{N}]/u.test(after) &&
      !(/\p{N}$/u.test(quote) && /^[.٫]\p{N}/u.test(after)) &&
      !(/^\p{N}/u.test(quote) && /(?:[-−]|\p{N}[.٫])$/u.test(before))
    )
      return true;
    start = text.indexOf(quote, start + 1);
  }
  return false;
}
export function samePrompt(a: string, b: string) {
  const x = new Set(norm(a).split(' ')),
    y = new Set(norm(b).split(' '));
  return (
    norm(a) === norm(b) ||
    (Math.min(x.size, y.size) >= 5 &&
      [...x].filter((w) => y.has(w)).length / Math.max(x.size, y.size) >= 0.85)
  );
}
export function makeQuestion(
  c: Cell,
  topic: Topic,
  raw: Partial<QuizQuestion>,
  page?: Source,
): QuizQuestion {
  const opts = questionList(raw.options)?.filter((v) => clean(v, 240));
  const answer = clean(raw.answer);
  const q: QuizQuestion = {
    id: c.id,
    categoryId: category(topic, c.cat).id,
    categoryName: topic.name,
    teamIndex: c.team,
    difficulty: c.level,
    points: pointsForDifficulty(c.level),
    questionType: raw.questionType === 'multiple_choice' ? 'multiple_choice' : 'direct_qa',
    prompt: clean(raw.prompt),
    answer,
    acceptableAnswers: questionList(raw.acceptableAnswers, true)
      ?.filter((x) => clean(x, 120))
      .slice(0, 4),
    explanation: clean(raw.explanation, 700),
    sourceSnippet: clean(raw.sourceSnippet, 900),
    sourceRef: page?.id,
    sourceFileName: page?.file,
    pageNumber: page?.num,
    imageBase64: raw.imageBase64,
    imageDisplay: raw.imageBase64 ? 'before_reveal' : undefined,
    verificationStatus: 'unverified',
    status: 'needs_review',
    isSensitiveReligious: /الله|القرآن|رسول|النبي|سورة|حديث|ﷺ/.test(raw.sourceSnippet || ''),
  };
  if (q.questionType === 'multiple_choice') {
    q.options = opts;
    q.correctOptionIndex = opts?.findIndex((x) => norm(x) === norm(answer));
  }
  return q;
}
export function issue(q: QuizQuestion, others: QuizQuestion[], pages: Source[]) {
  if (!norm(q.answer) || !norm(q.prompt)) return 'اكتب السؤال والجواب.';
  if (
    q.questionType === 'multiple_choice' &&
    (!q.options ||
      q.options.length < 3 ||
      q.options.length > 5 ||
      !q.options.includes(q.answer) ||
      new Set(q.options.map(norm)).size !== q.options.length)
  )
    return 'أضف ٣ إلى ٥ خيارات مختلفة، بينها الجواب كما كتبته.';
  if (
    !q.imageBase64 &&
    /(?:في|من|حسب|تأمل|انظر إلى|اقرأ|باستخدام) (?:هذه |هذا )?ال(?:صورة|شكل|رسم|مخطط|جدول|خريطة)|(?:الصورة|الرسم|الشكل|الجدول|الخريطة) (?:المرفق|أدناه|أمامك|التالي)/u.test(
      q.prompt,
    )
  )
    return 'أرفق الشكل الذي يحتاجه السؤال أو أعد صياغته.';
  const v = validateQuizQuestion(q);
  if (!v.valid) return v.reason || 'راجع صياغة السؤال.';
  if (
    others.some(
      (x) => x.id !== q.id && (samePrompt(x.prompt, q.prompt) || norm(x.answer) === norm(q.answer)),
    )
  )
    return 'السؤال أو الإجابة مكرّرة.';
  if ((' ' + norm(q.prompt) + ' ').includes(' ' + norm(q.answer) + ' ')) return 'السؤال يكشف الإجابة.';
  if (pages.length) {
    const p = pages.find((p) => p.id === q.sourceRef);
    if (!p || !supports(p, q.sourceSnippet || ''))
      return 'اختر الصفحة وانسخ منها دليلًا متصلًا من ١٠ أحرف على الأقل.';
  }
  return '';
}
export function assemble(
  id: string,
  plan: Plan,
  cfg: Config,
  qs: QuizQuestion[],
  pages: Source[],
): QuizDeck {
  const expected = cells(cfg, plan.topics.length),
    categories = plan.topics.map(category);
  if (
    !clean(plan.title, 160) ||
    categories.some((c) => !norm(c.name)) ||
    new Set(categories.map((c) => norm(c.name))).size !== categories.length
  )
    throw Error('اكتب عنوانًا وأسماء فئات مميزة.');
  if (qs.length !== expected.length || new Set(qs.map((q) => q.id)).size !== qs.length)
    throw Error('أكمل كل خانات المسابقة أولًا.');
  const questions = expected.map((c) => {
    const q = qs.find((x) => x.id === c.id);
    if (
      !q ||
      q.teamIndex !== c.team ||
      q.categoryId !== categories[c.cat].id ||
      q.difficulty !== c.level ||
      q.points !== pointsForDifficulty(c.level) ||
      q.status !== 'approved'
    )
      throw Error('راجع كل خانة واعتمدها قبل اللعب.');
    const reason = issue(q, qs, pages);
    if (reason) throw Error(reason);
    return { ...q, id: id + '-' + c.id, categoryName: categories[c.cat].name };
  });
  const now = new Date().toISOString();
  return {
    schemaVersion: 2,
    id,
    title: plan.title,
    description: plan.subject,
    sourceType: 'pdf',
    boardMode: 'category_team_matrix',
    teamCount: cfg.teams,
    selectedDifficulties: cfg.levels,
    ageGroup: cfg.age,
    createdAt: now,
    updatedAt: now,
    categories,
    questions,
  };
}
