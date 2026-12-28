import { groqConfigured, groqLesson, groqModel } from '../groq';
import { nvidiaConfigured, nvidiaLesson, nvidiaModel } from '../nvidia';
import { StudioError, type Ask } from './gateway';

const engines = {
  Groq: { configured: groqConfigured, model: groqModel, ask: groqLesson },
  NVIDIA: { configured: nvidiaConfigured, model: nvidiaModel, ask: nvidiaLesson },
};
type Engine = keyof typeof engines;
const counter = () => ({ ok: 0, failed: 0, limited: 0, ms: 0, success: 0, last: '' });
const counts = { Groq: counter(), NVIDIA: counter() };

export function engineStatus() {
  return (Object.keys(engines) as Engine[]).map((name) => {
    const { configured, model } = engines[name];
    const stats = counts[name];
    return {
      ...stats, name, model: model(), enabled: configured(),
      averageMs: stats.ok ? Math.round(stats.ms / stats.ok) : 0,
      state: !configured() ? 'غير مهيأ' : stats.last ? 'تعثّر آخر طلب' : stats.ok ? 'متاح' : 'لم يُختبر',
    };
  });
}

// Keep upstream bodies and credentials out of the browser and admin counters.
function safeError(name: Engine, error: unknown) {
  const message = error instanceof Error ? error.message : '';
  const code = Number(message.match(/\((?:HTTP )?(\d{3})\)/)?.[1]);
  if (code === 429) {
    const seconds = Number(message.match(/بعد (\d+) ثانية/)?.[1]);
    return new StudioError(name + ' — بلغنا حدّ الطلبات (429).', 429,
      Date.now() + 1000 * (seconds || 60));
  }
  if (code === 401 || code === 403) return new StudioError(name + ' — رُفض مفتاح الخدمة أو صلاحياته.', 503);
  if (/رفض النموذج/.test(message)) return new StudioError(name + ' — رفض النموذج معالجة المحتوى.', 422);
  if (error instanceof StudioError) return error;
  return new StudioError(name + ' — ' + (code ? 'فشل الطلب (HTTP ' + code + ').' :
    /مهلة|الاتصال/.test(message) ? 'تعذّر الاتصال أو انتهت المهلة.' : 'الرد فارغ أو غير مكتمل.'), 502);
}

// Use the pre-studio lesson clients, including their shared concurrency and quota limits.
// Studio still owns the schema, source checks and retry of missing cells.
export function lessonEngine(
  signal: AbortSignal,
  allowNvidia: boolean,
  used: (name: Engine) => void,
  only?: Engine,
): Ask {
  return async (instruction, input, max, validate, image) => {
    const text = JSON.stringify(input);
    if (text.length > 19000 || max > 6000) throw new StudioError('قسّم النص إلى أجزاء أصغر.');
    const contents = { parts: [{ text }, ...(image ? [
      { inlineData: { mimeType: 'image/jpeg', data: image.slice('data:image/jpeg;base64,'.length) } },
    ] : [])] };
    const config = {
      responseMimeType: 'application/json', maxOutputTokens: max, abortSignal: signal,
      systemInstruction: 'أجب بالعربية بصيغة JSON فقط. لا تكمل نصوصًا دينية ناقصة. ' + instruction,
    };
    const candidates: Engine[] = only ? [only] : allowNvidia ? ['Groq', 'NVIDIA'] : ['Groq'];
    const failures: StudioError[] = [];
    for (const name of candidates) {
      signal.throwIfAborted();
      const client = engines[name];
      if (!client.configured()) {
        failures.push(new StudioError(name + ' — مفتاح الخدمة غير مهيأ.', 503));
        continue;
      }
      const stats = counts[name], start = Date.now();
      try {
        const fastFallback = name === 'Groq' && !only && allowNvidia && engines.NVIDIA.configured();
        const raw = await client.ask({ contents, config, fastFallback });
        signal.throwIfAborted();
        const result = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
        if (!result || typeof result !== 'object' || !validate(result))
          throw new StudioError(name + ' — ردّ لا يطابق المطلوب في هذه الخطوة.', 502);
        stats.success = Date.now();
        stats.ms += stats.success - start;
        stats.ok++;
        stats.last = '';
        used(name);
        return result;
      } catch (err) {
        signal.throwIfAborted();
        const failure = safeError(name, err);
        stats.failed++;
        if (failure.status === 429) stats.limited++;
        stats.last = failure.message;
        if (failure.status === 422) throw failure;
        failures.push(failure);
      }
    }
    const last = failures.at(-1)!;
    throw new StudioError(failures.map(e => e.message).join(' '), last.status, last.until);
  };
}
