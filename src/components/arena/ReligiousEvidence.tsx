import { AYAH_TEXT_CLASS } from './questionText';
import { memo } from 'react';

export const RELIGIOUS_EVIDENCE_CATEGORIES = new Set(['cat_islamic','cat_prophet_stories','cat_prophetic_biography','cat_who_sahabi','cat_rashidun','cat_hadith','cat_islamic_ordering','cat_islamic_letters','cat_juz_amma','cat_juz_tabarak','cat_rub_yasin','cat_quran_verse_meanings','cat_quran_media','cat_quran_reciter']);

export const ReligiousEvidence = memo(function ReligiousEvidence({ reference, snippet }: { reference?: string; snippet?: string }) {
  const parts = (reference || '').split(/\s*[·\n]\s*/).filter(Boolean);
  const urls = [...new Set(parts.flatMap(part => part.match(/https?:\/\/[^\s]+/g) ?? []))].filter(url => /^https:\/\/(?:quran\.com|sunnah\.com)\//.test(url));
  const labels = parts.filter(part => !/^https?:\/\//.test(part));
  if (!snippet && !reference) return null;
  const blocks = (snippet || '').split(/\n\s*\n/).filter(Boolean);
  const quranOnly = urls.length > 0 && urls.every(url => url.startsWith('https://quran.com/'));
  const renderText = (block: string, i: number) => {
    const isQuran = quranOnly || (blocks.length === urls.length && urls[i]?.startsWith('https://quran.com/')) || /﴿[^﴾]+﴾/.test(block);
    return <p key={i} className={isQuran ? AYAH_TEXT_CLASS : 'text-sm leading-relaxed whitespace-pre-wrap'}>{block}</p>;
  };
  const compact = Boolean(quranOnly && snippet && snippet.length <= 120 && blocks.length <= 1);
  return (
    <section dir="rtl" data-testid="religious-evidence" className="mt-2 rounded-lg border border-white/25 bg-black/15 px-3 py-2 text-right text-white">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs md:text-sm">
        <span className="font-display font-black">الدليل:</span>
        {labels.length > 0 && <span className="font-bold text-white/90">{labels.join(' · ')}</span>}
        {urls.map((url, i) => <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="underline font-bold">المصدر {urls.length > 1 ? i + 1 : ''}</a>)}
      </div>
      {compact ? <div className="mt-1">{blocks.map(renderText)}</div> : snippet && (
        <details className="mt-1">
          <summary className="cursor-pointer font-bold text-xs">عرض نص الدليل</summary>
          <div className="mt-2 space-y-2">{blocks.map(renderText)}</div>
        </details>
      )}
    </section>
  );
});
