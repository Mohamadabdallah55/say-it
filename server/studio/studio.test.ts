import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fresh, generate, analyze, chunks, readable } from '../../src/studio/jobs';
import { cells, defaultConfig, assemble, issue, duplicate, type Source } from '../../src/studio/model';
import { selectActiveBoardForDeck } from '../../src/game/pdfValidation';
import { identify, usable } from '../../src/studio/documents';
import { File } from 'node:buffer';
const path = mkdtempSync(join(tmpdir(), 'studio-test-'));
process.env.YEMKEN_DATA_DIR = path;
test.after(() => rmSync(path, { recursive: true, force: true }));
const { lesson, parsePlan } = await import('./lesson');
const { failure, freeModel, gateway, diagnostics } = await import('./gateway');
const { owns } = await import('./routes');
const page = (n: number, subject = 'الأردن'): Source => ({
  id: 'doc:' + n,
  file: 'درس.pdf',
  num: n,
  doc: 'doc',
  method: 'text',
  text:
    'موقع ' +
    subject +
    ' في العالم. ' +
    Array.from(
      { length: 12 },
      (_, i) =>
        'كانت المدينة' + n + 'ت' + i + ' عاصمة الدولة' + n + 'ت' + i + ' في المرحلة التاريخية القديمة.',
    ).join('\n'),
});
const plan = {
  title: 'رحلة',
  subject: 'جغرافيا',
  topics: ['عواصم', 'مواقع', 'بلدان'].map((name, i) => ({
    name,
    refs: ['doc:' + (i + 1)],
    facts: [],
    objectives: [],
  })),
};
test('rejects unsupported references, duplicates, empty source and corrupt media', async () => {
  assert.throws(() => parsePlan(plan, ['doc:1']));
  assert.throws(() => cells({ ...defaultConfig, levels: ['wrong' as any] }));
  const a = page(1),
    b = { ...a, num: 2 };
  assert(duplicate(b, [a, b]));
  assert(!usable('   '));
  assert(!usable('�'.repeat(60)));
  assert(usable('الطاقة الشمسية • solar energy • 4 × 5 = 20 • البيانات الكمية'));
  const broken = new File(['broken'], 'x.pdf', { type: 'application/pdf' });
  await assert.rejects(() => identify(broken as any));
  const j = await fresh('first');
  await assert.rejects(() =>
    analyze(
      j,
      async () => assert.fail(),
      async () => {},
    ),
  );
  assert(owns('first', j.id));
  assert(!owns('second', j.id));
  assert(!owns('first', randomUUID()));
  const groups = chunks([{ ...a, text: 'السماء صافية اليوم.\n'.repeat(1600) }]);
  assert(groups.length > 2);
  assert.equal(
    groups
      .flat()
      .map((p) => p.text)
      .join(''),
    'السماء صافية اليوم.\n'.repeat(1600),
  );
});
test('per-file context and cache isolation', async () => {
  const results = [];
  for (const title of ['العقبة', 'المشتري']) {
    let j = { ...(await fresh('owner')), pages: [page(1, title)] };
    await analyze(
      j,
      async (_, b) => ({ ...plan, title: b.pages[0].text.split(' ')[1] }),
      async (next) => {
        j = next;
      },
    );
    results.push(j);
  }
  assert.notEqual(results[0].id, results[1].id);
  assert.notEqual(results[0].plan.title, results[1].plan.title);
  assert.equal(readable(results[0]).length, 1);
});
test('gateway refuses chargeable routes and handles status classes', () => {
  const m = {
    id: 'test/demo:free',
    pricing: { prompt: '0', completion: '0' },
    context_length: 24000,
    architecture: { input_modalities: ['text'] },
  };
  assert(freeModel(m));
  assert(!freeModel(m, true));
  assert(!freeModel({ ...m, id: 'test/demo' }));
  for (const val of ['0.1', '-1', null, ''])
    assert(!freeModel({ ...m, pricing: { ...m.pricing, image: val } }));
  for (const code of [401, 402, 403, 408, 429, 500, 502, 503, 504])
    assert(failure(code, '140').until > Date.now() + 139000);
  assert.match(failure(429, null, true).message, /اليوم/);
});
test('cloud auth failure, free-only fallback, bad JSON and cooldown', async (t) => {
  process.env.CLOUDFLARE_ACCOUNT_ID = 'a'.repeat(32);
  process.env.CLOUDFLARE_API_TOKEN = 'test';
  process.env.PDF_CF_FREE_CONFIRMED = 'true';
  process.env.OPENROUTER_API_KEY = 'test';
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, init: any) => {
    if (url.endsWith('/models'))
      return Response.json({
        data: [
          {
            id: 'vendor/demo:free',
            pricing: { prompt: '0', completion: '0' },
            context_length: 32000,
            architecture: { input_modalities: ['text'] },
          },
        ],
      });
    calls++;
    if (url.includes('cloudflare')) return Response.json({}, { status: 403 });
    const b = JSON.parse(init.body);
    assert.equal(b.provider.allow_fallbacks, false);
    assert.match(b.model, /:free$/);
    return Response.json({
      choices: [{ message: { content: calls === 2 ? '{"ok":true}' : 'unfinished' } }],
      usage: { total_tokens: 13 },
    });
  });
  const ask = gateway(new AbortController().signal);
  assert((await ask('test', {}, 30, (x) => x.ok)).ok);
  assert.equal(calls, 2);
  assert.equal(diagnostics()[1].tokens, 13);
  await assert.rejects(() => ask('test', {}, 30, (x) => x.ok));
  await assert.rejects(() => ask('test', {}, 30, (x) => x.ok));
  assert.equal(calls, 3);
  assert(!JSON.stringify(diagnostics()).includes('Bearer'));
});
for (const teams of [2, 3, 4])
  test(
    'batch repair, interruptions, evidence, complete playable matrix for ' + teams + ' teams',
    async () => {
      let j = {
        ...(await fresh('tester')),
        pages: [page(1), page(2), page(3)],
        plan,
        config: { ...defaultConfig, teams },
      };
      let fail = true,
        partial = true,
        calls = 0;
      async function request(action: string, b: any) {
        calls++;
        return lesson(action, b, async (_instruction, input: any, _tokens, check) => {
          const n = b.pages[0].num;
          if (action === 'verify') {
            if (fail) {
              fail = false;
              throw failure(429, '120');
            }
            return { checks: b.items.map((q: any) => ({ id: q.id, pass: true })) };
          }
          const items = input.slots.map((s: any) => {
            const i = cells(j.config)
              .filter((c) => c.cat === n - 1)
              .findIndex((c) => c.id === s.id);
            const noun = 'الدولة' + n + 'ت' + i;
            return {
              ...s,
              prompt: 'ما عاصمة ' + noun + ' قديما' + i + ' بتاريخ' + n + '؟',
              answer: 'المدينة' + n + 'ت' + i,
              explanation: 'يشير الدليل إلى العاصمة.',
              sourceRef: 'doc:' + n,
              sourceSnippet: j.pages[n - 1].text.split('\n')[i].replace(/^موقع الأردن في العالم. /, ''),
              acceptableAnswers: { invalid: true },
            };
          });
          if (partial) {
            items[0].answer = 'لا وجود له';
            partial = false;
          }
          assert(check({ items }));
          return { items };
        });
      }
      const save = async (next: any) => {
        j = structuredClone(next);
      };
      await assert.rejects(() => generate(j, request, save));
      assert.equal(j.pending.length, Math.min(9, teams * 3) - 1);
      const original = j.items[0].prompt;
      await generate(JSON.parse(JSON.stringify(j)), request, save);
      assert.equal(j.items.length, teams * 9);
      assert.equal(j.rejected, 1);
      assert.equal(j.items[0].prompt, original);
      assert(issue({ ...j.items[0], sourceSnippet: 'نص غير موجود في المصدر' }, [], j.pages));
      assert(issue({ ...j.items[0], id: 'repeat' }, j.items, j.pages));
      assert.throws(() => assemble(j.id, plan, j.config, j.items.slice(1), j.pages));
      const deck = assemble(j.id, plan, j.config, j.items, j.pages);
      const board = selectActiveBoardForDeck(deck, 3, undefined, teams);
      assert.equal(board.tiles.length, teams * 9);
      assert(board.tiles.every((t) => t.questionId));
      assert(calls <= (teams === 4 ? 15 : 9));
    },
  );

