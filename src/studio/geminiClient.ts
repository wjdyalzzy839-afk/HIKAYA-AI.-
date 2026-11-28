import { GoogleGenAI } from '@google/genai';
import { providerVault } from './providerVault.ts';
import type { AIErrorCategory } from './types.ts';

export function isGeminiConfigured(): boolean {
  return providerVault.getResolvedApiKey('gemini').key.length > 0;
}

export function getGeminiClient(): GoogleGenAI {
  const { key } = providerVault.getResolvedApiKey('gemini');
  if (!key) {
    throw new Error(
      'مفتاح Google Gemini غير مضبوط في الخادم. يرجى إضافته من AI Providers Management أو Settings > Secrets.',
    );
  }

  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function classifyGeminiError(err: unknown): {
  status: number;
  category: AIErrorCategory;
  message: string;
} {
  if (!isGeminiConfigured()) {
    return {
      status: 503,
      category: 'missing_key',
      message: 'مفتاح Google Gemini غير مضبوط أو محذوف.',
    };
  }

  const anyErr = (err && typeof err === 'object' ? err : {}) as {
    status?: unknown;
    code?: string;
    message?: string;
  };
  const rawStatus = Number(anyErr.status);
  const status = Number.isFinite(rawStatus) && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 502;
  const msg = String(anyErr.message || '').toLowerCase();

  if (
    status === 400 && msg.includes('api_key_invalid') ||
    status === 401 ||
    status === 403 ||
    msg.includes('api key not valid') ||
    msg.includes('permission_denied')
  ) {
    return {
      status: status === 403 ? 403 : 401,
      category: 'invalid_key',
      message: 'مفتاح Google Gemini غير صالح أو لا يملك الصلاحية.',
    };
  }
  if (status === 402 || msg.includes('billing') || msg.includes('payment')) {
    return {
      status: 402,
      category: 'billing',
      message: 'مشكلة فوترة أو تفعيل حساب مدفوع في Google Gemini.',
    };
  }
  if (status === 429 || msg.includes('resource_exhausted') || msg.includes('quota')) {
    return {
      status: 429,
      category: 'quota_exceeded',
      message: 'تم تجاوز حصة الاستخدام أو حد الطلبات في Google Gemini.',
    };
  }
  if (
    anyErr.code === 'ETIMEDOUT' ||
    anyErr.code === 'ECONNRESET' ||
    anyErr.code === 'ENOTFOUND' ||
    anyErr.code === 'ECONNREFUSED'
  ) {
    return {
      status: 504,
      category: 'network',
      message: 'انقطع الاتصال الشبكي مع Google Gemini أو انتهت المهلة.',
    };
  }
  if (status === 500 || status === 502 || status === 503 || status === 504) {
    return {
      status,
      category: 'transient',
      message: 'خدمة Google Gemini تواجه خطأ مؤقتاً أو ازدحاماً حالياً.',
    };
  }

  return {
    status,
    category: 'unknown',
    message: anyErr.message || 'تعذر تنفيذ الطلب عبر Google Gemini.',
  };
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
