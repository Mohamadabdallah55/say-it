// Only a confirmed upstream/model limit can be retried on another model.
// Unknown 429s are treated as account-wide to respect shared and daily quotas.
export function rateLimit(headers: Headers, body: any, now = Date.now()) {
  const meta = body?.error?.metadata;
  const details = [body?.error?.message, meta?.raw, body?.errors?.[0]?.message]
    .filter((x) => typeof x === 'string')
    .join(' ');
  const daily = /daily|per[-_ ]?day|free[-_ ]?model[s]?[-_ ]?day|neurons|requests?\s*\/\s*day/i.test(
    details,
  );
  const field = (name: string) => {
    const key = Object.keys(meta?.headers || {}).find((k) => k.toLowerCase() === name);
    return headers.get(name) ?? (key ? String(meta.headers[key]) : null);
  };
  const reset = field('x-ratelimit-reset');
  const at =
    reset && /^\d{10,13}$/.test(reset)
      ? Number(reset) * (reset.length === 10 ? 1000 : 1)
      : Date.parse(reset || '');
  const retry = field('retry-after');
  const next = retry && /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry || '');
  const explicit = Math.max(Number.isFinite(at) ? at : 0, Number.isFinite(next) ? next : 0);
  const account =
    daily ||
    /free[-_ ]?model[s]?[-_ ]?(?:min|hour)|per[-_ ]?minute|account|organization|api.?key|user.?limit|ip.?limit|quota/i.test(
      details,
    ) ||
    ['x-ratelimit-remaining', 'x-ratelimit-remaining-requests', 'x-ratelimit-remaining-tokens'].some(
      (k) => field(k) === '0',
    );
  const modelOnly =
    !account &&
    (!!meta?.provider_name ||
      /upstream|model (?:is )?(?:temporarily |currently )?(?:overloaded|rate.limited)/i.test(details));
  const midnight = Date.parse(new Date(now).toISOString().slice(0, 10)) + 86400000;
  const until = daily ? Math.max(midnight, explicit) : explicit > now ? explicit : now + 60_000;
  return { modelOnly, daily, until };
}
