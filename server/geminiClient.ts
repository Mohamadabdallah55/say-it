import { groqConfigured, groqLesson, groqModel } from './groq';
import type { GenerateContentConfig, GenerateContentParameters } from '@google/genai';
import { formatGeminiError, safeParseJsonResponse } from './geminiHelpers';

export function lessonProvider() {
  return {provider:'groq', model:groqModel()};
}

export function pdfGeminiConfigured(): boolean {
  return groqConfigured();
}

export async function generateStructuredJsonWithFallback<T>(params: {
  contents: GenerateContentParameters['contents'];
  config: GenerateContentConfig;
  contextLabel: string;
  constrainLocalSchema?: boolean;
}): Promise<T> {
  try {
    const rawText = await groqLesson(params);
    return safeParseJsonResponse<T>(rawText, params.contextLabel);
  } catch (err) {
    // Never log provider credentials or uploaded document content.
    console.warn('[lesson] structured generation failed', lessonProvider().provider);
    throw new Error(formatGeminiError(err));
  }
}
