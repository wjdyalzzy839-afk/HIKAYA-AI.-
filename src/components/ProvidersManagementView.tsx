import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Download,
  KeyRound,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  AnimeProject,
  FailoverPrioritySettings,
  ManagedProviderId,
  ManagedProviderSummary,
  OptimizationPriorityMode,
  PausedTaskRecord,
  PipelineRunState,
  ProviderAuditLogEntry,
} from '../studio/types.ts';

interface ProvidersManagementViewProps {
  activeProject: AnimeProject;
  onChanged?: () => Promise<void>;
  onRefreshProject?: (updated: AnimeProject) => void;
}

const SECTION_TITLES: Record<ManagedProviderId, string> = {
  gemini: 'Gemini Settings',
  openai: 'ChatGPT Settings',
};

const ERROR_CATEGORY_LABELS: Record<string, string> = {
  missing_key: 'مفتاح غير مضبوط',
  invalid_key: 'مفتاح غير صالح',
  billing: 'مشكلة فوترة أو رصيد',
  quota_exceeded: 'انتهاء الحصة / حد الاستخدام',
  network: 'انقطاع اتصال الشبكة',
  transient: 'خطأ مؤقت من المزود',
  unknown: 'خطأ غير متوقع',
};

export const ProvidersManagementView: React.FC<ProvidersManagementViewProps> = ({
  activeProject,
  onChanged,
  onRefreshProject,
}) => {
  const [providers, setProviders] = useState<ManagedProviderSummary[]>([]);
  const [priority, setPriority] = useState<FailoverPrioritySettings>({
    primaryProvider: 'gemini',
    fallbackProvider: 'openai',
    optimizationMode: 'quality',
    autoFailoverEnabled: true,
    maxTransientRetries: 1,
  });
  const [auditLogs, setAuditLogs] = useState<ProviderAuditLogEntry[]>([]);
  const [pausedTasks, setPausedTasks] = useState<PausedTaskRecord[]>([]);
  const [pipelineRuns, setPipelineRuns] = useState<PipelineRunState[]>([]);
  const [keyDrafts, setKeyDrafts] = useState<Record<ManagedProviderId, string>>({
    gemini: '',
    openai: '',
  });
  const [generateAiImages, setGenerateAiImages] = useState(false);
  const [generateVoiceAudio, setGenerateVoiceAudio] = useState(false);
  const [subtitleLang, setSubtitleLang] = useState<'ar' | 'en' | 'ja' | 'none'>('ar');
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [busyPriority, setBusyPriority] = useState(false);
  const [busyPipeline, setBusyPipeline] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadManagementState = useCallback(async () => {
    const res = await fetch('/api/providers/management');
    const data = await res.json();
    setProviders(data.providers ?? []);
    if (data.priority) setPriority(data.priority);
    setAuditLogs(data.auditLogs ?? []);
    setPausedTasks(data.pausedTasks ?? []);
    setPipelineRuns(data.pipelineRuns ?? []);
  }, []);

  useEffect(() => {
    void loadManagementState();
  }, [loadManagementState]);

  const handleSaveKey = async (providerId: ManagedProviderId) => {
    const val = keyDrafts[providerId].trim();
    if (!val) {
      setBanner({ type: 'err', text: 'يرجى إدخال مفتاح API قبل الحفظ.' });
      return;
    }
    setBusyProvider(providerId);
    setBanner(null);
    try {
      const res = await fetch(`/api/providers/management/${providerId}/key`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: val }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر حفظ المفتاح.');
      setKeyDrafts((prev) => ({ ...prev, [providerId]: '' }));
      setBanner({
        type: 'ok',
        text: `تم تشفير وحفظ مفتاح ${SECTION_TITLES[providerId]} على الخادم بنجاح (يُعرض مُقنّعاً فقط).`,
      });
      await loadManagementState();
      if (onChanged) await onChanged();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل حفظ المفتاح.' });
    } finally {
      setBusyProvider(null);
    }
  };

  const handleDeleteKey = async (providerId: ManagedProviderId) => {
    setBusyProvider(providerId);
    setBanner(null);
    try {
      const res = await fetch(`/api/providers/management/${providerId}/key`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('تعذر حذف المفتاح.');
      setKeyDrafts((prev) => ({ ...prev, [providerId]: '' }));
      setBanner({
        type: 'ok',
        text: `تم حذف المفتاح المحفوظ لـ ${SECTION_TITLES[providerId]} من الخزينة المشفرة.`,
      });
      await loadManagementState();
      if (onChanged) await onChanged();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل حذف المفتاح.' });
    } finally {
      setBusyProvider(null);
    }
  };

  const handlePatchProvider = async (
    providerId: ManagedProviderId,
    updates: { enabled?: boolean; selectedModel?: string },
  ) => {
    setBusyProvider(providerId);
    setBanner(null);
    try {
      const res = await fetch(`/api/providers/management/${providerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error('تعذر تحديث إعدادات المزود.');
      await loadManagementState();
      if (onChanged) await onChanged();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل تحديث المزود.' });
    } finally {
      setBusyProvider(null);
    }
  };

  const handleTestProvider = async (providerId: ManagedProviderId) => {
    setBusyProvider(`test-${providerId}`);
    setBanner(null);
    try {
      const res = await fetch(`/api/providers/management/${providerId}/test`, {
        method: 'POST',
      });
      const data = await res.json();
      const test = data.testResult;
      if (test?.ok) {
        setBanner({
          type: 'ok',
          text: `تم التحقق من اتصال ${SECTION_TITLES[providerId]} بنجاح (${test.latencyMs}ms).`,
        });
      } else {
        setBanner({
          type: 'err',
          text: `${SECTION_TITLES[providerId]}: ${test?.error || 'تعذر الاتصال.'}`,
        });
      }
      await loadManagementState();
      if (onChanged) await onChanged();
    } finally {
      setBusyProvider(null);
    }
  };

  const handleSavePriority = async () => {
    setBusyPriority(true);
    setBanner(null);
    try {
      const res = await fetch('/api/providers/priority', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(priority),
      });
      const data = await res.json();
      if (data.priority) setPriority(data.priority);
      setBanner({ type: 'ok', text: 'تم حفظ إعدادات الأولوية والتحويل التلقائي (Failover).' });
      await loadManagementState();
    } finally {
      setBusyPriority(false);
    }
  };

  const handleRunPipeline = async () => {
    setBusyPipeline(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/studio/projects/${activeProject.id}/pipeline/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          episodeId: activeProject.episodes[0]?.id,
          generateAiImages,
          generateVoiceAudio,
          subtitleLang,
          renderVideo: true,
        }),
      });
      const data = await res.json();
      if (data.project && onRefreshProject) onRefreshProject(data.project);
      if (data.run?.status === 'completed') {
        setBanner({ type: 'ok', text: 'اكتمل خط إنتاج الأنمي الموحد (15 مرحلة) مع تصيير الفيديو MP4 بنجاح.' });
      } else {
        setBanner({
          type: 'err',
          text: data.run?.pauseReason || 'توقف خط الإنتاج مؤقتاً مع حفظ المراحل المكتملة.',
        });
      }
      await loadManagementState();
    } finally {
      setBusyPipeline(false);
    }
  };

  const handleResumePipeline = async (runId: string) => {
    setBusyPipeline(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/studio/pipeline/${runId}/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          generateAiImages,
          generateVoiceAudio,
          subtitleLang,
          renderVideo: true,
        }),
      });
      const data = await res.json();
      if (data.project && onRefreshProject) onRefreshProject(data.project);
      if (data.run?.status === 'completed') {
        setBanner({ type: 'ok', text: 'تم استئناف خط الإنتاج وإكماله من المرحلة المتوقفة.' });
      } else {
        setBanner({
          type: 'err',
          text: data.run?.pauseReason || 'لا يزال الاستئناف متوقفاً حتى يتاح مزود صالح.',
        });
      }
      await loadManagementState();
    } finally {
      setBusyPipeline(false);
    }
  };

  const handleRetryStage = async (runId: string, stageIndex: number) => {
    setBusyPipeline(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/studio/pipeline/${runId}/retry-stage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stageIndex,
          generateAiImages,
          generateVoiceAudio,
          subtitleLang,
          renderVideo: true,
        }),
      });
      const data = await res.json();
      if (data.project && onRefreshProject) onRefreshProject(data.project);
      if (data.run?.status === 'completed') {
        setBanner({ type: 'ok', text: `تمت إعادة تنفيذ المرحلة ${stageIndex + 1} وإكمال خط الإنتاج.` });
      } else {
        setBanner({
          type: 'err',
          text: data.run?.pauseReason || `توقفت إعادة المحاولة في المرحلة ${stageIndex + 1}.`,
        });
      }
      await loadManagementState();
    } finally {
      setBusyPipeline(false);
    }
  };

  const handleResumePausedTask = async (taskId: string) => {
    setBusyProvider(`resume-${taskId}`);
    setBanner(null);
    try {
      const res = await fetch(`/api/ai/paused/${taskId}/resume`, { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setBanner({
          type: 'ok',
          text: `تم استئناف المهمة المتوقفة بنجاح عبر ${data.result?.usedProvider}.`,
        });
      } else {
        setBanner({
          type: 'err',
          text: data.result?.pausedTask?.pauseReason || 'تعذر الاستئناف حالياً.',
        });
      }
      await loadManagementState();
    } finally {
      setBusyProvider(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <div className="text-xs font-mono text-amber-400">HIKAYA V5 CENTRAL MULTI-PROVIDER HUB</div>
          <h2 className="text-2xl font-bold text-slate-100 mt-1">AI PROVIDERS MANAGEMENT</h2>
          <p className="text-sm text-slate-400 mt-1">
            إدارة مفاتيح Google Gemini وOpenAI ChatGPT مشفرةً على الخادم مع التحويل التلقائي (AUTOMATIC PROVIDER FAILOVER) ومسار الإنتاج الكامل (15 مرحلة).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadManagementState()}
          className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>تحديث الحالة</span>
        </button>
      </div>

      {banner && (
        <div
          className={`rounded-md border px-4 py-3 text-xs ${
            banner.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Two Approved Provider Panels: Gemini Settings / ChatGPT Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {providers.map((p) => (
          <section
            key={p.id}
            aria-label={SECTION_TITLES[p.id]}
            className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 flex flex-col justify-between space-y-4"
          >
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-bold text-base text-slate-100">{SECTION_TITLES[p.id]}</h3>
                  <div className="text-xs text-slate-400">{p.displayName}</div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={p.enabled}
                    disabled={busyProvider === p.id}
                    onChange={(e) => void handlePatchProvider(p.id, { enabled: e.target.checked })}
                    aria-label={`تفعيل ${SECTION_TITLES[p.id]}`}
                  />
                  <span className={p.enabled ? 'text-emerald-400 font-semibold' : 'text-slate-500'}>
                    {p.enabled ? 'مفعّل' : 'معطّل'}
                  </span>
                </label>
              </div>

              {/* Masked key status */}
              <div className="rounded border border-slate-800 bg-slate-950 p-3 text-xs font-mono space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                    <span>حالة المفتاح:</span>
                  </span>
                  <span className={p.configured ? 'text-emerald-400' : 'text-amber-400'}>
                    {p.configured ? `${p.maskedKey} (${p.keySource})` : 'غير مضاف'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">الاتصال:</span>
                  <span
                    className={
                      p.lastConnectionStatus === 'connected'
                        ? 'text-emerald-400'
                        : p.lastConnectionStatus === 'error'
                          ? 'text-rose-400'
                          : 'text-slate-400'
                    }
                  >
                    {p.lastConnectionStatus === 'connected'
                      ? 'متصل'
                      : p.lastConnectionStatus === 'error'
                        ? ERROR_CATEGORY_LABELS[p.lastErrorCategory || 'unknown']
                        : 'لم يُختبر بعد'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-400">
                  <span>الاستخدام:</span>
                  <span>
                    {p.requestCount} طلب · {p.successCount} نجاح · {p.failureCount} فشل
                  </span>
                </div>
              </div>

              {/* Add / Replace / Delete API Key */}
              <div className="space-y-2">
                <label className="block text-xs text-slate-300" htmlFor={`key-input-${p.id}`}>
                  {p.configured ? 'استبدال مفتاح API (تشفير AES-256-GCM)' : 'إضافة مفتاح API جديد'}
                </label>
                <div className="flex gap-2">
                  <input
                    id={`key-input-${p.id}`}
                    type="password"
                    autoComplete="off"
                    value={keyDrafts[p.id]}
                    onChange={(e) =>
                      setKeyDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                    }
                    placeholder={p.configured ? 'أدخل مفتاحاً جديداً للاستبدال...' : 'ألصق مفتاح API هنا...'}
                    className="flex-1 min-w-0 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={busyProvider === p.id || !keyDrafts[p.id].trim()}
                    onClick={() => void handleSaveKey(p.id)}
                    className="rounded bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    حفظ
                  </button>
                </div>
              </div>

              {/* Model Selector */}
              <div className="space-y-1.5">
                <label className="block text-xs text-slate-300" htmlFor={`model-select-${p.id}`}>
                  النموذج المستخدم
                </label>
                <select
                  id={`model-select-${p.id}`}
                  value={p.selectedModel}
                  disabled={busyProvider === p.id}
                  onChange={(e) => void handlePatchProvider(p.id, { selectedModel: e.target.value })}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
                >
                  {p.availableModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              {p.lastErrorMessage && (
                <div className="rounded border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                  {p.lastErrorMessage}
                </div>
              )}
              {p.quotaInfo && (
                <div className="rounded border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-[11px] font-mono text-sky-200 space-y-0.5">
                  {p.quotaInfo.requestsRemaining !== undefined && (
                    <div>
                      Requests: {p.quotaInfo.requestsRemaining} / {p.quotaInfo.requestsLimit ?? '?'}
                    </div>
                  )}
                  {p.quotaInfo.tokensRemaining !== undefined && (
                    <div>
                      Tokens: {p.quotaInfo.tokensRemaining} / {p.quotaInfo.tokensLimit ?? '?'}
                    </div>
                  )}
                  {p.quotaInfo.resetAt && <div>Reset: {p.quotaInfo.resetAt}</div>}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-800/80">
              <button
                type="button"
                disabled={busyProvider === `test-${p.id}`}
                onClick={() => void handleTestProvider(p.id)}
                className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>{busyProvider === `test-${p.id}` ? 'جاري الاختبار...' : 'اختبار الاتصال'}</span>
              </button>

              {p.keySource === 'vault' && (
                <button
                  type="button"
                  disabled={busyProvider === p.id}
                  onClick={() => void handleDeleteKey(p.id)}
                  className="inline-flex items-center gap-1 rounded border border-rose-500/40 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/15 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف المفتاح</span>
                </button>
              )}
            </div>
          </section>
        ))}
      </div>

      {/* Priority & AUTOMATIC PROVIDER FAILOVER Settings */}
      <section className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-amber-400">
              إعدادات الأولوية والتحويل التلقائي (AUTOMATIC PROVIDER FAILOVER)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              عند انتهاء الحصة أو خطأ الفوترة أو انقطاع الاتصال، ينتقل النظام تلقائياً بين Google Gemini وOpenAI ChatGPT دون تكرار الطلبات المدفوعة.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={priority.autoFailoverEnabled}
              onChange={(e) =>
                setPriority((prev) => ({ ...prev, autoFailoverEnabled: e.target.checked }))
              }
            />
            <span>تفعيل التحويل التلقائي (Failover)</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">المزوّد الأساسي (Primary)</label>
            <select
              value={priority.primaryProvider}
              onChange={(e) => {
                const nextPrimary = e.target.value as ManagedProviderId;
                setPriority((prev) => ({
                  ...prev,
                  primaryProvider: nextPrimary,
                  fallbackProvider: nextPrimary === 'gemini' ? 'openai' : 'gemini',
                }));
              }}
              className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            >
              <option value="gemini">Google Gemini</option>
              <option value="openai">OpenAI ChatGPT</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">المزوّد الاحتياطي (Fallback)</label>
            <select
              value={priority.fallbackProvider}
              onChange={(e) => {
                const nextFallback = e.target.value as ManagedProviderId;
                setPriority((prev) => ({
                  ...prev,
                  fallbackProvider: nextFallback,
                  primaryProvider: nextFallback === 'gemini' ? 'openai' : 'gemini',
                }));
              }}
              className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            >
              <option value="openai">OpenAI ChatGPT</option>
              <option value="gemini">Google Gemini</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">أولوية التنفيذ</label>
            <select
              value={priority.optimizationMode}
              onChange={(e) =>
                setPriority((prev) => ({
                  ...prev,
                  optimizationMode: e.target.value as OptimizationPriorityMode,
                }))
              }
              className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            >
              <option value="quality">أولوية الجودة (Quality)</option>
              <option value="speed">أولوية السرعة (Speed)</option>
              <option value="cost">أولوية التكلفة (Cost)</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={busyPriority}
            onClick={() => void handleSavePriority()}
            className="inline-flex items-center gap-2 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{busyPriority ? 'جاري الحفظ...' : 'حفظ إعدادات الأولوية'}</span>
          </button>
        </div>
      </section>

      {/* Resumable 15-Stage End-to-End Anime Production Pipeline */}
      <section className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-sky-400 flex items-center gap-2">
              <Cpu className="w-4 h-4" />
              <span>مسار إنتاج الأنمي المتكامل (15 مرحلة من الفكرة حتى الفيديو النهائي)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              المشروع النشط: {activeProject.title} — يحفظ التقدم الفعلي ويستأنف أو يعيد المحاولة من أي مرحلة متوقفة.
            </p>
          </div>
          <button
            type="button"
            disabled={busyPipeline}
            onClick={() => void handleRunPipeline()}
            className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{busyPipeline ? 'جاري التنفيذ...' : 'تشغيل مسار الإنتاج (15 مرحلة)'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 rounded border border-slate-800 bg-slate-950 px-4 py-3 text-xs text-slate-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={generateAiImages}
              onChange={(e) => setGenerateAiImages(e.target.checked)}
            />
            <span>توليد الصور بالذكاء الاصطناعي (عند توفر مفتاح)</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={generateVoiceAudio}
              onChange={(e) => setGenerateVoiceAudio(e.target.checked)}
            />
            <span>توليد الأصوات تلقائياً (عند توفر مفتاح)</span>
          </label>
          <div className="flex items-center gap-2">
            <span className="text-slate-400">لغة ترجمة الفيديو:</span>
            <select
              value={subtitleLang}
              onChange={(e) => setSubtitleLang(e.target.value as 'ar' | 'en' | 'ja' | 'none')}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
            >
              <option value="ar">العربية (AR)</option>
              <option value="en">English (EN)</option>
              <option value="ja">日本語 (JA)</option>
              <option value="none">بدون ترجمة</option>
            </select>
          </div>
        </div>

        {pipelineRuns.length === 0 ? (
          <div className="text-xs text-slate-500">لم تُشغّل أي جلسة خط إنتاج بعد.</div>
        ) : (
          <div className="space-y-4">
            {pipelineRuns.slice(0, 3).map((run) => (
              <div key={run.id} className="rounded border border-slate-800 bg-slate-950 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-slate-100">{run.projectTitle}</span>
                    <span className="mx-2 text-slate-600">·</span>
                    <span className="font-mono text-slate-400">{run.id}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sky-400">
                      {run.completionPercent ?? 0}%
                    </span>
                    <span
                      className={`font-mono px-2 py-0.5 rounded ${
                        run.status === 'completed'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {run.status === 'completed'
                        ? 'COMPLETED (15/15)'
                        : `PAUSED AT STAGE ${run.currentStageIndex + 1}/${run.stages.length}`}
                    </span>
                    {run.status === 'paused' && (
                      <button
                        type="button"
                        disabled={busyPipeline}
                        onClick={() => void handleResumePipeline(run.id)}
                        className="inline-flex items-center gap-1 rounded bg-emerald-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>استئناف من المرحلة المتوقفة</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress bar */}
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-sky-500 transition-all"
                    style={{ width: `${run.completionPercent ?? 0}%` }}
                  />
                </div>

                {run.pauseReason && (
                  <div className="rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    {run.pauseReason}
                  </div>
                )}

                {run.artifacts?.renderedVideoUrl && (
                  <div className="rounded border border-emerald-500/30 bg-emerald-500/10 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="text-emerald-200">
                      الفيديو النهائي المُصيّر جاهز للمعاينة والتنزيل (MP4 H.264/AAC)
                    </div>
                    <div className="flex items-center gap-2">
                      <a
                        href={run.artifacts.renderedVideoUrl}
                        download
                        className="inline-flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1 text-slate-950 font-semibold hover:bg-emerald-400"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>تنزيل MP4</span>
                      </a>
                      {run.artifacts.exportZipUrl && (
                        <a
                          href={run.artifacts.exportZipUrl}
                          download
                          className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-amber-300 font-semibold hover:bg-amber-500/25"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>تنزيل ZIP</span>
                        </a>
                      )}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
                  {run.stages.map((st, idx) => (
                    <div
                      key={st.stage}
                      className="rounded border border-slate-800/90 bg-[#0B101B] p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-slate-200">
                          {idx + 1}. {st.engineName}
                        </span>
                        <span
                          className={`font-mono ${
                            st.status === 'completed'
                              ? 'text-emerald-400'
                              : st.status === 'paused'
                                ? 'text-rose-400'
                                : st.status === 'skipped_unavailable'
                                  ? 'text-amber-400'
                                  : 'text-slate-500'
                          }`}
                        >
                          {st.status}
                        </span>
                      </div>
                      <div className="text-slate-400">{st.label}</div>
                      {st.summary && (
                        <div className="text-[10px] text-slate-500 line-clamp-2">{st.summary}</div>
                      )}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        {st.usedProvider && (
                          <span className="font-mono text-sky-400">
                            {st.usedProvider} {st.failoverUsed ? '(FAILOVER)' : ''}
                          </span>
                        )}
                        {(st.status === 'paused' || st.status === 'skipped_unavailable') && (
                          <button
                            type="button"
                            disabled={busyPipeline}
                            onClick={() => void handleRetryStage(run.id, idx)}
                            className="text-[10px] rounded border border-sky-500/40 px-2 py-0.5 text-sky-300 hover:bg-sky-500/15"
                          >
                            إعادة المرحلة
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Paused Tasks & Execution Audit Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
          <h3 className="font-semibold text-amber-400 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4" />
            <span>المهام الموقوفة مؤقتاً ({pausedTasks.filter((t) => t.status === 'paused').length})</span>
          </h3>
          {pausedTasks.length === 0 ? (
            <p className="text-xs text-slate-500">لا توجد مهام موقوفة حالياً.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
              {pausedTasks.map((t) => (
                <div key={t.id} className="rounded border border-slate-800 bg-slate-950 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sky-300">{t.task} · {t.status}</span>
                    {t.status === 'paused' && (
                      <button
                        type="button"
                        disabled={busyProvider === `resume-${t.id}`}
                        onClick={() => void handleResumePausedTask(t.id)}
                        className="rounded bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400"
                      >
                        استئناف
                      </button>
                    )}
                  </div>
                  <div className="text-slate-300 truncate">{t.prompt}</div>
                  <div className="text-rose-300">{t.pauseReason}</div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
          <h3 className="font-semibold text-emerald-400 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            <span>سجل استخدام المزوّدات (Audit Log)</span>
          </h3>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-500">لا توجد عمليات مسجلة بعد.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
              {auditLogs.slice(0, 20).map((log) => (
                <div key={log.id} className="rounded border border-slate-800 bg-slate-950 p-2.5 space-y-1">
                  <div className="flex items-center justify-between font-mono">
                    <span className={log.success ? 'text-emerald-400' : 'text-rose-400'}>
                      {log.usedProvider.toUpperCase()} {log.failoverUsed ? '· FAILOVER' : ''}
                    </span>
                    <span className="text-slate-500">{log.latencyMs}ms</span>
                  </div>
                  <div className="text-slate-200">{log.message}</div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {log.stage || log.task} · {log.model} · attempts={log.attemptsCount}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
