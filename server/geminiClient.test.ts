import assert from 'node:assert/strict';
import test from 'node:test';
import { generateStructuredJsonWithFallback, lessonProvider, pdfGeminiConfigured } from './geminiClient';
import { formatGeminiError } from './geminiHelpers';
import { askGameAssistant } from './gameAssistant';
import { nvidiaAssistant } from './nvidia';

test('Groq handles lessons and NVIDIA handles Yazan even when both keys are present', async t => {
  const original = process.env;
  process.env = { ...original, GROQ_API_KEY: 'lesson', NVIDIA_API_KEY: 'assistant', GEMINI_API_KEY: 'unused' };
  t.after(() => { process.env = original; });
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const host = new URL(url).host;
    calls.push(host);
    const lesson = host === 'api.groq.com';
    assert.equal(new Headers(init.headers).get('Authorization'), lesson ? 'Bearer lesson' : 'Bearer assistant');
    if (lesson) return new Response('', { status: 429, headers: { 'retry-after': '65' } });
    return Response.json({ choices: [{ message: { content: 'أنا يزن' } }] });
  });
  assert.equal(lessonProvider().provider, 'groq');
  await assert.rejects(generateStructuredJsonWithFallback({
    contents: 'درس', config: {}, contextLabel: 'توليد',
  }), err => {
    const msg = formatGeminiError(err);
    assert.match(msg, /^Groq:.*429.*65/);
    assert.doesNotMatch(msg, /Gemini|Settings/);
    return true;
  });
  assert.equal((await askGameAssistant({message: 'مين أنت؟'})).provider, 'nvidia');
  await nvidiaAssistant({kind:'judge', message:'تقييم', systemInstruction:'اختبار', timeoutMs:1000});
  delete process.env.GROQ_API_KEY;
  assert.equal(pdfGeminiConfigured(), false);
  await assert.rejects(generateStructuredJsonWithFallback({contents:'درس', config:{}, contextLabel:'اختبار'}), /GROQ_API_KEY/);
  delete process.env.NVIDIA_API_KEY;
  assert.equal((await askGameAssistant({message: 'مين أنت؟'})).provider, 'unavailable');
  assert.deepEqual(calls, ['api.groq.com', 'integrate.api.nvidia.com', 'integrate.api.nvidia.com']);
});
