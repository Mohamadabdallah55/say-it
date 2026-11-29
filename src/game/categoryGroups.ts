import { normalizeArabicText } from './pdfValidation';
import type { CategoryIconKey, DeckCategory } from './types';

export type CategoryMenuId =
  | 'football'
  | 'islamic'
  | 'quran'
  | 'language'
  | 'science'
  | 'world'
  | 'jordan'
  | 'visual';

export interface CategoryGroupMeta {
  id: CategoryMenuId;
  label: string;
  description: string;
  emoji: string;
  accentColor: string;
  dotColor: string;
}

export const CATEGORY_GROUPS: CategoryGroupMeta[] = [
  {
    id: 'football',
    label: 'عالم كرة القدم',
    description: 'كأس العالم ٢٠٢٦، الأندية، اللاعبين، والتحديات الكروية',
    emoji: '⚽',
    accentColor: '#1B758E',
    dotColor: '#279ED6',
  },
  {
    id: 'islamic',
    label: 'التاريخ والثقافة الإسلامية',
    description: 'الخلفاء الراشدين، السيرة النبوية، قصص الأنبياء، والأحاديث',
    emoji: '🕌',
    accentColor: '#23765B',
    dotColor: '#00A86B',
  },
  {
    id: 'quran',
    label: 'القرآن الكريم',
    description: 'التلاوات، القراء، جزء عمّ وتبارك، ومعاني الآيات',
    emoji: '📖',
    accentColor: '#286449',
    dotColor: '#127C56',
  },
  {
    id: 'language',
    label: 'اللغة والكلمات',
    description: 'كلمات معكوسة، الإعراب، الجذور، والأمثال الشعبية',
    emoji: '✍️',
    accentColor: '#6855A3',
    dotColor: '#8B5CF6',
  },
  {
    id: 'science',
    label: 'العلوم والذكاء',
    description: 'العلوم، الطب، الهندسة، وألغاز الذكاء والاستنتاج',
    emoji: '🔬',
    accentColor: '#35735D',
    dotColor: '#0EA5E9',
  },
  {
    id: 'world',
    label: 'العالم والتاريخ',
    description: 'الأعلام، العواصم والعملات، والحروب العالمية',
    emoji: '🌍',
    accentColor: '#226BA2',
    dotColor: '#3B82F6',
  },
  {
    id: 'jordan',
    label: 'الأردن والذكريات',
    description: 'زمن الطيبين، شعارات الأردن، خمن السعر، والجامعة الهاشمية',
    emoji: '🇯🇴',
    accentColor: '#885B2C',
    dotColor: '#E59A00',
  },
  {
    id: 'visual',
    label: 'التحديات البصرية والأدائية',
    description: 'الذاكرة البصرية، أربع صور، تمثيل صامت، وخمن الصوت',
    emoji: '👁️',
    accentColor: '#63349B',
    dotColor: '#F05B63',
  },
];

const CATEGORY_TO_GROUP: Record<string, CategoryMenuId> = {
  // 1. عالم كرة القدم
  cat_world_cup_2026: 'football',
  cat_world_football: 'football',
  cat_football_ordering: 'football',
  cat_champions_league: 'football',
  cat_real_madrid: 'football',
  cat_barcelona: 'football',
  cat_el_clasico: 'football',
  cat_football_letters: 'football',
  cat_club_logos: 'football',
  cat_football_first_name: 'football',
  cat_football_career: 'football',
  cat_sports: 'football',

  // 2. التاريخ والثقافة الإسلامية
  cat_rashidun: 'islamic',
  cat_prophet_stories: 'islamic',
  cat_prophetic_biography: 'islamic',
  cat_who_sahabi: 'islamic',
  cat_hadith: 'islamic',
  cat_islamic_ordering: 'islamic',
  cat_islamic_letters: 'islamic',
  cat_islamic: 'islamic',

  // 3. القرآن الكريم
  cat_quran_reciter: 'quran',
  cat_quran_media: 'quran',
  cat_quran_verse_meanings: 'quran',
  cat_juz_tabarak: 'quran',
  cat_rub_yasin: 'quran',
  cat_juz_amma: 'quran',

  // 4. اللغة والكلمات
  cat_reversed_words: 'language',
  cat_arabic_grammar: 'language',
  cat_arabic_roots: 'language',
  cat_arabic_plurals: 'language',
  cat_english_letters: 'language',
  cat_palestinian_proverbs: 'language',
  cat_arabic_dialects: 'language',
  cat_palestinian_dialect: 'language',
  cat_riddle_proverb_mix: 'language',
  cat_arabic: 'language',

  // 5. العلوم والذكاء
  cat_science_quiz: 'science',
  cat_medical: 'science',
  cat_brain_teasers: 'science',
  cat_geometry: 'science',
  cat_science: 'science',
  cat_puzzles: 'science',

  // 6. العالم والتاريخ
  cat_flags: 'world',
  world_country_maps: 'world',
  cat_capitals_currencies: 'world',
  cat_world_wars: 'world',
  world_food: 'world',
  cat_general: 'world',
  cat_history: 'world',

  // 7. الأردن والذكريات
  cat_jordan_nostalgia: 'jordan',
  jordan_brands_nostalgia: 'jordan',
  cat_hashemite_university: 'jordan',
  cat_guess_price: 'jordan',

  // 8. التحديات البصرية والأدائية
  cat_apps: 'visual',
  cat_four_pictures: 'visual',
  cat_visual_memory: 'visual',
  cat_silent_acting: 'visual',
  cat_guess_sound: 'visual',
  cat_zoomed_image: 'visual',
  cat_clarify_image: 'visual',
};

