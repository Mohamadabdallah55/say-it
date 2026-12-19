import { groqConfigured, groqLesson, groqModel } from './groq';
import { nvidiaConfigured, nvidiaLesson, nvidiaModel } from './nvidia';
import { usePaidPdfBridge, paidPdfBridgeConfigured, paidPdfBridge } from './paidPdfBridge';
import {
  GoogleGenAI,
  ThinkingLevel,
  type GenerateContentConfig,
  type GenerateContentParameters,
} from '@google/genai';
import {
  formatGeminiError,
  isModelNotFoundError,
  isNonRetryableGeminiError,
  isQuotaError,
  isServiceUnavailableError,
  isUnsupportedThinkingError,
  safeParseJsonResponse,
} from './geminiHelpers';
// Keep the existing providers available for installations without NVIDIA.
// Direct provider calls avoid relaying large PDF/image payloads through a game server.
export const PRIMARY_GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
export const FALLBACK_GEMINI_MODELS = ['gemini-3.1-flash-lite', 'gemini-2.5-flash'];

export function lessonProvider() {
  return {provider:'groq', model:groqModel()};
}

export function pdfGeminiConfigured(): boolean {
  return groqConfigured();
}

export function adaptConfigForModel(
  model: string,
  config: GenerateContentConfig,
): GenerateContentConfig {
  if (!config.thinkingConfig) return config;

  const isGemini3Or4 = model.startsWith('gemini-3') || model.startsWith('gemini-4');
  if (!isGemini3Or4) {
    const { thinkingConfig: _removed, ...rest } = config;
    return rest;
  }

  // ThinkingLevel.MINIMAL is supported on gemini-3.1-flash-lite, not on gemini-4-* (400 error).
  if (
    model.startsWith('gemini-4') &&
    config.thinkingConfig.thinkingLevel === ThinkingLevel.MINIMAL
  ) {
    return {
      ...config,
      thinkingConfig: {
        ...config.thinkingConfig,
        thinkingLevel: ThinkingLevel.LOW,
      },
    };
  }

  return config;
}

export function createAiClient(apiVersion: 'v1beta' | 'v1' = 'v1beta'): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || !pdfGeminiConfigured()) {
    throw new Error('مفتاح Gemini API غير مهيأ على الخادم (GEMINI_API_KEY).');
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion,
    httpOptions: {
      timeout: 120000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetries<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (isNonRetryableGeminiError(err) || isUnsupportedThinkingError(err)) throw err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 650 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

async function callGeminiRemoteOnly(params: {
  contents: GenerateContentParameters['contents'];
  config: GenerateContentConfig;
}): Promise<string | undefined> {
  if (!groqConfigured()) throw new Error('Groq: مفتاح GROQ_API_KEY غير مهيأ على الخادم.');
  return groqLesson(params);
}

// Legacy function names are retained so the existing PDF pipeline and callers remain compatible.
// There is no local-model probe, request, or fallback in the runtime path.
export async function callGeminiContentWithFallback(params: {
  contents: GenerateContentParameters['contents'];
  config: GenerateContentConfig;
  fastLocalReply?: boolean;
}): Promise<string | undefined> {
  return callGeminiRemoteOnly(params);
}

export async function generateStructuredJsonWithFallback<T>(params: {
  contents: GenerateContentParameters['contents'];
  config: GenerateContentConfig;
  contextLabel: string;
  constrainLocalSchema?: boolean;
}): Promise<T> {
  try {
    const rawText = await callGeminiRemoteOnly(params);
    return safeParseJsonResponse<T>(rawText, params.contextLabel);
  } catch (err) {
    // Never log provider credentials or uploaded document content.
    console.warn('[lesson] structured generation failed', lessonProvider().provider);
    if (isQuotaError(err)) throw err;
    throw new Error(formatGeminiError(err));
  }
}
