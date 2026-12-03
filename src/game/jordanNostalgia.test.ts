import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  JORDAN_NOSTALGIA_CATEGORY,
  JORDAN_NOSTALGIA_PLAYABLE_COUNT,
  JORDAN_NOSTALGIA_TOTAL_SOURCE_COUNT,
} from './jordanNostalgia';
import {
  JORDAN_NOSTALGIA_ALL_ROWS,
  JORDAN_NOSTALGIA_QUESTIONS,
} from '../../server/jordanNostalgiaQuestions';
import { ALL_CURATED_CATEGORIES, buildBoardDeckFromCategories } from './starterDecks';
import { PRIVATE_REFERENCE_CATEGORY_IDS, SERVER_CURATED_CATEGORIES } from './curatedBanks';
import { resolveCategoryMenuGroup } from './categoryGroups';
import { CATEGORY_REAL_ART } from '../utils/gameAssetsFallback';
import { runBoardPreflightCheck } from './pdfValidation';
import { applyAccountProgressToDeck } from './categoryProgress';
import {
  createRoomState,
  revealAnswer,
  sanitizeStateForRole,
  selectBoardTile,
  skipLifelinePick,
} from './engine';

test('Jordan Nostalgia category stays registered under Jordan & Memories without removing other categories', () => {
  const cat = ALL_CURATED_CATEGORIES.find((c) => c.id === JORDAN_NOSTALGIA_CATEGORY.id);
  assert.ok(cat, 'cat_jordan_nostalgia should exist in ALL_CURATED_CATEGORIES');
  assert.equal(cat.name, 'زمن الطيبين');
  assert.equal(resolveCategoryMenuGroup(cat), 'jordan');
  assert.ok(PRIVATE_REFERENCE_CATEGORY_IDS.includes(JORDAN_NOSTALGIA_CATEGORY.id));

  const curatedEntry = SERVER_CURATED_CATEGORIES.find(
    (entry) => entry.category.id === JORDAN_NOSTALGIA_CATEGORY.id,
  );
  assert.ok(curatedEntry);
  assert.equal(curatedEntry.questionCount, 50);
  assert.equal(JORDAN_NOSTALGIA_PLAYABLE_COUNT, 50);

  const artPath = CATEGORY_REAL_ART[JORDAN_NOSTALGIA_CATEGORY.id];
  assert.ok(artPath?.startsWith('/assets/jordan_nostalgia/'));
  const artDiskPath = path.join(process.cwd(), 'public', artPath.replace(/^\//, ''));
  assert.ok(fs.existsSync(artDiskPath), 'Missing category artwork file: ' + artDiskPath);

  assert.ok(ALL_CURATED_CATEGORIES.some((c) => c.id === 'jordan_brands_nostalgia'));
  assert.ok(ALL_CURATED_CATEGORIES.some((c) => c.id === 'cat_hashemite_university'));
  assert.ok(ALL_CURATED_CATEGORIES.some((c) => c.id === 'cat_guess_price'));
  assert.ok(ALL_CURATED_CATEGORIES.some((c) => c.id === 'cat_silent_acting'));
  assert.ok(ALL_CURATED_CATEGORIES.some((c) => c.id === 'cat_arabic_dialects'));
});

test('Jordan Nostalgia replacement bank has 50 unique questions and maps all supported formats', () => {
  assert.equal(JORDAN_NOSTALGIA_ALL_ROWS.length, JORDAN_NOSTALGIA_TOTAL_SOURCE_COUNT);
  assert.equal(JORDAN_NOSTALGIA_QUESTIONS.length, JORDAN_NOSTALGIA_PLAYABLE_COUNT);
  const ids = new Set<string>();
  const playable = new Map(JORDAN_NOSTALGIA_QUESTIONS.map((q) => [q.id, q]));
  const tiers = new Map<number, number>();
  let imageCount = 0;
  let textOnlyCount = 0;

  for (const row of JORDAN_NOSTALGIA_ALL_ROWS) {
    assert.match(row.id, /^JONOS-G03-\d{3}$/);
    assert.ok(!ids.has(row.id), 'Duplicate ID ' + row.id);
    ids.add(row.id);

    assert.equal(row.contentStatus, 'approved');
    const q = playable.get(row.id);
    assert.ok(q, 'Approved row missing from playable bank: ' + row.id);
    assert.equal(q.categoryId, JORDAN_NOSTALGIA_CATEGORY.id);
    assert.equal(q.status, 'approved');
    assert.ok(q.prompt.trim().length > 5 && q.answer.trim().length > 0);
    assert.ok([200, 400, 600].includes(q.points));
    tiers.set(q.points, (tiers.get(q.points) ?? 0) + 1);

    const expectedType = row.questionType === 'من أنا؟'
      ? 'who_am_i'
      : row.questionType === 'أكمل الاسم أو العنوان الناقص'
        ? 'complete'
        : 'direct_qa';
    assert.equal(q.questionType, expectedType);
    assert.equal(q.difficulty, q.points === 200 ? 'easy' : q.points === 400 ? 'medium' : 'hard');

    if (!row.image) {
      textOnlyCount += 1;
      assert.equal(row.rightsStatus, 'not_applicable');
      assert.equal(q.imageUrl, undefined);
      assert.equal(q.imageDisplay, undefined);
      continue;
    }

    imageCount += 1;
    assert.ok(row.image.sourcePage?.startsWith('https://'));
    assert.equal(row.image.status, 'external_reference');
    assert.equal(row.rightsStatus, 'external_reference_unconfirmed');
    assert.equal(q.imageUrl, row.image.url);
    assert.equal(q.imageSourceUrl, row.image.sourcePage);
    assert.equal(q.imageDisplay, 'before_reveal');
    assert.equal(q.verificationStatus, undefined);
  }

  assert.equal(imageCount, 13);
  assert.equal(textOnlyCount, 37);
  assert.deepEqual(Object.fromEntries(tiers), { '200': 28, '400': 15, '600': 7 });
});

test('Jordan Nostalgia asset report matches the replacement bank', () => {
  const report = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'public/assets/jordan_nostalgia/asset_report.json'), 'utf-8'),
  );
  assert.equal(report.category_id, JORDAN_NOSTALGIA_CATEGORY.id);
  assert.equal(report.total, 50);
  assert.equal(report.items.length, 50);
  assert.equal(report.playable_count, 50);
  assert.equal(report.external_image_references, 13);
  assert.equal(report.no_image_required, 37);
  assert.equal(report.needs_manual_asset, 0);
});

