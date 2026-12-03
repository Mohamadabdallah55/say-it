import { difficultyForPoints } from '../src/game/pdfValidation';
import { JORDAN_NOSTALGIA_CATEGORY } from '../src/game/jordanNostalgia';
import type { PointValue, QuestionType, QuizQuestion } from '../src/game/types';
import dataset from './jordanNostalgiaQuestions.json';

export interface JordanNostalgiaImageMeta {
  url: string | null;
  localFile: string | null;
  status: 'verified_and_licensed' | 'needs_manual_asset' | 'external_reference' | string;
  sourcePage: string | null;
  sourcePublisher?: string | null;
  license?: string | null;
}

export interface JordanNostalgiaQuestionRow {
  id: string;
  question: string;
  answer: string;
  acceptedAnswers: string[];
  points: number;
  questionType: string;
  difficultyReason?: string;
  evidenceUrls: string[];
  image: JordanNostalgiaImageMeta | null;
  rightsStatus: 'verified_for_publication' | 'not_applicable' | 'external_reference_unconfirmed' | string;
  contentStatus: 'approved' | 'needs_manual_asset' | string;
}

interface JordanNostalgiaDataset {
  schemaVersion: string;
  category_id: string;
  title: string;
  locale: string;
  questionCount: number;
  total_source_questions: number;
  verified_playable_count: number;
  needs_manual_asset_count: number;
  levels: Record<string, number>;
  points_distribution_playable: Record<string, number>;
  questions: JordanNostalgiaQuestionRow[];
}

const typedDataset = dataset as JordanNostalgiaDataset;

export const JORDAN_NOSTALGIA_ALL_ROWS: JordanNostalgiaQuestionRow[] = [...typedDataset.questions];

function isPlayableRow(row: JordanNostalgiaQuestionRow): boolean {
  if (row.contentStatus !== 'approved') return false;

  // This replacement bank intentionally mixes text questions with image questions.
  if (!row.image) return row.rightsStatus === 'not_applicable';
  if (!row.image.url || !row.image.sourcePage?.startsWith('https://')) return false;

  if (row.image.status === 'external_reference') {
    // Only accept Wikimedia Commons references supplied with this import.
    try {
      const imageUrl = new URL(row.image.url);
      return row.rightsStatus === 'external_reference_unconfirmed' &&
        (imageUrl.hostname === 'commons.wikimedia.org' || imageUrl.hostname === 'upload.wikimedia.org');
    } catch {
      return false;
    }
  }

  return (
    row.rightsStatus === 'verified_for_publication' &&
    row.image.status === 'verified_and_licensed' &&
    typeof row.image.localFile === 'string' &&
    row.image.localFile.startsWith('/assets/jordan_nostalgia/') &&
    !/wikipedia\.org|wikimedia\.org/i.test(row.image.sourcePage) &&
    !/wikipedia\.org|wikimedia\.org/i.test(row.image.url)
  );
}

function toGameQuestionType(sourceType: string): QuestionType {
  if (sourceType === 'من أنا؟') return 'who_am_i';
  if (sourceType === 'أكمل الاسم أو العنوان الناقص') return 'complete';
  // Direct recall, image identification, and memory-detail questions use the standard answer flow.
  return 'direct_qa';
}

export const JORDAN_NOSTALGIA_QUESTIONS: QuizQuestion[] = JORDAN_NOSTALGIA_ALL_ROWS
  .filter(isPlayableRow)
  .map((row) => {
    const points = (
      row.points === 200 || row.points === 400 || row.points === 600 ? row.points : 400
    ) as PointValue;

    const uniqueAcceptedAnswers = Array.from(
      new Set([row.answer, ...(row.acceptedAnswers ?? [])].map((item) => item.trim()).filter(Boolean)),
    );
    const imageUrl = row.image?.localFile ?? row.image?.url ?? undefined;

    return {
      id: row.id,
      categoryId: JORDAN_NOSTALGIA_CATEGORY.id,
      categoryName: JORDAN_NOSTALGIA_CATEGORY.name,
      questionType: toGameQuestionType(row.questionType),
      difficulty: difficultyForPoints(points),
      points,
      prompt: row.question,
      answer: row.answer,
      acceptableAnswers: uniqueAcceptedAnswers,
      imageUrl,
      imageDisplay: imageUrl ? 'before_reveal' : undefined,
      imageSourceUrl: row.image?.sourcePage ?? undefined,
      subtopic: 'ذكريات جيل 2003–2007',
      sourceRef: row.image?.sourcePage ?? row.evidenceUrls?.[0],
      verificationStatus: row.image?.status === 'verified_and_licensed' ? 'verified' : undefined,
      status: 'approved',
    };
  });
