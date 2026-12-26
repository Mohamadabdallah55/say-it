import { requestLessonJson } from './questionProvider';
import { offlineLessonModel, groqConfigured, groqModel } from './groq';
import type { GenerateContentConfig, GenerateContentParameters } from '@google/genai';
import { formatGeminiError, safeParseJsonResponse } from './geminiHelpers';

export function lessonProvider() {
  if (offlineLessonModel()) return {provider:'ollama',model:offlineLessonModel()};
  return {provider:'groq', model:groqModel()};
}

export function pdfGeminiConfigured(): boolean {
  return groqConfigured() || Boolean(offlineLessonModel());
}

export async function generateStructuredJsonWithFallback<T>(params: {
  contents: GenerateContentParameters['contents'];
  config: GenerateContentConfig;
  contextLabel: string;
  constrainLocalSchema?: boolean;
  localBatch?: import('./localBoard').LocalBatch;
}): Promise<T> {
  try {
    const rawText = await requestLessonJson(params);
    return safeParseJsonResponse<T>(rawText, params.contextLabel);
  } catch (err) {
    // Never log provider credentials or uploaded document content.
    console.warn('[lesson] structured generation failed', lessonProvider().provider);
    throw new Error(formatGeminiError(err));
  }
}