test('Jordan Nostalgia deck passes preflight, supports account rotation, and hides answers/sources before REVEAL', () => {
  const deck = buildBoardDeckFromCategories(
    [JORDAN_NOSTALGIA_CATEGORY.id],
    undefined,
    JORDAN_NOSTALGIA_QUESTIONS,
  );
  const preflight = runBoardPreflightCheck({
    deck,
    teams: [
      { name: 'فريق السلط', color: '#E11D48' },
      { name: 'فريق عمّان', color: '#2563EB' },
    ],
    settings: { categoryCount: 1, timerSeconds: 45 },
  });
  assert.equal(preflight.canStart, true, 'Preflight failed: ' + preflight.blockers.join('; '));

  const allIds = JORDAN_NOSTALGIA_QUESTIONS.map((q) => q.id);
  const partial = applyAccountProgressToDeck(deck, {
    [JORDAN_NOSTALGIA_CATEGORY.id]: allIds.slice(0, 6),
  });
  assert.equal(partial.resetCategoryIds.length, 0);
  assert.equal(partial.filteredDeck.questions.length, JORDAN_NOSTALGIA_QUESTIONS.length - 6);

  const exhausted = applyAccountProgressToDeck(deck, {
    [JORDAN_NOSTALGIA_CATEGORY.id]: allIds,
  });
  assert.deepEqual(exhausted.resetCategoryIds, [JORDAN_NOSTALGIA_CATEGORY.id]);
  assert.equal(exhausted.filteredDeck.questions.length, JORDAN_NOSTALGIA_QUESTIONS.length);

  let room = createRoomState({
    roomCode: 'NOS01',
    hostToken: 'host',
    buzzerToken: 'buzz',
    deck,
    teams: [
      { name: 'فريق السلط', color: '#E11D48' },
      { name: 'فريق عمّان', color: '#2563EB' },
    ],
    settings: { categoryCount: 1, timerSeconds: 45, lifelinesEnabled: false },
  });

  const tile = room.boardTiles[0];
  assert.ok(tile);
  const selected = selectBoardTile(room, tile.questionId, 'act-1');
  assert.equal(selected.ok, true);
  room = selected.state;
  if (room.phase === 'LIFELINE_PICK') {
    room = skipLifelinePick(room, 'act-2').state;
  }

  const currentQuestion = JORDAN_NOSTALGIA_QUESTIONS.find((q) => q.id === tile.questionId);
  assert.ok(currentQuestion);
  const projectorPlaying = sanitizeStateForRole(room, 'projector');
  assert.ok(projectorPlaying.activeRound);
  assert.equal(projectorPlaying.activeRound.questionType, currentQuestion.questionType);
  assert.equal(projectorPlaying.activeRound.imageUrl, currentQuestion.imageUrl);
  assert.equal(projectorPlaying.activeRound.answer, undefined);
  assert.equal(projectorPlaying.activeRound.acceptableAnswers, undefined);
  assert.equal(projectorPlaying.activeRound.explanation, undefined);
  assert.equal(projectorPlaying.activeRound.subtopic, undefined);
  assert.equal(projectorPlaying.activeRound.imageSourceUrl, undefined);
  assert.equal(projectorPlaying.activeRound.sourceRef, undefined);

  room = revealAnswer(room, 'act-3').state;
  const projectorReveal = sanitizeStateForRole(room, 'projector');
  assert.ok(projectorReveal.activeRound?.answer && projectorReveal.activeRound.answer.length > 0);
  assert.equal(projectorReveal.activeRound?.imageSourceUrl, currentQuestion.imageSourceUrl);
});
