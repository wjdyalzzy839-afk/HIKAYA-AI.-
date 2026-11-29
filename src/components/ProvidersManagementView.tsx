import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  DollarSign,
  Download,
  KeyRound,
  Lock,
  LogOut,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { StudioAuthStatus } from '../App.tsx';
import type {
  AnimeProject,
  FailoverPrioritySettings,
  LocalModelBenchmarkResult,
  LocalModelInferenceResult,
  LocalModelStatus,
  ManagedProviderId,
  ManagedProviderSummary,
  OptimizationPriorityMode,
  PausedTaskRecord,
  PipelineRunState,
  ProviderAuditLogEntry,
  SecurityAuditEvent,
  UsageSummaryReport,
} from '../studio/types.ts';

interface ProvidersManagementViewProps {
  activeProject: AnimeProject;
  adminToken: string | null;
  authStatus: StudioAuthStatus;
  onSetAdminToken: (token: string | null) => Promise<void>;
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
  adminToken,
  authStatus,
  onSetAdminToken,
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
  const [usageSummary, setUsageSummary] = useState<UsageSummaryReport | null>(null);
  const [securityEvents, setSecurityEvents] = useState<SecurityAuditEvent[]>([]);
  const [localModelStatus, setLocalModelStatus] = useState<LocalModelStatus | null>(null);
  const [localPrompt, setLocalPrompt] = useState('ما هو موقع اليمن أو مملكة سبأ؟');
  const [localInference, setLocalInference] = useState<LocalModelInferenceResult | null>(null);
  const [localBenchmark, setLocalBenchmark] = useState<LocalModelBenchmarkResult | null>(null);
  const [approveTrain, setApproveTrain] = useState(false);
  const [trainEpochs, setTrainEpochs] = useState(2);
  const [trainPlanMsg, setTrainPlanMsg] = useState<string | null>(null);

  const [passcodeDraft, setPasscodeDraft] = useState('');
  const [workspaceDraft, setWorkspaceDraft] = useState('default');
  const [authBusy, setAuthBusy] = useState(false);

  const [maxUsdDraft, setMaxUsdDraft] = useState<number>(
    activeProject.budgetConfig?.maxEstimatedUsd ?? 5,
  );
  const [warnRatioDraft, setWarnRatioDraft] = useState<number>(
    activeProject.budgetConfig?.warnAtRatio ?? 0.8,
  );
  const [blockOnBudgetDraft, setBlockOnBudgetDraft] = useState<boolean>(
    Boolean(activeProject.budgetConfig?.blockWhenExceeded),
  );
  const [budgetStatus, setBudgetStatus] = useState<{
    spentUsd: number;
    maxUsd: number;
    ratio: number;
    warning: boolean;
    exceeded: boolean;
    blocked: boolean;
  } | null>(null);

  const [expandedErrors, setExpandedErrors] = useState<Record<string, boolean>>({});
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
  const [busyExtra, setBusyExtra] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const getHeaders = useCallback(
    (json = true): Record<string, string> => {
      const headers: Record<string, string> = {};
      if (json) headers['Content-Type'] = 'application/json';
      if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
      return headers;
    },
    [adminToken],
  );

  useEffect(() => {
    setMaxUsdDraft(activeProject.budgetConfig?.maxEstimatedUsd ?? 5);
    setWarnRatioDraft(activeProject.budgetConfig?.warnAtRatio ?? 0.8);
    setBlockOnBudgetDraft(Boolean(activeProject.budgetConfig?.blockWhenExceeded));
  }, [activeProject.id, activeProject.budgetConfig]);

