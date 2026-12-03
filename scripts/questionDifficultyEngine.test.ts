import test from 'node:test';
import assert from 'node:assert/strict';
import { applyQuestionDifficultyEngine } from '../src/game/questionDifficultyEngine';
import type { QuizQuestion } from '../src/game/types';

function question(overrides: Partial<QuizQuestion> = {}): QuizQuestion {
  return {
    id: 'test-question',
    categoryId: 'cat_general',
    categoryName: 'معلومات عامة',
    difficulty: 'medium',
    points: 400,
    questionType: 'direct_qa',
    prompt: 'سؤال تجريبي واضح لاختبار محرك التصنيف',
    answer: 'إجابة تجريبية',
    status: 'approved',
    ...overrides,
  };
}

test('clear capital recall is reclassified to 200 points', () => {
  const [result] = applyQuestionDifficultyEngine([question({
    categoryId: 'cat_capitals_currencies',
    categoryName: 'العواصم والعملات',
    prompt: 'ما عاصمة فرنسا؟',
    answer: 'باريس',
    points: 600,
    difficulty: 'hard',
  })]);
  assert.equal(result.points, 200);
  assert.equal(result.difficulty, 'easy');
  assert.equal(result.difficultyAudit?.decision, 'auto_reclassified');
});

test('media-dependent categories are never auto-reclassified', () => {
  const [result] = applyQuestionDifficultyEngine([question({
    categoryId: 'cat_visual_memory',
    imageUrl: '/assets/test.png',
    points: 600,
    difficulty: 'hard',
  })]);
  assert.equal(result.points, 600);
  assert.notEqual(result.difficultyAudit?.decision, 'auto_reclassified');
});

test('religious questions are kept for human review', () => {
  const [result] = applyQuestionDifficultyEngine([question({
    categoryId: 'cat_islamic',
    isSensitiveReligious: true,
    prompt: 'كم عدد أركان الإسلام؟',
    answer: 'خمسة',
    points: 600,
    difficulty: 'hard',
  })]);
  assert.equal(result.points, 600);
});

test('duplicate prompts are flagged for review', () => {
  const results = applyQuestionDifficultyEngine([
    question({ id: 'duplicate-a', prompt: 'ما عاصمة فرنسا؟' }),
    question({ id: 'duplicate-b', prompt: 'ما عاصمة فرنسا؟' }),
  ]);
  assert.ok(results.every(item => item.difficultyAudit?.qualityFlags.includes('duplicate_prompt_candidate')));
});

test('engine does not mutate input and is idempotent', () => {
  const original = question({ categoryId: 'cat_capitals_currencies', prompt: 'ما عاصمة فرنسا؟', answer: 'باريس' });
  const first = applyQuestionDifficultyEngine([original])[0];
  const second = applyQuestionDifficultyEngine([first])[0];
  assert.equal(original.points, 400);
  assert.deepEqual(second.difficultyAudit, first.difficultyAudit);
});
