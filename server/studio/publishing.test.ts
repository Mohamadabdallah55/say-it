import { test } from 'node:test';
import assert from 'node:assert/strict';
import { artwork, cropBox } from './artwork';
import { polish } from './editorial';
import { lesson } from './lesson';
import { issue, makeQuestion, cells, defaultConfig, type Source } from '../../src/studio/model';
import { propose, shortlist } from '../../src/studio/illustrations';
import { fresh } from '../../src/studio/jobs';

const page: Source = {
  id: 'science:3',
  doc: 'science',
  num: 3,
  file: 'علوم.pdf',
  method: 'text',
  visual: true,
  text: 'بلغ ارتفاع النبتة في اليوم الثالث سبعة سنتيمترات. بلغ ارتفاعها في اليوم الرابع عشرة سنتيمترات.',
};
const topic = { name: 'نمو النبات', refs: [page.id], objectives: [], facts: [] };
const c = cells(defaultConfig)[0];
const q = makeQuestion(
  c,
  topic,
  {
    prompt: 'كم سنتيمترًا بلغ ارتفاع النبتة في اليوم الثالث؟',
    answer: 'سبعة',
    explanation: 'يشير قياس اليوم الثالث إلى هذا الارتفاع في السجل.',
    sourceSnippet: page.text,
  },
  page,
);
q.verificationStatus = 'verified';
const prompt = 'ما ارتفاع النبتة بالسنتيمتر عند النقطة الثالثة في الرسم؟';
const box = [120, 150, 800, 850];
test('a particular source and a fresh, clear question beat generic or repetitive alternatives', async () => {
  assert.equal(polish('حسب النص ما الإجابة؟'), '');
  assert.equal(polish('أين كانت؟ ومتى؟'), '');
  assert.equal(polish('  ما   سبب التغير? '), 'ما سبب التغير؟');
  const items = [
    { ...q, prompt: 'كم سنتيمترًا بلغ ارتفاع النبتة في اليوم الثالث؟', sourceSnippet: 'نص غير موجود' },
    { ...q, prompt: 'كم كان ارتفاع النبتة في اليوم الثالث؟' },
    q,
  ];
  const out = (await lesson(
    'generate',
    {
      pages: [page],
      config: defaultConfig,
      slots: [c.id],
      name: topic.name,
      previous: [{ id: 'x', prompt: 'كم كان عدد الأوراق في الأسبوع السابق؟', answer: 'ستة' }],
    },
    async (_s, _b, _m, validate) => {
      assert(validate({ items }));
      return { items };
    },
  )) as any;
  assert.equal(out.items.length, 1);
  assert.equal(out.items[0].prompt, q.prompt);
  assert.equal(out.items[0].pageNumber, 3);
  assert(issue({ ...q, prompt }, [], [page]));
});
test('rejects a whole page, clipped regions, hints and mismatched sources', async () => {
  for (const b of [[0, 0, 1000, 1000], [-1, 0, 120, 300], [2, 4, 20, 6], [900, 10, 150, 600], null])
    assert.equal(cropBox(b), null);
  assert.deepEqual(cropBox(box), box);
  assert.deepEqual(
    await artwork('compose', page, { question: q }, 'page', async () => ({
      found: true,
      box,
      prompt: 'هل بلغ ارتفاع النبتة سبعة سنتيمترات؟',
    })),
    { found: false },
  );
  await assert.rejects(
    artwork('compose', page, { question: { ...q, sourceRef: 'another' } }, 'page', async () =>
      assert.fail(),
    ),
  );
});
test('crop only, independent blind reading, explicit consent and a reversible preview', async () => {
  const j = await fresh('tester');
  j.docs = [{ file: {} as File, id: page.doc, preview: '', count: 3 }];
  j.pages = [page];
  j.items = [q, { ...q, id: 'other' }];
  assert.equal(shortlist(j).length, 1);
  assert.equal(await propose(j, q, async () => assert.fail()), undefined);
  // Keep the duplicate only for the shortlist check. Real games reject repeated answers.
  j.items = [q];
  j.consent = true;
  j.visualConsent = true;
  const original = structuredClone(q);
  const inspect = { answer: q.answer, necessary: true, legible: true, leak: false };
  for (const decision of [
    inspect,
    { ...inspect, leak: true },
    { ...inspect, legible: false },
    { ...inspect, necessary: false },
    { ...inspect, answer: 'عشرة' },
  ]) {
    const found = await propose(
      j,
      q,
      async (action, b) =>
        artwork(
          action as 'compose' | 'inspect',
          page,
          b,
          b.image,
          async (_s, input, _m, validate, img) => {
            if (action === 'compose') {
              assert.equal(img, 'page');
              const r = { found: true, prompt, box };
              assert(validate(r));
              return r;
            }
            assert.equal(img, 'crop');
            assert(!JSON.stringify(input).includes(q.answer));
            assert(validate(decision));
            return decision;
          },
        ),
      async (_file, n) => {
        assert.equal(n, 3);
        return 'page';
      },
      async (data, coords) => {
        assert.equal(data, 'page');
        assert.deepEqual(coords, box);
        return 'crop';
      },
    );
    if (decision === inspect)
      assert.deepEqual(found, { original: q.prompt, prompt, imageBase64: 'crop', pageId: page.id });
    else assert.equal(found, undefined);
    assert.deepEqual(q, original);
  }
});
test('evidence keeps mathematical operators, signs, decimal precision and page coverage', async () => {
  const { supports, duplicate } = await import('../../src/studio/model');
  const { focused } = await import('../../src/studio/jobs');
  const a = { ...page, text: 'ناتج العملية ٨ + ٤ يساوي ١٢. يبلغ القياس ١٢٫٥ مترًا.' };
  const b = { ...a, text: a.text.replace('+', '-') };
  assert(!duplicate(b, [a, b]));
  assert(!supports(a, b.text));
  assert(!supports(a, 'يبلغ القياس ١٢'));
  assert(supports(a, 'ناتج العملية ٨ + ٤ يساوي ١٢'));
  const j = await fresh('coverage');
  j.pages = Array.from({ length: 14 }, (_, i) => ({
    ...page,
    num: i + 1,
    id: 'part:' + i,
    text: (page.text + i + ' ').repeat(28),
  }));
  const sample = focused(j, c);
  assert.equal(sample.length, 9);
  assert(sample.some((p) => p.num >= 13));
  assert(sample.every((p) => j.pages[p.num - 1].text.includes(p.text)));
  assert(sample.reduce((n, p) => n + p.text.length, 0) <= 7600);
});