  const loadManagementState = useCallback(async () => {
    const authHeaders = getHeaders(false);
    const [mgmtRes, usageRes, modelRes] = await Promise.all([
      fetch('/api/providers/management', { headers: authHeaders }),
      fetch('/api/usage/summary', { headers: authHeaders }),
      fetch('/api/model/status'),
    ]);
    const data = await mgmtRes.json();
    setProviders(data.providers ?? []);
    if (data.priority) setPriority(data.priority);
    setAuditLogs(data.auditLogs ?? []);
    setPausedTasks(data.pausedTasks ?? []);
    setPipelineRuns(data.pipelineRuns ?? []);

    if (usageRes.ok) {
      const uData = await usageRes.json();
      setUsageSummary(uData);
      if (uData.projectBudgets?.[activeProject.id]) {
        setBudgetStatus(uData.projectBudgets[activeProject.id]);
      }
    } else {
      setUsageSummary(null);
      setBudgetStatus(null);
    }
    if (modelRes.ok) {
      setLocalModelStatus(await modelRes.json());
    }

    if (adminToken && authStatus.role !== 'member') {
      const secRes = await fetch('/api/audit/security?limit=40', { headers: authHeaders });
      if (secRes.ok) {
        const secData = await secRes.json();
        setSecurityEvents(secData.events ?? []);
      } else {
        setSecurityEvents([]);
      }
    } else {
      setSecurityEvents([]);
    }
  }, [activeProject.id, adminToken, authStatus.role, getHeaders]);

  useEffect(() => {
    void loadManagementState();
  }, [loadManagementState]);

