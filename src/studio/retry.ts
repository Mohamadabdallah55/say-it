// Replay only the current, rejected request. Never replay saves, uploads or admin probes.
const safe = new Set([
  'summary',
  'combine',
  'analyze',
  'rename',
  'generate',
  'verify',
  'vision',
  'compose',
  'inspect',
  'ocr',
]);

export function retryDelay(
  action: string,
  status: number,
  body: any,
  attempt: number,
  now = Date.now(),
) {
  const delay = body?.until - now;
  if (
    attempt !== 0 ||
    !safe.has(action) ||
    status !== 429 ||
    body?.retryable !== true ||
    !Number.isFinite(delay) ||
    delay > 90_000
  )
    return 0;
  return Math.max(1_000, delay) + Math.ceil(250 + Math.random() * 500);
}

export function countdown(ms: number, signal: AbortSignal, show: (seconds: number) => void) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const end = Date.now() + ms;
    let timer: ReturnType<typeof setTimeout>;
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener('abort', cancel, { once: true });
    const tick = () => {
      const left = end - Date.now();
      if (left <= 0) {
        signal.removeEventListener('abort', cancel);
        resolve();
        return;
      }
      show(Math.ceil(left / 1000));
      timer = setTimeout(tick, Math.min(left, 1000));
    };
    tick();
  });
}
