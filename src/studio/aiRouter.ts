import crypto from 'node:crypto';
import { classifyGeminiError, getGeminiClient } from './geminiClient.ts';
import { classifyOpenAIError, runOpenAIChat } from './openaiClient.ts';
import { providerVault, ProviderVaultManager } from './providerVault.ts';
import type {
  AIErrorCategory,
  ManagedProviderId,
  PausedTaskRecord,
  ProviderQuotaInfo,
} from './types.ts';

export type AITaskType =
  | 'analyze'
  | 'write'
  | 'rewrite'
  | 'summarize'
  | 'generate'
  | 'review'
  | 'code'
  | 'chat';

export type AIProviderChoice = 'auto' | ManagedProviderId | 'both';

export interface UnifiedAIRequest {
  provider?: AIProviderChoice;
  task: AITaskType;
  prompt: string;
  data?: unknown;
  systemInstruction?: string;
  jsonMode?: boolean;
  stage?: string;
  projectId?: string;
  episodeId?: string;
  budgetConfig?: import('./types.ts').ProjectBudgetConfig;
  allowOverBudget?: boolean;
  idempotencyKey?: string;
  allowFailover?: boolean;
}

export interface SingleProviderOutput {
  provider: ManagedProviderId;
  ok: boolean;
  model: string;
  text?: string;
  error?: string;
  errorCategory?: AIErrorCategory;
  statusCode?: number;
  latencyMs: number;
  quotaInfo?: ProviderQuotaInfo | null;
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
}

export interface UnifiedAIResponse {
  task: AITaskType;
  requestedProvider: AIProviderChoice;
  usedProvider?: ManagedProviderId | 'none';
  failoverUsed?: boolean;
  pausedTask?: PausedTaskRecord;
  deduplicated?: boolean;
  results: SingleProviderOutput[];
}

export type ProviderExecutorFn = (
  provider: ManagedProviderId,
  req: UnifiedAIRequest,
  model: string,
) => Promise<SingleProviderOutput>;

const TASK_INSTRUCTIONS: Record<AITaskType, string> = {
  analyze:
    'قم بقراءة النص أو البيانات أو الملفات المرفقة وتحليلها بدقة موضوعية باللغة العربية الواضحة، مع تحديد النقاط الأساسية والتناقضات المحتملة.',
  write:
    'اكتب نصاً إبداعياً أو سيناريو أو محتوى متماسكاً باللغة العربية الفصحى مع التزام كامل بالبنية المطلوبة.',
  rewrite:
    'أعد صياغة النص المرفق بأسلوب أكثر وضوحاً وسلاسة ودقة لغوية مع الحفاظ التام على المعنى والحقائق.',
  summarize:
    'لخّص النص أو البيانات المرفقة في نقاط مركزة ودقيقة دون إخلال بالحقائق الرئيسية.',
  generate:
    'ولّد محتوى منظماً وأفكاراً عملية قابلة للتنفيذ بناءً على المعطيات المقدمة.',
  review:
    'راجع المخرجات المرفقة وحدد أوجه الخلل أو التناقض ثم قدّم نسخة محسّنة وأكثر إحكاماً.',
  code:
    'اكتب أو راجع الكود البرمجي بدقة هندسية عالية مع مراعاة الأمان وقابلية الصيانة.',
  chat:
    'أجب على استفسار المستخدم بوضوح ومباشرة وبدقة علمية، واذكر حدود المعرفة عند عدم توفر دليل.',
};

// Idempotency store to prevent duplicate paid API calls from repeated clicks/retries
const IDEMPOTENCY_TTL_MS = 5 * 60 * 1000;
const completedIdempotencyCache = new Map<
  string,
  { expiresAt: number; response: UnifiedAIResponse }
>();
const inFlightRequests = new Map<string, Promise<UnifiedAIResponse>>();

function buildCombinedPrompt(req: UnifiedAIRequest): string {
  const parts = [req.prompt.trim()];
  if (req.data !== undefined && req.data !== null && String(req.data).trim() !== '') {
    const serialized = typeof req.data === 'string' ? req.data : JSON.stringify(req.data, null, 2);
    parts.push(`\n--- البيانات / الملفات المرفقة ---\n${serialized}`);
  }
  return parts.join('\n');
}

function makeDefaultIdempotencyKey(req: UnifiedAIRequest): string {
  if (req.idempotencyKey?.trim()) return req.idempotencyKey.trim();
  const digest = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        provider: req.provider ?? 'auto',
        task: req.task,
        prompt: req.prompt.trim(),
        data: req.data ?? null,
        stage: req.stage ?? null,
      }),
    )
    .digest('hex')
    .slice(0, 20);
  return `req-${digest}`;
}

