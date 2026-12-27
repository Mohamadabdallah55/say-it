import type { Source } from './model';

// Extractive index, not an AI summary. Each fragment remains attributable to its page.
export function knowledge(p: Source) {
  const parts = p.text
    .split(/\n+|(?<=[.؟؛!])\s+/u)
    .map((x) => x.trim())
    .filter(Boolean);
  const tags = {
    تعريفات: /(?:\s|^)(?:تعريف|هو|هي|معنى|يُقصد|يسمى|تعني|means|defined as)\s/iu,
    'علاقات وأسباب': /لأن|بسبب|مقارنة|بينما|يؤدي|ينتج|therefore|because|orbits/iu,
    أمثلة: /مثال|مثل |منها |example/iu,
    'أسماء ونقول': /قال |عن |ذكر |ابن |رضي الله|[A-Z][a-z]{2,}/u,
    'أرقام وتواريخ ومعادلات': /[\p{N}+=×÷]/u,
    جداول: /\||\t|جدول/iu,
  };
  return {
    id: p.id,
    doc: p.doc,
    num: p.num,
    heading: parts[0],
    visual: p.visual,
    entries: Object.entries(tags)
      .map(([kind, rx]) => ({ kind, quotes: parts.filter((text) => rx.test(text)) }))
      .filter((e) => e.quotes.length),
  };
}
