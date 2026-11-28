import OpenAI from 'openai';
import { getEnvConfig } from './envConfig.ts';

export function isOpenAIConfigured(): boolean {
  return getEnvConfig().openaiApiKey.length > 0;
}

export function getOpenAIClient(): OpenAI {
  const cfg = getEnvConfig();
  if (!cfg.openaiApiKey) {
    throw new Error(
      'مفتاح OPENAI_API_KEY غير مضبوط في بيئة الخادم. يرجى إضافته في Settings > Secrets.',
    );
  }

  return new OpenAI({
    apiKey: cfg.openaiApiKey,
    baseURL: cfg.openaiBaseUrl,
    timeout: 30_000,
    maxRetries: 2,
  });
}

export function formatOpenAIError(err: unknown): { status: number; message: string } {
  if (err && typeof err === 'object') {
    const anyErr = err as { status?: number; code?: string; message?: string };
    const status = Number(anyErr.status ?? 502);
    if (!isOpenAIConfigured()) {
      return {
        status: 503,
        message: 'مفتاح OPENAI_API_KEY غير مضبوط في بيئة الخادم.',
      };
    }
    if (status === 401 || anyErr.code === 'invalid_api_key') {
      return {
        status: 401,
        message: 'مفتاح OPENAI_API_KEY غير صالح أو منتهي الصلاحية.',
      };
    }
    if (status === 429 || anyErr.code === 'rate_limit_exceeded' || anyErr.code === 'insufficient_quota') {
      return {
        status: 429,
        message: 'تم تجاوز حد الاستخدام أو الحصة المتاحة في حساب OpenAI.',
      };
    }
    if (anyErr.code === 'ETIMEDOUT' || anyErr.code === 'ECONNRESET' || anyErr.code === 'ENOTFOUND') {
      return {
        status: 504,
        message: 'تعذر الاتصال بخادم OpenAI (انقطاع الشبكة أو انتهاء المهلة).',
      };
    }
    return {
      status: status >= 400 && status < 600 ? status : 502,
      message: anyErr.message || 'حدث خطأ أثناء الاتصال بخدمة OpenAI.',
    };
  }
  return { status: 502, message: 'حدث خطأ غير متوقع في خدمة OpenAI.' };
}

export async function runOpenAIChat(options: {
  prompt: string;
  systemInstruction?: string;
  jsonMode?: boolean;
  model?: string;
}): Promise<{
  text: string;
  model: string;
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
}> {
  const client = getOpenAIClient();
  const model = options.model || getEnvConfig().openaiModel;

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];
  if (options.systemInstruction) {
    messages.push({ role: 'system', content: options.systemInstruction });
  }
  messages.push({ role: 'user', content: options.prompt });

  const completion = await client.chat.completions.create({
    model,
    messages,
    ...(options.jsonMode ? { response_format: { type: 'json_object' } } : {}),
  });

  const text = completion.choices?.[0]?.message?.content ?? '';
  return {
    text,
    model: completion.model || model,
    usage: completion.usage
      ? {
          promptTokens: completion.usage.prompt_tokens,
          completionTokens: completion.usage.completion_tokens,
          totalTokens: completion.usage.total_tokens,
        }
      : undefined,
  };
}
