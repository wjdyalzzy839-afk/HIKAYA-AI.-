import OpenAI from 'openai';
import { getEnvConfig } from './envConfig.ts';
import { providerVault } from './providerVault.ts';
import type { AIErrorCategory, ProviderQuotaInfo } from './types.ts';

export function isOpenAIConfigured(): boolean {
  return providerVault.getResolvedApiKey('openai').key.length > 0;
}

export function getOpenAIClient(): OpenAI {
  const cfg = getEnvConfig();
  const { key } = providerVault.getResolvedApiKey('openai');
  if (!key) {
    throw new Error(
      'مفتاح OpenAI ChatGPT غير مضبوط في الخادم. يرجى إضافته من AI Providers Management أو Settings > Secrets.',
    );
  }

  return new OpenAI({
    apiKey: key,
    baseURL: cfg.openaiBaseUrl,
    timeout: 30_000,
    maxRetries: 0, // Retries & failover managed safely by AUTOMATIC PROVIDER FAILOVER
  });
}

export function classifyOpenAIError(err: unknown): {
  status: number;
  category: AIErrorCategory;
  message: string;
} {
  if (!isOpenAIConfigured()) {
    return {
      status: 503,
      category: 'missing_key',
      message: 'مفتاح OPENAI_API_KEY غير مضبوط في بيئة الخادم.',
    };
  }

  if (err && typeof err === 'object') {
    const anyErr = err as { status?: number; code?: string; message?: string };
    const status = Number(anyErr.status ?? 502);
    const code = String(anyErr.code || '').toLowerCase();
    const msg = String(anyErr.message || '').toLowerCase();

    if (status === 401 || status === 403 || code === 'invalid_api_key') {
      return {
        status: status === 403 ? 403 : 401,
        category: 'invalid_key',
        message: 'مفتاح OPENAI_API_KEY غير صالح أو منتهي الصلاحية.',
      };
    }
    if (
      status === 402 ||
      code === 'insufficient_quota' ||
      code === 'billing_hard_limit_reached' ||
      msg.includes('exceeded your current quota') ||
      msg.includes('billing')
    ) {
      return {
        status: status === 429 ? 429 : 402,
        category: 'billing',
        message: 'انتهى الرصيد أو توجد مشكلة فوترة في حساب OpenAI.',
      };
    }
    if (status === 429 || code === 'rate_limit_exceeded') {
      return {
        status: 429,
        category: 'quota_exceeded',
        message: 'تم تجاوز حد الطلبات أو الحصة المتاحة في حساب OpenAI.',
      };
    }
    if (
      code === 'etimedout' ||
      code === 'econnreset' ||
      code === 'enotfound' ||
      code === 'econnrefused'
    ) {
      return {
        status: 504,
        category: 'network',
        message: 'تعذر الاتصال بخادم OpenAI (انقطاع الشبكة أو انتهاء المهلة).',
      };
    }
    if (status === 500 || status === 502 || status === 503) {
      return {
        status,
        category: 'transient',
        message: 'خدمة OpenAI تواجه خطأ مؤقتاً أو ضغطاً حالياً.',
      };
    }
    return {
      status: Number.isFinite(status) && status >= 400 && status < 600 ? status : 502,
      category: 'unknown',
      message: anyErr.message || 'حدث خطأ أثناء الاتصال بخدمة OpenAI.',
    };
  }
  return { status: 502, category: 'unknown', message: 'حدث خطأ غير متوقع في خدمة OpenAI.' };
}

// Preserved backward-compatible helper name
export function formatOpenAIError(err: unknown): { status: number; message: string } {
  const classified = classifyOpenAIError(err);
  return { status: classified.status, message: classified.message };
}

function extractOpenAIQuota(headers?: Headers | null): ProviderQuotaInfo | null {
  if (!headers) return null;
  const requestsRemaining = headers.get('x-ratelimit-remaining-requests') ?? undefined;
  const requestsLimit = headers.get('x-ratelimit-limit-requests') ?? undefined;
  const tokensRemaining = headers.get('x-ratelimit-remaining-tokens') ?? undefined;
  const tokensLimit = headers.get('x-ratelimit-limit-tokens') ?? undefined;
  const resetAt = headers.get('x-ratelimit-reset-requests') ?? undefined;
  if (!requestsRemaining && !requestsLimit && !tokensRemaining && !tokensLimit) {
    return null;
  }
  return {
    requestsRemaining,
    requestsLimit,
    tokensRemaining,
    tokensLimit,
    resetAt,
  };
}

export async function runOpenAIChat(options: {
  prompt: string;
  systemInstruction?: string;
  jsonMode?: boolean;
  model?: string;
}): Promise<{
  text: string;
  model: string;
  quotaInfo: ProviderQuotaInfo | null;
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
}> {
  const client = getOpenAIClient();
  const model = options.model || providerVault.getProviderSummary('openai').selectedModel;

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];
  if (options.systemInstruction) {
    messages.push({ role: 'system', content: options.systemInstruction });
  }
  messages.push({ role: 'user', content: options.prompt });

  const { data: completion, response } = await client.chat.completions
    .create({
      model,
      messages,
      ...(options.jsonMode ? { response_format: { type: 'json_object' } } : {}),
    })
    .withResponse();

  const text = completion.choices?.[0]?.message?.content ?? '';
  return {
    text,
    model: completion.model || model,
    quotaInfo: extractOpenAIQuota(response.headers),
    usage: completion.usage
      ? {
          promptTokens: completion.usage.prompt_tokens,
          completionTokens: completion.usage.completion_tokens,
          totalTokens: completion.usage.total_tokens,
        }
      : undefined,
  };
}
