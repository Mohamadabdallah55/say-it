export const AYAH_TEXT_CLASS = 'ayah !text-lg md:!text-xl !leading-relaxed whitespace-pre-wrap';

const QURAN_CATEGORY_IDS = new Set([
  'cat_juz_amma',
  'cat_juz_tabarak',
  'cat_rub_yasin',
  'cat_quran_media',
  'cat_quran_verse_meanings',
  'cat_quran_reciter',
]);

// Pure detection only — never alters or strips Quranic text/diacritics
export function isAyahText(text?: string, categoryId?: string): boolean {
  if (!text) return false;
  if (/[\u06D6-\u06ED]|﴿|﴾/.test(text)) return true;
  if (categoryId && QURAN_CATEGORY_IDS.has(categoryId)) {
    return /قوله تعالى|قال تعالى|آية|سورة|[\u064E-\u0652].{4,}/.test(text);
  }
  return false;
}

// Preserve the exact Arabic text, but keep the question instruction in the game font.
export function renderMixedAyah(text: string) {
  return text.split(/(﴿[^﴾]+﴾)/g).map((part, index) =>
    part.startsWith('﴿') ? <span key={index} className="ayah inline-block max-w-full align-middle" dir="rtl">{part}</span> : part
  );
}

export function renderGeometryText(text: string) {
  return text.split(/([A-Za-z0-9πΔ√∛²³₀-₉½⅓°∠()[\]|+=×÷/−⇒→:.,، -]+)/g).map((part, index) => {
    if (index % 2 === 0 || !/[A-Za-z0-9πΔ½⅓]/.test(part)) return part;
    const [, before, expression, after] = part.match(/^([ .،,:]*)(.*?)([ .،,:]*)$/) ?? [];
    return expression ? (
      <span key={index}>{before}<bdi dir="ltr">{expression}</bdi>{after}</span>
    ) : part;
  });
}