function cleanJsonFences(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

export async function defaultExecuteProvider(
  provider: ManagedProviderId,
  req: UnifiedAIRequest,
  model: string,
): Promise<SingleProviderOutput> {
  const started = Date.now();
  const systemInstruction = req.systemInstruction || TASK_INSTRUCTIONS[req.task];
  const prompt = buildCombinedPrompt(req);

  if (provider === 'gemini') {
    const summary = providerVault.getProviderSummary('gemini');
    if (!summary.configured) {
      return {
        provider: 'gemini',
        ok: false,
        model,
        statusCode: 503,
        errorCategory: 'missing_key',
        error: 'مفتاح Google Gemini غير مضبوط.',
        latencyMs: Date.now() - started,
      };
    }
    try {
      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction,
          ...(req.jsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      });
      const rawText = response.text ?? '';
      return {
        provider: 'gemini',
        ok: true,
        model,
        text: req.jsonMode ? cleanJsonFences(rawText) : rawText,
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      const classified = classifyGeminiError(err);
      return {
        provider: 'gemini',
        ok: false,
        model,
        statusCode: classified.status,
        errorCategory: classified.category,
        error: classified.message,
        latencyMs: Date.now() - started,
      };
    }
  }

  // OpenAI ChatGPT
  const summary = providerVault.getProviderSummary('openai');
  if (!summary.configured) {
    return {
      provider: 'openai',
      ok: false,
      model,
      statusCode: 503,
      errorCategory: 'missing_key',
      error: 'مفتاح OpenAI ChatGPT غير مضبوط.',
      latencyMs: Date.now() - started,
    };
  }
  try {
    const res = await runOpenAIChat({
      prompt,
      systemInstruction,
      model,
      jsonMode: req.jsonMode,
    });
    return {
      provider: 'openai',
      ok: true,
      model: res.model,
      text: req.jsonMode ? cleanJsonFences(res.text) : res.text,
      quotaInfo: res.quotaInfo,
      usage: res.usage,
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    const classified = classifyOpenAIError(err);
    return {
      provider: 'openai',
      ok: false,
      model,
      statusCode: classified.status,
      errorCategory: classified.category,
      error: classified.message,
      latencyMs: Date.now() - started,
    };
  }
}

export function buildProviderCandidateOrder(
  requested: AIProviderChoice = 'auto',
  vault: ProviderVaultManager = providerVault,
): ManagedProviderId[] {
  const priority = vault.getPrioritySettings();
  const baseOrder: ManagedProviderId[] = [];
  for (const id of [
    priority.primaryProvider,
    priority.fallbackProvider,
    'gemini',
    'openai',
  ] as ManagedProviderId[]) {
    if (!baseOrder.includes(id)) baseOrder.push(id);
  }

  if (requested === 'gemini' || requested === 'openai') {
    if (!priority.autoFailoverEnabled) {
      return [requested];
    }
    return [requested, ...baseOrder.filter((p) => p !== requested)];
  }

  // Optimization hint when auto-routing: prefer enabled+configured first while preserving primary priority
  const active = baseOrder.filter((id) => {
    const s = vault.getProviderSummary(id);
    return s.enabled && s.configured;
  });
  return active.length > 0 ? active : baseOrder;
}

export function resolveProviderChoice(requested: AIProviderChoice = 'auto'): ManagedProviderId[] {
  if (requested === 'both') {
    return ['gemini', 'openai'];
  }
  return buildProviderCandidateOrder(requested);
}

export async function runMultiProviderWithFailover(
  req: UnifiedAIRequest,
  options?: {
    vault?: ProviderVaultManager;
    executor?: ProviderExecutorFn;
    bypassIdempotency?: boolean;
  },
): Promise<UnifiedAIResponse> {
  const vault = options?.vault ?? providerVault;
  const executor = options?.executor ?? defaultExecuteProvider;
  const requestedProvider = req.provider ?? 'auto';
  const idempotencyKey = makeDefaultIdempotencyKey(req);

  // Deduplicate exact repeat requests while active or recently completed
  if (!options?.bypassIdempotency && requestedProvider !== 'both') {
    const cached = completedIdempotencyCache.get(idempotencyKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.response, deduplicated: true };
    }
    const pending = inFlightRequests.get(idempotencyKey);
    if (pending) {
      return pending;
    }
  }

  const executeFlow = async (): Promise<UnifiedAIResponse> => {
    if (req.projectId && req.budgetConfig && !req.allowOverBudget) {
      const budgetStatus = vault.checkProjectBudget(req.projectId, req.budgetConfig);
      if (budgetStatus.blocked) {
        const primary = vault.getPrioritySettings().primaryProvider;
        const msg = `تم الوصول إلى سقف الميزانية للمشروع ($${budgetStatus.spentUsd} / $${budgetStatus.maxUsd}). يمكنك رفع الحد أو السماح بالتجاوز من إدارة المزودين.`;
        return {
          task: req.task,
          requestedProvider,
          usedProvider: 'none',
          failoverUsed: false,
          results: [
            {
              provider: primary,
              ok: false,
              model: vault.getProviderSummary(primary).selectedModel,
              statusCode: 402,
              errorCategory: 'budget_exceeded',
              error: msg,
              latencyMs: 0,
            },
          ],
        };
      }
    }

    // Compare-both mode executes Gemini and OpenAI side-by-side
    if (requestedProvider === 'both') {
      const targets: ManagedProviderId[] = ['gemini', 'openai'];
      const results = await Promise.all(
        targets.map(async (pid) => {
          const summary = vault.getProviderSummary(pid);
          if (!summary.enabled) {
            return {
              provider: pid,
              ok: false,
              model: summary.selectedModel,
              statusCode: 503,
              errorCategory: 'missing_key' as AIErrorCategory,
              error: `المزود ${summary.displayName} معطّل من الإعدادات.`,
              latencyMs: 0,
            };
          }
          const res = await executor(pid, req, summary.selectedModel);
          vault.recordAttemptOutcome(pid, {
            ok: res.ok,
            errorCategory: res.errorCategory,
            errorMessage: res.error,
            quotaInfo: res.quotaInfo,
          });
          vault.recordUsageEvent({
            provider: pid,
            operation: 'text',
            model: res.model,
            projectId: req.projectId,
            episodeId: req.episodeId,
            success: res.ok,
            promptTokens: res.usage?.promptTokens,
            completionTokens: res.usage?.completionTokens,
          });
          return res;
        }),
      );
      const firstOk = results.find((r) => r.ok);
      return {
        task: req.task,
        requestedProvider,
        usedProvider: firstOk?.provider ?? 'none',
        failoverUsed: false,
        results,
      };
    }

    const priority = vault.getPrioritySettings();
    const allowFailover = req.allowFailover !== false && priority.autoFailoverEnabled;
    const rawOrder = buildProviderCandidateOrder(requestedProvider, vault);
    const candidates = allowFailover ? rawOrder : [rawOrder[0]];

    const attempts: SingleProviderOutput[] = [];
    let primaryTried: ManagedProviderId | null = null;

    for (const pid of candidates) {
      const summary = vault.getProviderSummary(pid);

      if (!summary.enabled) {
        attempts.push({
          provider: pid,
          ok: false,
          model: summary.selectedModel,
          statusCode: 503,
          errorCategory: 'missing_key',
          error: `تم تخطي ${summary.displayName} لأنه معطّل حالياً.`,
          latencyMs: 0,
        });
        continue;
      }

      if (!summary.configured && options?.executor === undefined) {
        attempts.push({
          provider: pid,
          ok: false,
          model: summary.selectedModel,
          statusCode: 503,
          errorCategory: 'missing_key',
          error: `مفتاح ${summary.displayName} غير مضبوط.`,
          latencyMs: 0,
        });
        continue;
      }

      if (!primaryTried) primaryTried = pid;

      const maxAttempts = 1 + Math.max(0, priority.maxTransientRetries);
      let finalResult: SingleProviderOutput | null = null;

      for (let tryNum = 1; tryNum <= maxAttempts; tryNum += 1) {
        const out = await executor(pid, req, summary.selectedModel);
        finalResult = out;
        vault.recordAttemptOutcome(pid, {
          ok: out.ok,
          errorCategory: out.errorCategory,
          errorMessage: out.error,
          quotaInfo: out.quotaInfo,
        });
        vault.recordUsageEvent({
          provider: pid,
          operation: 'text',
          model: out.model,
          projectId: req.projectId,
          episodeId: req.episodeId,
          success: out.ok,
          promptTokens: out.usage?.promptTokens,
          completionTokens: out.usage?.completionTokens,
        });

        if (out.ok) break;
        // Never blindly retry invalid_key, billing, or quota_exceeded — fail over immediately!
        const retryable = out.errorCategory === 'transient' || out.errorCategory === 'network';
        if (!retryable || tryNum >= maxAttempts) {
          break;
        }
        await new Promise((r) => setTimeout(r, 250 * tryNum));
      }

      if (finalResult) {
        attempts.push(finalResult);
        if (finalResult.ok) {
          const failoverUsed = primaryTried !== null && pid !== primaryTried;
          vault.addAuditLog({
            task: req.task,
            stage: req.stage,
            requestedProvider,
            usedProvider: pid,
            model: finalResult.model,
            failoverUsed,
            attemptsCount: attempts.length,
            success: true,
            message: failoverUsed
              ? `نجح التنفيذ عبر التحويل التلقائي إلى ${pid}`
              : `نجح التنفيذ عبر المزود الأساسي ${pid}`,
            latencyMs: finalResult.latencyMs,
            idempotencyKey,
          });

          const response: UnifiedAIResponse = {
            task: req.task,
            requestedProvider,
            usedProvider: pid,
            failoverUsed,
            results: attempts,
          };
          if (!options?.bypassIdempotency) {
            completedIdempotencyCache.set(idempotencyKey, {
              expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
              response,
            });
          }
          return response;
        }
      }
    }

    // All eligible providers failed or none configured -> save resumable paused task!
    const lastFailure = attempts[attempts.length - 1];
    const pausedRecord: PausedTaskRecord = {
      id: `paused-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      idempotencyKey,
      task: req.task,
      prompt: req.prompt,
      data: req.data,
      systemInstruction: req.systemInstruction,
      preferredProvider: requestedProvider,
      pauseReason: lastFailure?.error || 'جميع مزودي الذكاء الاصطناعي غير متاحين حالياً.',
      errorCategory: lastFailure?.errorCategory || 'missing_key',
      attempts: attempts.map((a) => ({
        provider: a.provider,
        model: a.model,
        errorCategory: a.errorCategory || 'unknown',
        error: a.error || 'فشل غير معروف',
      })),
      status: 'paused',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    vault.savePausedTask(pausedRecord);

    vault.addAuditLog({
      task: req.task,
      stage: req.stage,
      requestedProvider,
      usedProvider: 'none',
      model: lastFailure?.model ?? 'none',
      failoverUsed: attempts.length > 1,
      attemptsCount: attempts.length,
      success: false,
      errorCategory: pausedRecord.errorCategory,
      message: `تم إيقاف المهمة مؤقتاً (${pausedRecord.id}): ${pausedRecord.pauseReason}`,
      latencyMs: attempts.reduce((acc, a) => acc + a.latencyMs, 0),
      idempotencyKey,
    });

    return {
      task: req.task,
      requestedProvider,
      usedProvider: 'none',
      failoverUsed: attempts.length > 1,
      pausedTask: pausedRecord,
      results: attempts,
    };
  };

  if (!options?.bypassIdempotency && requestedProvider !== 'both') {
    const promise = executeFlow().finally(() => {
      inFlightRequests.delete(idempotencyKey);
    });
    inFlightRequests.set(idempotencyKey, promise);
    return promise;
  }

  return executeFlow();
}

export async function resumePausedTask(
  pausedTaskId: string,
  options?: {
    vault?: ProviderVaultManager;
    executor?: ProviderExecutorFn;
  },
): Promise<UnifiedAIResponse> {
  const vault = options?.vault ?? providerVault;
  const paused = vault.getPausedTask(pausedTaskId);
  if (!paused) {
    throw new Error('المهمة المتوقفة غير موجودة.');
  }

  const res = await runMultiProviderWithFailover(
    {
      provider: paused.preferredProvider as AIProviderChoice,
      task: paused.task as AITaskType,
      prompt: paused.prompt,
      data: paused.data,
      systemInstruction: paused.systemInstruction,
      idempotencyKey: `${paused.idempotencyKey}-resume-${Date.now()}`,
    },
    {
      vault,
      executor: options?.executor,
      bypassIdempotency: true,
    },
  );

  if (res.usedProvider && res.usedProvider !== 'none') {
    vault.markPausedTaskResumed(paused.id);
  }
  return res;
}

// Backward-compatible wrapper used by existing /api/ai/run and /api/ai/* routes
export async function runUnifiedAI(req: UnifiedAIRequest): Promise<UnifiedAIResponse> {
  return runMultiProviderWithFailover(req);
}

export async function testProviderConnection(
  target: ManagedProviderId | 'both',
): Promise<{ testedAt: string; results: SingleProviderOutput[] }> {
  const checks: ManagedProviderId[] = target === 'both' ? ['gemini', 'openai'] : [target];

  const results = await Promise.all(
    checks.map(async (provider) => {
      const summary = providerVault.getProviderSummary(provider);
      const out = await defaultExecuteProvider(
        provider,
        {
          provider,
          task: 'chat',
          prompt: 'أجب بكلمة واحدة فقط: جاهز',
          allowFailover: false,
        },
        summary.selectedModel,
      );
      providerVault.recordAttemptOutcome(provider, {
        ok: out.ok,
        errorCategory: out.errorCategory,
        errorMessage: out.error,
        quotaInfo: out.quotaInfo,
      });
      return out;
    }),
  );

  return {
    testedAt: new Date().toISOString(),
    results,
  };
}

export async function testProvidersConnection(target: ManagedProviderId | 'both') {
  return testProviderConnection(target);
}
