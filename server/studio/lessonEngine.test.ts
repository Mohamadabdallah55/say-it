import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lessonEngine } from './lessonEngine';
import { lesson } from './lesson';
import { cells, defaultConfig } from '../../src/studio/model';
import { StudioError } from './gateway';

const completion = (output: unknown) => Response.json({
  choices: [{ message: { content: JSON.stringify(output) } }],
});

test('new studio sends sources to the previous clients, validates evidence and requires fallback consent', async t => {
  const env = { ...process.env };
  t.after(() => { process.env = env; });
  process.env.GROQ_API_KEY = 'test-only';
  process.env.NVIDIA_API_KEY = 'test-only';
  delete process.env.GROQ_MODEL;
  const abort = new AbortController();
  const providers: string[] = [];
  const ask = (allow = false) => lessonEngine(abort.signal, allow, name => providers.push(name));
  const calls: string[] = [];
  let fail = false;
  const page = { id: 'lesson:3', num: 3, file: 'private.pdf', doc: 'lesson', method: 'text',
    text: 'بلغ ارتفاع النبتة في اليوم الثالث سبعة سنتيمترات. بلغ ارتفاعها في اليوم الرابع عشرة سنتيمترات.' };
  const cell = cells(defaultConfig)[0];
  const item = {
    id: cell.id, difficulty: cell.level, sourceRef: 'p1', sourceSnippet: page.text,
    prompt: 'كم سنتيمترًا بلغ ارتفاع النبتة في اليوم الثالث؟',
    answer: 'سبعة', explanation: 'يشير قياس اليوم الثالث إلى هذا الارتفاع في السجل.',
  };
  const input = { pages: [page], name: 'نمو النبات', slots: [cell.id], config: defaultConfig };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const host = new URL(url).host;
    calls.push(host);
    const body = JSON.parse(String(init.body));
    assert(!String(init.body).includes(page.file));
    assert.equal(body.response_format.type, 'json_object');
    if (host === 'integrate.api.nvidia.com') return completion({ text: 'بديل' });
    assert.equal(host, 'api.groq.com');
    assert.equal(body.model, 'qwen/qwen3.8-27b');
    if (fail) return Response.json({error: {message: 'tokens per day'}}, {status:429});
    const parts = body.messages[1].content;
    if (parts.length === 2) {
      assert.equal(parts[1].image_url.url, 'data:image/jpeg;base64,/9j/AA==');
      return completion({ text: 'صفحة' });
    }
    const payload = JSON.parse(parts[0].text);
    if (payload.slots) return completion({ items: [item] });
    if (payload.questions) {
      assert.equal(payload.questions[0].evidence, page.text);
      return completion({ checks: [{ id: cell.id, pass: true }] });
    }
    return completion({title:'النبات', topics:['النمو','القياس','الارتفاع'].map(name=>({name,refs:['p1']}))});
  });
  const valid = (value: any) => !!value.text;
  assert.equal((await ask()('اقرأ', {}, 200, valid, 'data:image/jpeg;base64,/9j/AA==')).text, 'صفحة');
  const plan = await lesson('analyze', input, ask()) as any;
  assert.deepEqual(plan.topics[0].refs, [page.id]);
  const result = await lesson('generate', input, ask()) as any;
  assert.equal(result.items[0].pageNumber, 3);
  assert.equal(result.items[0].sourceSnippet, page.text);
  const verified = await lesson('verify', { ...input, items: result.items }, ask()) as any;
  assert.equal(verified.checks[0].pass, true);
  item.sourceSnippet = 'معلومة غير موجودة في الصفحة';
  await assert.rejects(lesson('generate', input, ask()), StudioError);
  fail = true;
  await assert.rejects(ask()('اقرأ', {}, 200, valid), (e: any) => e.status === 429);
  assert(!calls.includes('integrate.api.nvidia.com'));
  assert.equal((await ask(true)('اقرأ', {}, 200, valid)).text, 'بديل');
  assert.deepEqual(providers, ['Groq', 'Groq', 'Groq', 'Groq', 'NVIDIA']);
  abort.abort();
  const before = calls.length;
  await assert.rejects(ask(true)('اقرأ', {}, 200, valid), { name: 'AbortError' });
  assert.equal(calls.length, before);
});