test('matrix survives offline export and import, including single-level boards', async () => {
  const { validateAndImportDeckJson, sanitizeDeckForExport } =
    await import('../../src/game/pdfValidation');
  const { makeQuestion } = await import('../../src/studio/model');
  const cfg = { ...defaultConfig, levels: ['hard' as const] };
  const qs = cells(cfg).map((c, i) => ({
    ...makeQuestion(c, plan.topics[c.cat], {
      prompt: 'ما عاصمة الدولة رقم' + i + ' في التمرين' + i + '؟',
      answer: 'مدينة' + i,
    }),
    status: 'approved' as const,
  }));
  const deck = assemble('manual', plan, cfg, qs, []);
  const copy = validateAndImportDeckJson(sanitizeDeckForExport(deck), []).deck!;
  assert.deepEqual(copy.selectedDifficulties, ['hard']);
  assert.equal(selectActiveBoardForDeck(copy, 3, undefined, 2).tiles.length, 6);
  assert(copy.questions.every((q) => q.points === 600));
});
test('evidence map handles Arabic, tables, formulas and distinct documents', async () => {
  const { knowledge } = await import('../../src/studio/knowledge');
  const text = 'قال ابن خلدون\nالجاذبية هي قوة جذب\nمقدار | رقم\n3 × 4 = 12\nسنة ١٩٢١';
  const data = knowledge({ ...page(1), text });
  assert.equal(data.num, 1);
  assert(data.entries.length >= 4);
  assert(data.entries.every((e) => e.quotes.every((x) => text.includes(x))));
  assert.throws(() =>
    parsePlan(
      { ...plan, topics: [...plan.topics.slice(0, 2), plan.topics[0]] },
      plan.topics.flatMap((t) => t.refs),
    ),
  );
});
test('17/18 resume requests only the missing slot, with no old document references', async () => {
  const j = { ...(await fresh('tester')), plan, pages: [page(1), page(2), page(3)] };
  const all = cells(j.config);
  const { makeQuestion } = await import('../../src/studio/model');
  const items = all.map((c, i) =>
    makeQuestion(
      c,
      plan.topics[c.cat],
      { prompt: 'ما اسم العاصمة للدولة' + i + ' عبر الزمن' + i + '؟', answer: 'مدينة' + i },
      j.pages[c.cat],
    ),
  );
  j.items = items.slice(0, 17);
  const writes: any[] = [];
  await generate(
    j,
    async (action, b) => {
      assert.deepEqual(b.slots, [all[17].id]);
      assert.equal(b.pages[0].id, j.pages[2].id);
      return action === 'generate'
        ? { items: [items[17]], rejected: 0 }
        : { checks: [{ id: items[17].id, pass: true }] };
    },
    async (saved) => {
      writes.push(saved);
    },
  );
  assert.equal(writes.at(-1).items.length, 18);
  assert.deepEqual(writes.at(-1).items.slice(0, 17), j.items);
});
test('review pending instead of implicit approval if verifier omits a decision', async () => {
  const j = { ...(await fresh('tester')), plan, pages: [page(1)] };
  const c = cells(j.config)[0],
    { makeQuestion } = await import('../../src/studio/model');
  const q = makeQuestion(
    c,
    plan.topics[0],
    { prompt: 'ما المدينة التي وردت في الدرس؟', answer: 'الكرك' },
    j.pages[0],
  );
  let output: Awaited<ReturnType<typeof fresh>> = j;
  await generate(
    j,
    async (action) => (action === 'generate' ? { items: [q], rejected: 0 } : { checks: [] }),
    async (next) => {
      output = next;
    },
    q.id,
  );
  assert.equal(output.items[0].status, 'needs_review');
  assert.equal(output.items[0].verificationStatus, 'unverified');
});