const ICON_TO_GROUP: Partial<Record<CategoryIconKey, CategoryMenuId>> = {
  sports: 'football',
  world_cup_2026: 'football',
  islamic: 'islamic',
  rashidun: 'islamic',
  arabic: 'language',
  palestinian_proverbs: 'language',
  science: 'science',
  puzzles: 'science',
  geography: 'world',
  history: 'world',
  jordan_logos: 'jordan',
  price_tag: 'jordan',
  visual_memory: 'visual',
  silent_acting: 'visual',
};

export function resolveCategoryMenuGroup(cat: DeckCategory): CategoryMenuId {
  if (cat.menuGroup && CATEGORY_GROUPS.some((group) => group.id === cat.menuGroup)) {
    return cat.menuGroup;
  }
  return CATEGORY_TO_GROUP[cat.id] ?? ICON_TO_GROUP[cat.iconKey] ?? 'visual';
}

// Display-only grouping for the official category library. Persisted menuGroup
// values and question/category IDs remain unchanged.
export type LobbyCategoryMenuId = 'general' | 'jordan' | 'islamic' | 'world' | 'letters' | 'football' | 'visual';
type LobbyGroupMeta = Omit<CategoryGroupMeta, 'id'> & { id: LobbyCategoryMenuId };
const LOBBY_GROUPS: LobbyGroupMeta[] = [
  { id: 'general', label: 'عام', description: 'ثقافة عامة وعلوم ولغة وذكريات', emoji: '', accentColor: '#6855A3', dotColor: '#8B5CF6' },
  { id: 'jordan', label: 'الأردن وفلسطين', description: 'الأردن وفلسطين والشعارات والأمثال واللهجات المحلية', emoji: '', accentColor: '#AB3648', dotColor: '#E45366' },
  { id: 'islamic', label: 'إسلامي', description: 'السيرة والأنبياء والصحابة والقرآن والأحاديث', emoji: '', accentColor: '#23765B', dotColor: '#00A86B' },
  { id: 'world', label: 'دول', description: 'الدول والأعلام والعواصم والعملات والخرائط والتاريخ العالمي', emoji: '', accentColor: '#1B758E', dotColor: '#279ED6' },
  { id: 'letters', label: 'حروف', description: 'حروف إسلامية وكروية وإنجليزية', emoji: '', accentColor: '#885B2C', dotColor: '#E59A00' },
  { id: 'football', label: 'كرة قدم', description: 'كرة القدم واللاعبون والأندية والبطولات', emoji: '', accentColor: '#963771', dotColor: '#D9468F' },
  { id: 'visual', label: 'تحديات', description: 'تحديات الصور والأصوات والذكاء والتمثيل', emoji: '', accentColor: '#63349B', dotColor: '#9565CD' },
];
const LOBBY_OVERRIDES: Record<string, LobbyCategoryMenuId> = {
  cat_football_letters: 'letters',
  cat_islamic_letters: 'letters',
  cat_english_letters: 'letters',
  cat_jordan_nostalgia: 'general',
  jordan_brands_nostalgia: 'jordan',
  cat_palestinian_proverbs: 'jordan',
  cat_palestinian_dialect: 'jordan',
  cat_brain_teasers: 'visual',
  cat_puzzles: 'visual',
  cat_riddle_proverb_mix: 'visual',
  cat_general: 'general',
  cat_history: 'general',
  world_food: 'general',
  cat_reversed_words: 'visual',
};
const LOBBY_ORDER: Record<LobbyCategoryMenuId, string[]> = {
  general: ['cat_general','cat_science_quiz','cat_science','cat_medical','cat_geometry','cat_arabic','cat_arabic_grammar','cat_arabic_plurals','cat_arabic_roots','cat_arabic_dialects','cat_history','world_food','cat_jordan_nostalgia'],
  jordan: ['jordan_brands_nostalgia','cat_hashemite_university','cat_guess_price','cat_palestinian_proverbs','cat_palestinian_dialect'],
  islamic: ['cat_prophetic_biography','cat_prophet_stories','cat_islamic_ordering','cat_who_sahabi','cat_quran_verse_meanings','cat_juz_amma','cat_juz_tabarak','cat_quran_reciter','cat_hadith','cat_rashidun','cat_rub_yasin','cat_quran_media','cat_islamic'],
  world: ['cat_flags','cat_capitals_currencies','world_country_maps','cat_world_wars'],
  letters: ['cat_islamic_letters','cat_football_letters','cat_english_letters'],
  football: ['cat_football_ordering','cat_world_cup_2026','cat_world_football','cat_champions_league','cat_real_madrid','cat_barcelona','cat_el_clasico','cat_football_career','cat_football_first_name','cat_club_logos','cat_sports'],
  visual: ['cat_visual_memory','cat_four_pictures','cat_zoomed_image','cat_clarify_image','cat_guess_sound','cat_reversed_words','cat_apps','cat_brain_teasers','cat_puzzles','cat_riddle_proverb_mix','cat_silent_acting'],
};
function resolveLobbyGroup(cat: DeckCategory): LobbyCategoryMenuId {
  const override = LOBBY_OVERRIDES[cat.id];
  if (override) return override;
  const original = resolveCategoryMenuGroup(cat);
  if (original === 'quran') return 'islamic';
  if (original === 'science' || original === 'language') return 'general';
  return original;
}
export function getAvailableMenuTabs(
  categories: DeckCategory[],
): Array<{ group: LobbyGroupMeta; count: number }> {
  const counts = new Map<LobbyCategoryMenuId, number>();
  for (const cat of categories) {
    const groupId = resolveLobbyGroup(cat);
    counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
  }
  return LOBBY_GROUPS.flatMap(group => {
    const count = counts.get(group.id) ?? 0;
    return count > 0 ? [{ group, count }] : [];
  });
}
export function groupCategoriesForLobby(
  categories: DeckCategory[],
  searchQuery: string,
  focusedMenuGroup: 'all' | LobbyCategoryMenuId,
): Array<{ group: LobbyGroupMeta; categories: DeckCategory[] }> {
  const normalizedQuery = normalizeArabicText(searchQuery);
  const buckets = new Map<LobbyCategoryMenuId, DeckCategory[]>();
  for (const cat of categories) {
    const groupId = resolveLobbyGroup(cat);
    if (focusedMenuGroup !== 'all' && groupId !== focusedMenuGroup) continue;
    if (normalizedQuery) {
      const group = LOBBY_GROUPS.find(g => g.id === groupId);
      const original = CATEGORY_GROUPS.find(g => g.id === resolveCategoryMenuGroup(cat));
      const haystack = normalizeArabicText(`${cat.name} ${cat.description ?? ''} ${group?.label ?? ''} ${original?.label ?? ''}`);
      if (!haystack.includes(normalizedQuery)) continue;
    }
    const list = buckets.get(groupId) ?? [];
    list.push(cat);
    buckets.set(groupId, list);
  }
  return LOBBY_GROUPS.flatMap(group => {
    const list = buckets.get(group.id);
    if (!list?.length) return [];
    const rank = new Map((LOBBY_ORDER[group.id] ?? []).map((id, index) => [id, index]));
    const ordered = [...list].sort((a,b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999));
    return [{ group, categories: ordered }];
  });
}
