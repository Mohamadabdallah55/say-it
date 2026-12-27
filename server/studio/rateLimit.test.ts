import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rateLimit } from './rateLimit';
import { countdown, retryDelay } from '../../src/studio/retry';

const dir = mkdtempSync(join(tmpdir(), 'studio-limit-'));
process.env.YEMKEN_DATA_DIR = dir;
test.after(() => rmSync(dir, { recursive: true, force: true }));
const { gateway, diagnostics } = await import('./gateway');
const now = Date.parse('2026-12-27T10:00:00Z');

test('shared, daily and unknown 429s never rotate models; respect server deadlines', () => {
  assert.equal(rateLimit(new Headers(), {}, now).modelOnly, false);
  const upstream = {
    error: { metadata: { provider_name: 'vendor', raw: 'temporarily rate-limited upstream' } },
  };
  const headers = new Headers({ 'retry-after': '8' });
  assert.deepEqual(rateLimit(headers, upstream, now), {
    modelOnly: true,
    until: now + 8000,
    daily: false,
  });
  headers.set('X-RateLimit-Remaining', '0');
  headers.set('X-RateLimit-Reset', String(now + 22000));
  assert.deepEqual(rateLimit(headers, upstream, now), {
    modelOnly: false,
    until: now + 22000,
    daily: false,
  });
  const daily = rateLimit(
    new Headers(),
    { error: { message: 'free-models-per-day', metadata: { provider_name: 'vendor' } } },
    now,
  );
  assert.deepEqual(daily, { modelOnly: false, daily: true, until: Date.parse('2026-12-28T00:00:00Z') });
  assert.equal(
    rateLimit(
      new Headers(),
      { error: { metadata: { headers: { 'Retry-After': new Date(now + 34000).toUTCString() } } } },
      now,
    ).until,
    now + 34000,
  );
});

test('one cancellable retry for the affected operation only', async () => {
  const body = { until: now + 24000, retryable: true };
  assert(retryDelay('analyze', 429, body, 0, now) >= 24000);
  assert.equal(retryDelay('generate', 429, body, 1, now), 0);
  assert.equal(retryDelay('save', 429, body, 0, now), 0);
  assert.equal(retryDelay('verify', 429, { ...body, retryable: false }, 0, now), 0);
  assert.equal(retryDelay('vision', 429, { ...body, until: now + 95000 }, 0, now), 0);
  const controller = new AbortController();
  const wait = countdown(24000, controller.signal, () => {});
  controller.abort();
  await assert.rejects(wait, { name: 'AbortError' });
});

test('one busy text model can fall back to a verified free model without blocking vision or Cloudflare', async (t) => {
  process.env.PDF_CF_FREE_CONFIRMED = 'false';
  process.env.OPENROUTER_API_KEY = 'test';
  const requests: string[] = [];
  let mode = 'busy';
  const entries = ['a:free', 'b:free', 'c:free', 'd:free'].map((m, i) => ({
    id: 'demo/' + m,
    pricing: { prompt: i === 1 ? '1' : '0', completion: '0' },
    context_length: 32000,
    architecture: { input_modalities: i === 3 ? ['image'] : ['text'] },
  }));
  t.mock.method(globalThis, 'fetch', async (url: string, init: any) => {
    if (url.endsWith('/models')) return Response.json({ data: entries });
    if (url.includes('cloudflare'))
      return Response.json({ success: true, result: { response: { ok: true } } });
    const b = JSON.parse(init.body);
    requests.push(b.model);
    assert.equal(b.provider.max_price.prompt, 0);
    if (b.model === 'demo/a:free')
      return Response.json({ error: { metadata: { provider_name: 'vendor' } } }, { status: 429 });
    if (mode === 'shared')
      return Response.json(
        { error: { message: 'per minute limit' } },
        { status: 429, headers: { 'retry-after': '20' } },
      );
    return Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });
  });
  const ask = gateway(new AbortController().signal);
  const send = (image?: string) => ask('test', {}, 40, (x) => x.ok, image);
  assert((await send()).ok);
  assert.deepEqual(requests, ['demo/a:free', 'demo/c:free']);
  assert((await send('image')).ok);
  assert((await send()).ok);
  assert.equal(diagnostics()[1].limited, 1);
  mode = 'shared';
  await assert.rejects(send(), { status: 429, resumable: true });
  await assert.rejects(send('image'), { status: 429, resumable: true });
  assert.deepEqual(requests.slice(2), ['demo/d:free', 'demo/c:free', 'demo/c:free']);
  process.env.PDF_CF_FREE_CONFIRMED = 'true';
  process.env.CLOUDFLARE_API_TOKEN = 'test';
  process.env.CLOUDFLARE_ACCOUNT_ID = 'a'.repeat(32);
  assert((await send()).ok);
  assert.equal(requests.length, 5);
});
