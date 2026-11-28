import { GoogleGenAI } from '@google/genai';
import { getEnvConfig } from './envConfig.ts';

export function isGeminiConfigured(): boolean {
  return getEnvConfig().geminiApiKey.length > 0;
}

export function getGeminiClient(): GoogleGenAI {
  const { geminiApiKey } = getEnvConfig();
  if (!geminiApiKey) {
    throw new Error(
      'مفتاح GEMINI_API_KEY غير مضبوط في بيئة الخادم. يرجى إعداده في Settings > Secrets.',
    );
  }

  return new GoogleGenAI({
    apiKey: geminiApiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
      }
    }
  }
  throw lastError;
}
