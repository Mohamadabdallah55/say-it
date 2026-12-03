import type { DeckCategory } from './types';

export const JORDAN_NOSTALGIA_CATEGORY: DeckCategory = {
  id: 'cat_jordan_nostalgia',
  name: 'زمن الطيبين',
  description: 'ذكريات مواليد 2003–2007 في الأردن — طفولة 2008–2020، الكرتون والألعاب والتقنية والمنتجات اليومية',
  iconKey: 'jordan_logos',
  accentColor: '#A15C2A',
};

export const JORDAN_NOSTALGIA_TOTAL_SOURCE_COUNT = 50;
export const JORDAN_NOSTALGIA_PLAYABLE_COUNT = 50;

/** Legacy answer masks retained for historical IDs; the replacement generation has no masked image text. */
export const JORDAN_NOSTALGIA_ANSWER_MASKS: Readonly<Record<string, readonly { x: number; y: number; w: number; h: number }[]>> = {};

/** The replacement generation does not use the old Spacetoon planet collage. */
export const JORDAN_NOSTALGIA_PLANET_CELLS: Readonly<Record<string, readonly [number, number]>> = {};
