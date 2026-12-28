import { AsyncLocalStorage } from 'node:async_hooks';

export const lessonWait = new AsyncLocalStorage<(seconds: number) => void>();

function duration(value: string | null): number {
  if (!value) return 0;
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value);
  if (value.includes('GMT')) return Math.max(0, (Date.parse(value) - Date.now()) / 1000) || 0;
  let seconds = 0;
  for (const [, n, unit] of value.matchAll(/(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)/gi)) {
    seconds += Number(n) * ({ ms: .001, s: 1, m: 60, h: 3600, d: 86400 }[unit.toLowerCase()] ?? 0);
  }
  return seconds;
}

export function rateLimit(headers: Headers, message: string) {
  const daily = /\b[rt]pd\b|per day/i.test(message) || headers.get('x-ratelimit-remaining-requests') === '0';
  const tokens = /tokens|\btpm\b/i.test(message);
  const oversized = /request too large/i.test(message);
  const retry = Math.max(
    duration(headers.get('retry-after')),
    duration(message.match(/try again in ([\d.hms ]+)/i)?.[1] ?? null),
    duration(headers.get(daily ? 'x-ratelimit-reset-requests' : 'x-ratelimit-reset-tokens')),
  );
  const reason = daily ? 'الحد اليومي' : tokens ? 'حد الرموز' : 'حد الطلبات';
  return { reason, oversized, seconds: Math.ceil(retry || (daily ? 0 : 60)) };
}

// All calls pass through the same serialized queue for this server's Groq key.
let blockedUntil = 0;
let reason = '';
export function pauseGroq(seconds: number, label: string) {
  blockedUntil = Date.now() + seconds * 1000;
  reason = label;
}

export async function waitForGroq(retryAllowed: boolean) {
  const seconds = Math.ceil((blockedUntil - Date.now()) / 1000);
  if (seconds <= 0) return;
  const notify = lessonWait.getStore();
  if (!retryAllowed || seconds > (notify ? 90 : 60)) {
    throw new Error('Groq: بلغت ' + reason + ' (429). أعد المحاولة بعد ' + seconds + ' ثانية.');
  }
  notify?.(seconds);
  // A timer may fire just before the deadline. Finish that same pause without
  // notifying twice or rounding a remaining millisecond up to another second.
  const deadline = blockedUntil;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, deadline - Date.now()));
  }
}
