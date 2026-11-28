import { getEnvConfig } from './envConfig.ts';
import { getGeminiClient, isGeminiConfigured, withRetry } from './geminiClient.ts';
import { formatOpenAIError, isOpenAIConfigured, runOpenAIChat } from './openaiClient.ts';

export type AITaskType = 'analyze' | 'write' | 'rewrite' | 'summarize' | 'generate' | 'chat';
export type AIProviderChoice = 'auto' | 'openai' | 'gemini' | 'both';

export interface UnifiedAIRequest {
  provider?: AIProviderChoice;
  task: AITaskType;
  prompt: string;
  data?: unknown;
  systemInstruction?: string;
}

export interface SingleProviderOutput {
  provider: 'openai' | 'gemini';
  ok: boolean;
  model: string;
  text?: string;
  error?: string;
  statusCode?: number;
  latencyMs: number;
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
}

export interface UnifiedAIResponse {
  task: AITaskType;
  requestedProvider: AIProviderChoice;
  results: SingleProviderOutput[];
}

const TASK_INSTRUCTIONS: Record<AITaskType, string> = {
  analyze:
    'قم بقراءة النص أو البيانات المرفقة وتحليلها بدقة موضوعية، مع استخراج النقاط الأساسية والتناقضات المحتملة باللغة العربية الواضحة.',
  write:
    'اكتب نصاً إبداعياً أو وثائقياً أو سيناريو متماسكاً باللغة العربية الفصحى مع التزام كامل بالبنية المطلوبة.',
  rewrite:
    'أعد صياغة النص المرفق بأسلوب أكثر وضوحاً وسلاسة ودقة لغوية مع الحفاظ التام على المعنى والحقائق.',
  summarize:
    'لخّص النص أو البيانات المرفقة في نقاط مركزة ودقيقة دون إخلال بالحقائق الرئيسية.',
  generate:
    'ولّد محتوى منظماً وأفكاراً عملية قابلة للتنفيذ بناءً على المعطيات المقدمة.',
  chat:
    'أجب على استفسار المستخدم بوضوح ومباشرة وبدقة علمية، واذكر حدود المعرفة عند عدم توفر دليل.',
};

function buildCombinedPrompt(req: UnifiedAIRequest): string {
  const parts = [req.prompt.trim()];
  if (req.data !== undefined && req.data !== null && String(req.data).trim() !== '') {
    const serialized = typeof req.data === 'string' ? req.data : JSON.stringify(req.data, null, 2);
    parts.push(`\n--- البيانات المرفقة ---\n${serialized}`);
  }
  return parts.join('\n');
}

export function resolveProviderChoice(requested: AIProviderChoice = 'auto'): ('openai' | 'gemini')[] {
  if (requested === 'both') return ['openai', 'gemini'];
  if (requested === 'openai') return ['openai'];
  if (requested === 'gemini') return ['gemini'];

  const cfg = getEnvConfig();
  if (cfg.defaultProvider === 'openai' && isOpenAIConfigured()) return ['openai'];
  if (cfg.defaultProvider === 'gemini' && isGeminiConfigured()) return ['gemini'];
  if (isGeminiConfigured()) return ['gemini'];
  if (isOpenAIConfigured()) return ['openai'];
  return ['gemini'];
}

async function executeGemini(req: UnifiedAIRequest): Promise<SingleProviderOutput> {
  const cfg = getEnvConfig();
  const started = Date.now();
  const model = cfg.geminiTextModel;

  if (!isGeminiConfigured()) {
    return {
      provider: 'gemini',
      ok: false,
      model,
      statusCode: 503,
      error: 'مفتاح GEMINI_API_KEY غير مضبوط في بيئة الخادم.',
      latencyMs: Date.now() - started,
    };
  }

  try {
    const ai = getGeminiClient();
    const systemInstruction = req.systemInstruction || TASK_INSTRUCTIONS[req.task];
    const response = await withRetry(() =>
      ai.models.generateContent({
        model,
        contents: buildCombinedPrompt(req),
        config: {
          systemInstruction,
        },
      }),
    );

    return {
      provider: 'gemini',
      ok: true,
      model,
      text: response.text ?? '',
      latencyMs: Date.now() - started,
    };
  } catch (err: unknown) {
    const anyErr = (err && typeof err === 'object' ? err : {}) as {
      status?: unknown;
      code?: string;
      message?: string;
    };
    const rawStatus = Number(anyErr.status);
    let statusCode = Number.isFinite(rawStatus) && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 502;
    let message = anyErr.message || 'تعذر الاتصال بخدمة Google Gemini.';

    if (!isGeminiConfigured()) {
      statusCode = 503;
      message = 'مفتاح GEMINI_API_KEY غير مضبوط في بيئة الخادم.';
    } else if (statusCode === 401 || statusCode === 403) {
      message = 'مفتاح GEMINI_API_KEY غير صالح أو لا يملك صلاحية الوصول إلى النموذج.';
    } else if (statusCode === 429) {
      message = 'تم تجاوز حد الاستخدام أو الحصة المتاحة في خدمة Google Gemini.';
    } else if (
      anyErr.code === 'ETIMEDOUT' ||
      anyErr.code === 'ECONNRESET' ||
      anyErr.code === 'ENOTFOUND'
    ) {
      statusCode = 504;
      message = 'تعذر الاتصال بخادم Google Gemini (انقطاع الشبكة أو انتهاء المهلة).';
    }

    return {
      provider: 'gemini',
      ok: false,
      model,
      statusCode,
      error: message,
      latencyMs: Date.now() - started,
    };
  }
}

async function executeOpenAI(req: UnifiedAIRequest): Promise<SingleProviderOutput> {
  const cfg = getEnvConfig();
  const started = Date.now();
  const model = cfg.openaiModel;

  if (!isOpenAIConfigured()) {
    return {
      provider: 'openai',
      ok: false,
      model,
      statusCode: 503,
      error: 'مفتاح OPENAI_API_KEY غير مضبوط في بيئة الخادم.',
      latencyMs: Date.now() - started,
    };
  }

  try {
    const systemInstruction = req.systemInstruction || TASK_INSTRUCTIONS[req.task];
    const result = await runOpenAIChat({
      prompt: buildCombinedPrompt(req),
      systemInstruction,
      model,
    });

    return {
      provider: 'openai',
      ok: true,
      model: result.model,
      text: result.text,
      usage: result.usage,
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    const formatted = formatOpenAIError(err);
    return {
      provider: 'openai',
      ok: false,
      model,
      statusCode: formatted.status,
      error: formatted.message,
      latencyMs: Date.now() - started,
    };
  }
}

export async function runUnifiedAI(req: UnifiedAIRequest): Promise<UnifiedAIResponse> {
  const requestedProvider = req.provider ?? 'auto';
  const targets = resolveProviderChoice(requestedProvider);

  const results = await Promise.all(
    targets.map((target) => (target === 'openai' ? executeOpenAI(req) : executeGemini(req))),
  );

  return {
    task: req.task,
    requestedProvider,
    results,
  };
}

export async function testProvidersConnection(target: 'openai' | 'gemini' | 'both') {
  const checks: ('openai' | 'gemini')[] =
    target === 'both' ? ['openai', 'gemini'] : [target];

  const results = await Promise.all(
    checks.map((provider) => {
      const req: UnifiedAIRequest = {
        provider,
        task: 'chat',
        prompt: 'أجب بكلمة واحدة فقط: جاهز',
      };
      return provider === 'openai' ? executeOpenAI(req) : executeGemini(req);
    }),
  );

  return {
    testedAt: new Date().toISOString(),
    results,
  };
}
