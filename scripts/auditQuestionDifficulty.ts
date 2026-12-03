import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CURATED_QUESTIONS } from '../src/game/starterDecks';
import { applyQuestionDifficultyEngine } from '../src/game/questionDifficultyEngine';
import { OFFICIAL_CATEGORIES } from '../server/officialRemoteBanks';
import { SERVER_CURATED_QUESTIONS } from '../server/curatedQuestionBanks';
import type { QuizQuestion } from '../src/game/types';

const categoryIds = new Set(OFFICIAL_CATEGORIES.map(category => category.id));
const unique = new Map<string, QuizQuestion>();
for (const question of [...CURATED_QUESTIONS, ...SERVER_CURATED_QUESTIONS]) {
  if (categoryIds.has(question.categoryId) && question.status === 'approved') unique.set(question.id, question);
}
const source = [...unique.values()];
const assessed = applyQuestionDifficultyEngine(source, { autoApply: false });
const questions = assessed.map(question => ({
  id: question.id,
  categoryId: question.categoryId,
  categoryName: question.categoryName,
  prompt: question.prompt,
  answer: question.answer,
  currentPoints: question.points,
  suggestedPoints: question.difficultyAudit?.suggestedPoints,
  score: question.difficultyAudit?.score,
  confidence: question.difficultyAudit?.confidence,
  decision: question.difficultyAudit?.decision,
  reasons: question.difficultyAudit?.reasons,
  qualityFlags: question.difficultyAudit?.qualityFlags,
}));
const categories = OFFICIAL_CATEGORIES.map(category => {
  const rows = questions.filter(question => question.categoryId === category.id);
  return {
    id: category.id, name: category.name, total: rows.length,
    current: Object.fromEntries([200,400,600].map(tier => [tier, rows.filter(row => row.currentPoints === tier).length])),
    suggested: Object.fromEntries([200,400,600].map(tier => [tier, rows.filter(row => row.suggestedPoints === tier).length])),
    wouldReclassify: rows.filter(row => row.decision === 'would_reclassify').length,
    needsReview: rows.filter(row => row.decision === 'needs_review').length,
    unchanged: rows.filter(row => row.decision === 'kept').length,
  };
});
const report = {
  engineVersion: '1.0.0',
  generatedAt: new Date().toISOString(),
  sourceDigest: createHash('sha256').update(source.map(question => question.id + question.prompt + question.answer).join('\n')).digest('hex'),
  scope: 'Read-only heuristic assessment. It does not verify factual correctness or inspect media. Original question banks are untouched.',
  totalCategories: OFFICIAL_CATEGORIES.length,
  totalQuestions: source.length,
  wouldReclassify: questions.filter(question => question.decision === 'would_reclassify').length,
  needsReview: questions.filter(question => question.decision === 'needs_review').length,
  unchanged: questions.filter(question => question.decision === 'kept').length,
  categories, questions,
};
const output = process.argv[2] || '/tmp/say-it-difficulty-audit';
mkdirSync(output, { recursive: true });
writeFileSync(join(output, 'difficulty-audit.json'), JSON.stringify(report, null, 2) + '\n');
writeFileSync(join(output, 'difficulty-candidates.jsonl'), questions.filter(question => question.decision !== 'kept').map(question => JSON.stringify(question)).join('\n') + '\n');
writeFileSync(join(output, 'difficulty-summary.md'), [
  '# Say It difficulty audit', '',
  'Questions: ' + report.totalQuestions,
  'Categories: ' + report.totalCategories,
  'Would reclassify: ' + report.wouldReclassify,
  'Needs review: ' + report.needsReview,
  'Unchanged: ' + report.unchanged, '',
  '| Category | Total | Reclassify | Review | Unchanged |',
  '|---|---:|---:|---:|---:|',
  ...categories.map(category => '| ' + category.name + ' | ' + category.total + ' | ' + category.wouldReclassify + ' | ' + category.needsReview + ' | ' + category.unchanged + ' |'),
  '', 'Heuristic estimates only; no measured accuracy claim.',
].join('\n') + '\n');
console.log(JSON.stringify({ totalQuestions: report.totalQuestions, totalCategories: report.totalCategories, wouldReclassify: report.wouldReclassify, needsReview: report.needsReview, unchanged: report.unchanged }, null, 2));