  const handleAuthSubmit = async (mode: 'claim' | 'login') => {
    if (!passcodeDraft.trim()) {
      setBanner({ type: 'err', text: 'يرجى إدخال كلمة مرور المسؤول (6 أحرف على الأقل).' });
      return;
    }
    setAuthBusy(true);
    setBanner(null);
    try {
      const res = await fetch(mode === 'claim' ? '/api/auth/claim' : '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          passcode: passcodeDraft,
          workspaceId: workspaceDraft.trim() || 'default',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر توثيق جلسة المسؤول.');
      setPasscodeDraft('');
      await onSetAdminToken(data.token ?? null);
      setBanner({
        type: 'ok',
        text:
          mode === 'claim'
            ? 'تم إعداد كلمة مرور المسؤول وفتح جلسة الإدارة الآمنة (في الذاكرة فقط).'
            : 'تم تسجيل دخول المسؤول بنجاح.',
      });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل توثيق جلسة المسؤول.' });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    setAuthBusy(true);
    setBanner(null);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: getHeaders(false),
      });
      await onSetAdminToken(null);
      setBanner({ type: 'ok', text: 'تم إنهاء الجلسة ومسح رمز المصادقة من الذاكرة.' });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleMemberSession = async () => {
    setAuthBusy(true);
    setBanner(null);
    try {
      const res = await fetch('/api/auth/member', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: workspaceDraft.trim() || 'member-workspace' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر فتح جلسة العضو.');
      await onSetAdminToken(data.token ?? null);
      setBanner({
        type: 'ok',
        text: `تم فتح جلسة مستخدم محدودة الصلاحية (MEMBER) لمساحة العمل ${data.workspaceId}.`,
      });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'تعذر فتح جلسة العضو.' });
    } finally {
      setAuthBusy(false);
    }
  };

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
        headers: getHeaders(true),
        body: JSON.stringify({ apiKey: val }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر حفظ المفتاح.');
      setKeyDrafts((prev) => ({ ...prev, [providerId]: '' }));
      const sourceLabel =
        data.provider?.keySource === 'memory_ephemeral'
          ? 'في الذاكرة المؤقتة للجلسة فقط (HIKAYA_VAULT_KEY غير مضبوط)'
          : 'مشفراً في خزينة الخادم (AES-256-GCM)';
      setBanner({
        type: 'ok',
        text: `تم حفظ مفتاح ${SECTION_TITLES[providerId]} ${sourceLabel} (يُعرض مُقنّعاً فقط).`,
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
        headers: getHeaders(false),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر حذف المفتاح.');
      setKeyDrafts((prev) => ({ ...prev, [providerId]: '' }));
      setBanner({
        type: 'ok',
        text: `تم حذف المفتاح المحفوظ لـ ${SECTION_TITLES[providerId]} من الخزينة/الذاكرة.`,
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
        headers: getHeaders(true),
        body: JSON.stringify(updates),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر تحديث إعدادات المزود.');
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
        headers: getHeaders(false),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'يلزم توثيق جلسة المسؤول لاختبار الاتصال.');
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
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل اختبار الاتصال.' });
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
        headers: getHeaders(true),
        body: JSON.stringify(priority),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'يلزم توثيق جلسة المسؤول لتحديث الأولوية.');
      if (data.priority) setPriority(data.priority);
      setBanner({ type: 'ok', text: 'تم حفظ إعدادات الأولوية والتحويل التلقائي (Failover).' });
      await loadManagementState();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل حفظ إعدادات الأولوية.' });
    } finally {
      setBusyPriority(false);
    }
  };

  const handleSaveBudget = async () => {
    setBusyExtra('budget');
    setBanner(null);
    try {
      const res = await fetch(`/api/studio/projects/${activeProject.id}/budget`, {
        method: 'PUT',
        headers: getHeaders(true),
        body: JSON.stringify({
          maxEstimatedUsd: maxUsdDraft,
          warnAtRatio: warnRatioDraft,
          blockWhenExceeded: blockOnBudgetDraft,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر تحديث سقف الميزانية.');
      if (data.project && onRefreshProject) onRefreshProject(data.project);
      if (data.budgetStatus) setBudgetStatus(data.budgetStatus);
      setBanner({ type: 'ok', text: 'تم حفظ سقف الميزانية التقديرية للمشروع بنجاح.' });
      await loadManagementState();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل حفظ الميزانية.' });
    } finally {
      setBusyExtra(null);
    }
  };

  const handleLocalModelInfer = async () => {
    if (!localPrompt.trim()) return;
    setBusyExtra('model-infer');
    setBanner(null);
    try {
      const res = await fetch('/api/model/infer', {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ prompt: localPrompt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل الاستدلال المحلي.');
      setLocalInference(data);
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'تعذر تشغيل الاستدلال المحلي.' });
    } finally {
      setBusyExtra(null);
    }
  };

  const handleRunBenchmark = async () => {
    setBusyExtra('model-benchmark');
    setBanner(null);
    try {
      const res = await fetch('/api/model/benchmark');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر تشغيل تقييم النموذج المحلي.');
      setLocalBenchmark(data);
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل تقييم النموذج المحلي.' });
    } finally {
      setBusyExtra(null);
    }
  };

  const handleLocalModelTrainPreflight = async () => {
    setBusyExtra('model-train');
    setTrainPlanMsg(null);
    try {
      const res = await fetch('/api/model/train', {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ approved: approveTrain, epochs: trainEpochs }),
      });
      const data = await res.json();
      setTrainPlanMsg(`${data.message || data.error} — الأمر: ${data.commandPreview || ''}`);
    } finally {
      setBusyExtra(null);
    }
  };

  const handleRunPipeline = async () => {
    setBusyPipeline(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/studio/projects/${activeProject.id}/pipeline/run`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({
          episodeId: activeProject.episodes[0]?.id,
          generateAiImages,
          generateVoiceAudio,
          subtitleLang,
          renderVideo: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر تشغيل خط الإنتاج.');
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
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'تعذر تشغيل خط الإنتاج.' });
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
        headers: getHeaders(true),
        body: JSON.stringify({
          generateAiImages,
          generateVoiceAudio,
          subtitleLang,
          renderVideo: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر استئناف خط الإنتاج.');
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
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'تعذر استئناف خط الإنتاج.' });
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
        headers: getHeaders(true),
        body: JSON.stringify({
          stageIndex,
          generateAiImages,
          generateVoiceAudio,
          subtitleLang,
          renderVideo: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر إعادة المرحلة.');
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
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'تعذر إعادة المرحلة.' });
    } finally {
      setBusyPipeline(false);
    }
  };

  const handleResumePausedTask = async (taskId: string) => {
    setBusyProvider(`resume-${taskId}`);
    setBanner(null);
    try {
      const res = await fetch(`/api/ai/paused/${taskId}/resume`, {
        method: 'POST',
        headers: getHeaders(false),
      });
      const data = await res.json();
      if (res.ok) {
        setBanner({
          type: 'ok',
          text: `تم استئناف المهمة المتوقفة بنجاح عبر ${data.result?.usedProvider}.`,
        });
      } else {
        setBanner({
          type: 'err',
          text: data.result?.pausedTask?.pauseReason || data.error || 'تعذر الاستئناف حالياً.',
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

      {/* Inline Admin Session Auth Panel (Bearer Token in React Memory Only) */}
      <section className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck
              className={`w-5 h-5 ${authStatus.authenticated ? 'text-emerald-400' : 'text-amber-400'}`}
            />
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                جلسة المسؤول والأمان (Admin Session Auth)
              </h3>
              <p className="text-xs text-slate-400">
                {authStatus.authenticated
                  ? `جلسة موثقة (${authStatus.role || 'admin'} · مساحة العمل: ${authStatus.workspaceId || 'default'}) — الرمز محفوظ في ذاكرة React فقط.`
                  : authStatus.isAdminConfigured
                    ? 'سجّل الدخول بكلمة مرور المسؤول لتفعيل حفظ المفاتيح واستعادة النسخ الاحتياطية.'
                    : 'التشغيل الأول: أنشئ كلمة مرور المسؤول لحماية مفاتيح المزودين والنسخ المشفرة.'}
              </p>
            </div>
          </div>

          {authStatus.authenticated && (
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 rounded border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>تسجيل الخروج</span>
            </button>
          )}
        </div>

        {!authStatus.authenticated && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="password"
              value={passcodeDraft}
              onChange={(e) => setPasscodeDraft(e.target.value)}
              placeholder={
                authStatus.isAdminConfigured
                  ? 'أدخل كلمة مرور المسؤول...'
                  : 'أنشئ كلمة مرور المسؤول (8+ أحرف)...'
              }
              className="flex-1 min-w-[200px] rounded border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
            <input
              type="text"
              value={workspaceDraft}
              onChange={(e) => setWorkspaceDraft(e.target.value)}
              placeholder="Workspace ID (default)"
              className="w-40 rounded border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-200"
            />
            <button
              type="button"
              disabled={authBusy}
              onClick={() =>
                void handleAuthSubmit(authStatus.isAdminConfigured ? 'login' : 'claim')
              }
              className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>
                {authBusy
                  ? 'جاري التحقق...'
                  : authStatus.isAdminConfigured
                    ? 'تسجيل دخول المسؤول'
                    : 'اعتماد كلمة مرور المسؤول'}
              </span>
            </button>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleMemberSession()}
              className="inline-flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/10 px-3 py-2 font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-50 whitespace-nowrap shrink-0"
              title="فتح جلسة مستخدم محدودة الصلاحيات ومعزولة بمساحة العمل"
            >
              <span>جلسة عضو (Member Workspace)</span>
            </button>
          </div>
        )}
      </section>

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

              {p.ephemeralWarning && (
                <div className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>{p.ephemeralWarning}</span>
                </div>
              )}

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
                <div className="rounded border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      [{ERROR_CATEGORY_LABELS[p.lastErrorCategory || 'unknown']}]
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedErrors((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                      }
                      className="text-rose-300 underline"
                    >
                      {expandedErrors[p.id] ? 'إخفاء التفاصيل' : 'عرض التفاصيل'}
                    </button>
                  </div>
                  {expandedErrors[p.id] ? (
                    <div className="font-mono break-words">{p.lastErrorMessage}</div>
                  ) : (
                    <div className="truncate">{p.lastErrorMessage}</div>
                  )}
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

              {(p.keySource === 'vault' || p.keySource === 'memory_ephemeral') && (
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

      {/* Usage Estimates & Per-Project Budget Controls */}
      <section className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-emerald-400 flex items-center gap-2">
            <DollarSign className="w-4 h-4" />
            <span>تقديرات الاستخدام والميزانية لكل مشروع (Usage & Budget Guard)</span>
          </h3>
          <span className="text-[11px] font-mono text-amber-300">
            تقديرات استرشادية وليست فاتورة رسمية
          </span>
        </div>

        {usageSummary && (
          <div className="space-y-3">
            <div className="rounded border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-400">
              {usageSummary.disclaimer}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono">
              <div className="rounded border border-slate-800 bg-slate-950 p-3">
                <div className="text-slate-500">Gemini Requests</div>
                <div className="text-slate-100 text-base mt-1">{usageSummary.totals.geminiRequests}</div>
              </div>
              <div className="rounded border border-slate-800 bg-slate-950 p-3">
                <div className="text-slate-500">OpenAI Requests</div>
                <div className="text-slate-100 text-base mt-1">{usageSummary.totals.openaiRequests}</div>
              </div>
              <div className="rounded border border-slate-800 bg-slate-950 p-3">
                <div className="text-slate-500">Images</div>
                <div className="text-slate-100 text-base mt-1">{usageSummary.totals.imagesGenerated}</div>
              </div>
              <div className="rounded border border-slate-800 bg-slate-950 p-3">
                <div className="text-slate-500">Voice TTS</div>
                <div className="text-slate-100 text-base mt-1">{usageSummary.totals.voiceRequests}</div>
              </div>
              <div className="rounded border border-slate-800 bg-slate-950 p-3">
                <div className="text-slate-500">Est. Total USD</div>
                <div className="text-amber-400 text-base mt-1">${usageSummary.totals.estimatedUsd}</div>
              </div>
            </div>
          </div>
        )}

        <div className="rounded border border-slate-800 bg-slate-950 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-200">
              ميزانية المشروع النشط: {activeProject.title}
            </span>
            {budgetStatus && (
              <span
                className={`font-mono ${
                  budgetStatus.blocked
                    ? 'text-rose-400'
                    : budgetStatus.warning
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              >
                ${budgetStatus.spentUsd} / ${budgetStatus.maxUsd} ({Math.round(budgetStatus.ratio * 100)}%)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-slate-400 mb-1">الحد الأقصى التقديري (USD)</label>
              <input
                type="number"
                min={0.05}
                step={0.5}
                value={maxUsdDraft}
                onChange={(e) => setMaxUsdDraft(Number(e.target.value))}
                className="w-full rounded border border-slate-700 bg-[#0B101B] px-3 py-1.5 font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">نسبة التحذير (0.1 - 0.99)</label>
              <input
                type="number"
                min={0.1}
                max={0.99}
                step={0.05}
                value={warnRatioDraft}
                onChange={(e) => setWarnRatioDraft(Number(e.target.value))}
                className="w-full rounded border border-slate-700 bg-[#0B101B] px-3 py-1.5 font-mono text-slate-100"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-slate-200 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={blockOnBudgetDraft}
                onChange={(e) => setBlockOnBudgetDraft(e.target.checked)}
              />
              <span>إيقاف التنفيذ المدفوع عند تجاوز الميزانية</span>
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busyExtra === 'budget'}
              onClick={() => void handleSaveBudget()}
              className="inline-flex items-center gap-1.5 rounded bg-emerald-500 px-3.5 py-1.5 font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{busyExtra === 'budget' ? 'جاري الحفظ...' : 'حفظ ميزانية المشروع'}</span>
            </button>
          </div>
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

      {/* Local Original HIKAYA PyTorch Model Bridge */}
      <section className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-sky-400">
              جسر النموذج المحلي الأصلي (hikaya_model.pt + PyTorch Bridge)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              يقرأ حالة الأوزان الأصلية للمستودع دون تعديلها؛ إعادة التدريب محمية وتتطلب موافقة صريحة وتوفر PyTorch.
            </p>
          </div>
          {localModelStatus && (
            <span className="text-xs font-mono text-emerald-400">
              {localModelStatus.weightsProtected ? 'WEIGHTS PROTECTED' : ''} ·{' '}
              {localModelStatus.torchAvailable ? 'PyTorch Ready' : 'Fallback Retrieval/Tokenizer'}
            </span>
          )}
        </div>

        {localModelStatus && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-500">hikaya_model.pt</div>
              <div className="text-slate-100 mt-1">
                {localModelStatus.modelFileExists
                  ? `${Math.round(localModelStatus.modelSizeBytes / 1024)} KB`
                  : 'MISSING'}
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-500">Tokenizer Vocab</div>
              <div className="text-slate-100 mt-1">{localModelStatus.vocabSize} tokens</div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-500">Python / Torch</div>
              <div className="text-slate-100 mt-1">
                {localModelStatus.pythonAvailable ? localModelStatus.pythonVersion : 'No Python'} ·{' '}
                {localModelStatus.torchAvailable ? localModelStatus.torchVersion : 'No Torch'}
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-500">SHA-256</div>
              <div className="text-slate-300 mt-1 truncate">
                {localModelStatus.modelSha256?.slice(0, 14) ?? '-'}
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="rounded border border-slate-800 bg-slate-950 p-4 space-y-3">
            <div className="font-semibold text-slate-200">اختبار الاستدلال المحلي (Read-only Inference)</div>
            <div className="flex gap-2">
              <input
                type="text"
                value={localPrompt}
                onChange={(e) => setLocalPrompt(e.target.value)}
                className="flex-1 rounded border border-slate-700 bg-[#0B101B] px-3 py-1.5 text-slate-100"
              />
              <button
                type="button"
                disabled={busyExtra === 'model-infer'}
                onClick={() => void handleLocalModelInfer()}
                className="rounded bg-sky-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-sky-400"
              >
                تشغيل
              </button>
            </div>
            {localInference && (
              <div className="rounded border border-slate-800 bg-[#0B101B] p-3 space-y-1">
                <div className="font-mono text-sky-400">{localInference.mode}</div>
                <div className="text-slate-200">{localInference.outputText}</div>
                {localInference.warning && (
                  <div className="text-amber-300 text-[11px]">{localInference.warning}</div>
                )}
              </div>
            )}
          </div>

          <div className="rounded border border-slate-800 bg-slate-950 p-4 space-y-3">
            <div className="font-semibold text-slate-200">
              خطة إعادة التدريب المحمية (Approval-Gated Training Preflight)
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-300">
                <input
                  type="checkbox"
                  checked={approveTrain}
                  onChange={(e) => setApproveTrain(e.target.checked)}
                />
                <span>أوافق صراحةً على خطة تدريب الأوزان</span>
              </label>
              <input
                type="number"
                min={1}
                max={20}
                value={trainEpochs}
                onChange={(e) => setTrainEpochs(Number(e.target.value))}
                className="w-20 rounded border border-slate-700 bg-[#0B101B] px-2 py-1 font-mono text-slate-100"
              />
              <button
                type="button"
                disabled={busyExtra === 'model-train'}
                onClick={() => void handleLocalModelTrainPreflight()}
                className="rounded border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-300 hover:bg-amber-500/25"
              >
                فحص جاهزية التدريب
              </button>
            </div>
            {trainPlanMsg && (
              <div className="rounded border border-slate-800 bg-[#0B101B] p-2.5 text-slate-300 font-mono text-[11px]">
                {trainPlanMsg}
              </div>
            )}
          </div>
        </div>

        {/* Automated Quality Benchmark for HIKAYA Local Model */}
        <div className="rounded border border-slate-800 bg-slate-950 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-cyan-300">
                تقييم جودة النموذج المحلي (Automated Quality Benchmark)
              </div>
              <div className="text-slate-400">
                يختبر استرجاع المعارف العربية، تغطية مفردات <span className="font-mono">HikayaTokenizer</span>، وجودة الإجابات دون المساس بالأوزان الأصلية.
              </div>
            </div>
            <button
              type="button"
              disabled={busyExtra === 'model-benchmark'}
              onClick={() => void handleRunBenchmark()}
              className="rounded border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 font-semibold text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {busyExtra === 'model-benchmark' ? 'جاري التقييم...' : 'تقييم جودة النموذج المحلي (Benchmark)'}
            </button>
          </div>

          {localBenchmark && (
            <div className="space-y-3 pt-2 border-t border-slate-800/80">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
                <div className="rounded border border-slate-800 bg-[#0B101B] p-2.5">
                  <div className="text-slate-500">الحالات الناجحة</div>
                  <div className="text-emerald-400 font-bold mt-0.5">
                    {localBenchmark.passedCases}/{localBenchmark.totalCases}
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-[#0B101B] p-2.5">
                  <div className="text-slate-500">متوسط التقييم</div>
                  <div className="text-sky-300 font-bold mt-0.5">
                    {Math.round(localBenchmark.avgEvaluationScore)}%
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-[#0B101B] p-2.5">
                  <div className="text-slate-500">تغطية المفردات</div>
                  <div className="text-amber-300 font-bold mt-0.5">
                    {localBenchmark.vocabCoveragePct}%
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-[#0B101B] p-2.5">
                  <div className="text-slate-500">وضع الاستدلال</div>
                  <div className="text-slate-200 font-bold mt-0.5 truncate">
                    {localBenchmark.inferenceMode === 'pytorch_runtime' ? 'PyTorch Runtime' : 'Retrieval + Tokenizer'}
                  </div>
                </div>
              </div>
              <div className="rounded border border-amber-500/30 bg-amber-500/10 p-2.5 text-amber-200 leading-relaxed">
                {localBenchmark.honestCapabilitySummary}
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {localBenchmark.caseResults.map((c, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#0B101B] px-2.5 py-1.5"
                  >
                    <span className="text-slate-200">{c.question}</span>
                    <span className="font-mono text-slate-400">
                      {c.passed ? 'PASS' : 'FAIL'} · score={c.evaluationScore} · fact=
                      {c.matchedFactId ?? 'none'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Paused Tasks, Provider Audit Log & Security Audit Log */}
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

      {/* Security Audit Events (visible when admin authenticated) */}
      <section className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
        <h3 className="font-semibold text-amber-400 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4" />
          <span>سجل الأمان والتدقيق (Security Audit Events)</span>
        </h3>
        {!adminToken ? (
          <p className="text-xs text-slate-500">
            يلزم تسجيل دخول المسؤول أعلاه لعرض سجل أحداث الأمان الحساسة.
          </p>
        ) : securityEvents.length === 0 ? (
          <p className="text-xs text-slate-500">لا توجد أحداث أمان مسجلة بعد.</p>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto text-xs font-mono">
            {securityEvents.map((ev) => (
              <div
                key={ev.id}
                className="rounded border border-slate-800 bg-slate-950 px-3 py-2 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <span
                    className={
                      ev.outcome === 'allowed'
                        ? 'text-emerald-400'
                        : ev.outcome === 'denied'
                          ? 'text-rose-400'
                          : 'text-amber-400'
                    }
                  >
                    [{ev.outcome.toUpperCase()}]
                  </span>{' '}
                  <span className="text-sky-300">{ev.action}</span>{' '}
                  <span className="text-slate-300">{ev.details}</span>
                </div>
                <span className="text-slate-500">{ev.timestamp}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

