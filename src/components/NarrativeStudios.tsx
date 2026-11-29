import React, { useState } from 'react';
import { BookCheck, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import type {
  AnimeProject,
  CharacterIdentityProfile,
  ScriptReviewReport,
} from '../studio/types.ts';
import { CharacterSheetSVG } from './CharacterSheetSVG.tsx';

interface NarrativeProps {
  project: AnimeProject;
  adminToken?: string | null;
  onSaveProject: (updated: AnimeProject) => Promise<void>;
  onGenerateEpisode: (
    prompt: string,
    aiProvider?: 'auto' | 'gemini' | 'openai' | 'hikaya-local',
  ) => Promise<void>;
}

export const StoryStudioView: React.FC<NarrativeProps> = ({
  project,
  adminToken,
  onSaveProject,
  onGenerateEpisode,
}) => {
  const [mainPlot, setMainPlot] = useState(project.mainPlot);
  const [premise, setPremise] = useState(project.premise);
  const [subPlotsText, setSubPlotsText] = useState(project.subPlots.join('\n'));
  const [episodePrompt, setEpisodePrompt] = useState('');
  const [episodeProvider, setEpisodeProvider] = useState<
    'auto' | 'gemini' | 'openai' | 'hikaya-local'
  >('auto');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Unified AI Workbench state
  const [aiTask, setAiTask] = useState<
    'analyze' | 'write' | 'rewrite' | 'summarize' | 'generate' | 'review' | 'code' | 'chat'
  >('analyze');
  const [aiChoice, setAiChoice] = useState<'auto' | 'gemini' | 'openai' | 'both' | 'hikaya-local'>(
    'auto',
  );
  const [aiInput, setAiInput] = useState('');
  const [aiResults, setAiResults] = useState<any[] | null>(null);
  const [aiFailoverBanner, setAiFailoverBanner] = useState<string | null>(null);
  const [aiRunning, setAiRunning] = useState(false);

  // Non-destructive AI Script Reviewer
  const [scriptReview, setScriptReview] = useState<ScriptReviewReport | null>(null);
  const [reviewingScript, setReviewingScript] = useState(false);

  const handleSave = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await onSaveProject({
        ...project,
        premise,
        mainPlot,
        subPlots: subPlotsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setStatusMsg('تم حفظ بنية القصة بنجاح.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenEpisode = async () => {
    if (!episodePrompt.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await onGenerateEpisode(episodePrompt.trim(), episodeProvider);
      setEpisodePrompt('');
      setStatusMsg('تم توليد الحلقة الجديدة وربطها باستمرارية الأحداث.');
    } catch (err: any) {
      setStatusMsg(err?.message || 'تعذر توليد الحلقة.');
    } finally {
      setBusy(false);
    }
  };

  const runScriptReview = async (includeAiCritique: boolean) => {
    const firstEp = project.episodes[0];
    if (!firstEp) return;
    setReviewingScript(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
      const res = await fetch(
        `/api/studio/projects/${project.id}/episodes/${firstEp.id}/script-review`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ includeAiCritique }),
        },
      );
      if (res.ok) {
        const data = await res.json();
        setScriptReview(data.review ?? null);
      }
    } finally {
      setReviewingScript(false);
    }
  };

  const runUnifiedTask = async () => {
    if (!aiInput.trim()) return;
    setAiRunning(true);
    setAiResults(null);
    setAiFailoverBanner(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
      const res = await fetch('/api/ai/run', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          provider: aiChoice,
          task: aiTask,
          prompt: aiInput.trim(),
          projectId: project.id,
          data: {
            projectTitle: project.title,
            premise: project.premise,
            characters: project.characters.map((c) => c.name),
          },
        }),
      });
      const data = await res.json();
      setAiResults(data.results ?? [{ provider: aiChoice, ok: false, error: data.error }]);
      if (data.failoverUsed && data.usedProvider && data.usedProvider !== 'none') {
        setAiFailoverBanner(`تم تفعيل التحويل التلقائي (Failover) وإكمال المهمة عبر ${String(data.usedProvider).toUpperCase()}.`);
      } else if (data.pausedTask) {
        setAiFailoverBanner('تعذر التنفيذ على المزودات النشطة — تم حفظ المهمة في قائمة المهام الموقوفة لإعادة الاستئناف من AI Providers Management.');
      }
    } catch (err: any) {
      setAiResults([{ provider: aiChoice, ok: false, error: err?.message || 'فشل الاتصال بالخادم.' }]);
    } finally {
      setAiRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-100">استوديو الذكاء القصصي (Story Studio)</h2>
          <p className="text-sm text-slate-400">
            تحرير الحبكة الرئيسية والفرعية وتوليد الحلقات وتشغيل محرك Multi-Provider AI (Google Gemini / OpenAI ChatGPT).
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Save className="w-4 h-4" />
          <span>حفظ القصة</span>
        </button>
      </div>

      {statusMsg && (
        <div className="rounded-md border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">الفكرة الأساسية (Premise)</label>
            <textarea
              rows={3}
              value={premise}
              onChange={(e) => setPremise(e.target.value)}
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">الحبكة الرئيسية (Main Plot)</label>
            <textarea
              rows={4}
              value={mainPlot}
              onChange={(e) => setMainPlot(e.target.value)}
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              الحبكات الفرعية (سطر لكل حبكة)
            </label>
            <textarea
              rows={4}
              value={subPlotsText}
              onChange={(e) => setSubPlotsText(e.target.value)}
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
          <h3 className="font-semibold text-amber-400">توزيع الأحداث وتوليد حلقة جديدة</h3>
          <div className="space-y-2">
            {project.episodes.map((ep) => (
              <div
                key={ep.id}
                className="flex items-center justify-between rounded-md border border-slate-800 bg-slate-950 px-3 py-2.5 text-xs"
              >
                <div>
                  <span className="font-mono text-sky-400">S{ep.seasonNumber}E{ep.episodeNumber}</span>
                  <span className="mx-2 text-slate-500">·</span>
                  <span className="font-medium text-slate-100">{ep.title}</span>
                </div>
                <span className="text-slate-400 font-mono">{ep.scenes.length} مشاهد</span>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-800/80 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-300">
                توليد الحلقة رقم {project.episodes.length + 1}
              </label>
              <select
                value={episodeProvider}
                onChange={(e) =>
                  setEpisodeProvider(
                    e.target.value as 'auto' | 'gemini' | 'openai' | 'hikaya-local',
                  )
                }
                className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200"
              >
                <option value="auto">تلقائي مع Failover (Auto)</option>
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI ChatGPT</option>
                <option value="hikaya-local">نموذج حكاية المحلي (HIKAYA Local)</option>
              </select>
            </div>
            <textarea
              rows={3}
              value={episodePrompt}
              onChange={(e) => setEpisodePrompt(e.target.value)}
              placeholder="اكتب هدف الحلقة وأهم الأحداث الجديدة..."
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
            <button
              type="button"
              disabled={busy || !episodePrompt.trim()}
              onClick={handleGenEpisode}
              className="inline-flex items-center gap-2 rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              <span>{busy ? 'جاري التوليد...' : 'توليد سيناريو وStoryboard الحلقة'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Non-destructive AI Script Reviewer */}
      <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-emerald-400 flex items-center gap-2">
              <BookCheck className="w-4 h-4" />
              <span>مراجع النص القصصي (AI Script Reviewer — غير تدميري)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              يفحص تسلسل الأحداث، الإيقاع الزمني، وتناسق اللهجات والترجمات دون تعديل القصة تلقائياً.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={reviewingScript}
              onClick={() => void runScriptReview(false)}
              className="rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
            >
              {reviewingScript ? 'جاري المراجعة...' : 'فحص النص محلياً'}
            </button>
            <button
              type="button"
              disabled={reviewingScript}
              onClick={() => void runScriptReview(true)}
              className="rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              مراجعة مع نقد AI
            </button>
          </div>
        </div>

        {scriptReview && (
          <div className="rounded border border-slate-800 bg-slate-950 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
              <span className="text-emerald-400 font-bold">
                Script Score: {scriptReview.scriptScore}% · {scriptReview.mode}
              </span>
              <span className="text-slate-400">{scriptReview.pacingSummary}</span>
            </div>
            {scriptReview.strengths.length > 0 && (
              <div className="text-emerald-200 space-y-0.5">
                {scriptReview.strengths.map((st, idx) => (
                  <div key={idx}>• {st}</div>
                ))}
              </div>
            )}
            {scriptReview.issues.length > 0 && (
              <div className="space-y-1 text-amber-200">
                {scriptReview.issues.map((iss, idx) => (
                  <div key={idx}>
                    [{iss.severity.toUpperCase()} · {iss.category}] {iss.message} —{' '}
                    <span className="text-sky-300">{iss.recommendation}</span>
                  </div>
                ))}
              </div>
            )}
            {scriptReview.aiCritique && (
              <div className="rounded border border-sky-500/30 bg-sky-500/10 p-3 text-slate-200 whitespace-pre-wrap">
                {scriptReview.aiCritique}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Unified AI Workbench: Google Gemini + OpenAI ChatGPT */}
      <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-sky-400">
              محرك الذكاء متعدد المزوّدات (Google Gemini / OpenAI ChatGPT)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              قراءة وتحليل وكتابة ومراجعة وبرمجة عبر الخادم الخلفي مع التحويل التلقائي (Failover) أو التشغيل المتوازي.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={aiTask}
              onChange={(e) => setAiTask(e.target.value as typeof aiTask)}
              className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
            >
              <option value="analyze">قراءة وتحليل (Analyze)</option>
              <option value="write">كتابة إبداعية وسيناريو (Write)</option>
              <option value="rewrite">إعادة صياغة (Rewrite)</option>
              <option value="summarize">تلخيص (Summarize)</option>
              <option value="generate">توليد محتوى (Generate)</option>
              <option value="review">مراجعة وتحسين (Review)</option>
              <option value="code">كتابة ومراجعة الكود (Code)</option>
              <option value="chat">محادثة مباشرة (Chat)</option>
            </select>
            <select
              value={aiChoice}
              onChange={(e) => setAiChoice(e.target.value as typeof aiChoice)}
              className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
            >
              <option value="auto">تلقائي + تحويل تلقائي (Auto Failover)</option>
              <option value="both">تشغيل الاثنين معاً (Gemini + ChatGPT)</option>
              <option value="gemini">Google Gemini فقط</option>
              <option value="openai">OpenAI ChatGPT فقط</option>
              <option value="hikaya-local">نموذج حكاية المحلي (HIKAYA Local)</option>
            </select>
          </div>
        </div>

        <textarea
          rows={3}
          value={aiInput}
          onChange={(e) => setAiInput(e.target.value)}
          placeholder="أدخل النص أو البيانات لتحليلها، تلخيصها، مراجعتها، أو كتابة مشهد جديد..."
          className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
        />

        <div className="flex justify-end">
          <button
            type="button"
            disabled={aiRunning || !aiInput.trim()}
            onClick={runUnifiedTask}
            className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{aiRunning ? 'جاري التنفيذ...' : 'تشغيل عبر الخادم'}</span>
          </button>
        </div>

        {aiFailoverBanner && (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs text-amber-300">
            {aiFailoverBanner}
          </div>
        )}

        {aiResults && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
            {aiResults.map((res, idx) => (
              <div
                key={idx}
                className="rounded-md border border-slate-800 bg-slate-950 p-4 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between font-mono">
                  <span className="text-sky-400 uppercase">
                    {res.provider} · {res.model}
                  </span>
                  <span className={res.ok ? 'text-emerald-400' : 'text-rose-400'}>
                    {res.ok ? `OK (${res.latencyMs}ms)` : `ERROR (${res.statusCode ?? 500})`}
                  </span>
                </div>
                {res.ok ? (
                  <div className="text-slate-200 whitespace-pre-wrap leading-relaxed">{res.text}</div>
                ) : (
                  <div className="text-rose-300">{res.error}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const CharacterStudioView: React.FC<{
  project: AnimeProject;
  onSaveProject: (updated: AnimeProject) => Promise<void>;
}> = ({ project, onSaveProject }) => {
  const [selectedId, setSelectedId] = useState<string>(project.characters[0]?.id ?? '');
  const [saving, setSaving] = useState(false);

  const selected =
    project.characters.find((c) => c.id === selectedId) ?? project.characters[0];

  const updateChar = (patch: Partial<CharacterIdentityProfile>) => {
    if (!selected) return;
    const nextChars = project.characters.map((c) =>
      c.id === selected.id ? { ...c, ...patch } : c,
    );
    void onSaveProject({ ...project, characters: nextChars });
  };

  const addCharacter = async () => {
    setSaving(true);
    const id = `char-${Date.now()}`;
    const newChar: CharacterIdentityProfile = {
      id,
      name: 'شخصية جديدة',
      japaneseName: 'キャラクター',
      role: 'supporting',
      narrativeAge: '21 سنة',
      speechDialect: 'العربية الفصحى السردية',
      introducedInEpisode: 1,
      introducedInScene: 1,
      appearance: 'ملامح أنمي واضحة وبنية متناسقة',
      face: 'وجه حاد وعينان لامعتان',
      eyeColor: 'أزرق',
      hair: 'شعر داكن قصير',
      outfit: 'زي تقليدي بحواف ذهبية',
      relativeHeight: '172 سم',
      voiceProfile: {
        gender: 'male',
        geminiVoiceName: 'Puck',
        tone: 'متزنة',
        pitchStyle: 'نبرة واضحة',
      },
      personality: 'هادئ وذكي',
      backstory: '',
      skills: ['المبارزة', 'التحليل'],
      knownFacts: [],
      participatedEvents: [],
      evolutionNotes: [],
      relationships: [],
      referenceSheet: {
        frontPoseDesc: 'وقفة أمامية كاملة',
        sidePoseDesc: 'منظور جانبي كامل',
        backPoseDesc: 'منظور خلفي كامل',
        expressions: ['محايد', 'غضب', 'حزن', 'فرح'],
        palette: {
          primary: '#0EA5E9',
          secondary: '#1E293B',
          hair: '#0F172A',
          eyes: '#38BDF8',
          skin: '#F2D3B9',
          accent: '#D4AF37',
        },
      },
    };
    await onSaveProject({ ...project, characters: [...project.characters, newChar] });
    setSelectedId(id);
    setSaving(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-100">استوديو الشخصيات (Character Identity Profiles)</h2>
          <p className="text-sm text-slate-400">
            تثبيت المظهر والملابس والألوان والمعرفة واللهجة وظهور الشخصية عبر جميع الحلقات.
          </p>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={addCharacter}
          className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة شخصية</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-3 space-y-2">
          {project.characters.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedId(c.id)}
              className={`w-full text-right rounded-lg border px-4 py-3 transition-colors ${
                selected?.id === c.id
                  ? 'border-sky-500 bg-sky-500/10 text-slate-100'
                  : 'border-slate-800 bg-[#0B101B] text-slate-300 hover:border-slate-700'
              }`}
            >
              <div className="font-semibold text-sm">{c.name}</div>
              <div className="text-xs text-slate-400 font-mono mt-0.5">
                {c.japaneseName} · {c.role}
              </div>
            </button>
          ))}
        </div>

        {selected && (
          <div className="lg:col-span-9 space-y-6">
            <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
                <h3 className="font-semibold text-amber-400">
                  مرجع الهوية البصرية الثابتة — {selected.name}
                </h3>
                <span className="text-xs font-mono text-slate-400">
                  ID: {selected.id} · Voice: {selected.voiceProfile.geminiVoiceName}
                </span>
              </div>
              <div className="flex flex-wrap gap-4 justify-center md:justify-start">
                <CharacterSheetSVG character={selected} view="front" size={160} />
                <CharacterSheetSVG character={selected} view="side" size={160} />
                <CharacterSheetSVG character={selected} view="back" size={160} />
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">الاسم</label>
                <input
                  type="text"
                  value={selected.name}
                  onChange={(e) => updateChar({ name: e.target.value })}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">الاسم باليابانية</label>
                <input
                  type="text"
                  value={selected.japaneseName}
                  onChange={(e) => updateChar({ japaneseName: e.target.value })}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">العمر القصصي والطول النسبي</label>
                <input
                  type="text"
                  value={`${selected.narrativeAge} — ${selected.relativeHeight}`}
                  onChange={(e) => {
                    const [age, height] = e.target.value.split('—').map((s) => s.trim());
                    updateChar({
                      narrativeAge: age || selected.narrativeAge,
                      relativeHeight: height || selected.relativeHeight,
                    });
                  }}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">لون العينين والشعر</label>
                <input
                  type="text"
                  value={`${selected.eyeColor} / ${selected.hair}`}
                  onChange={(e) => {
                    const [eye, hair] = e.target.value.split('/').map((s) => s.trim());
                    updateChar({ eyeColor: eye || selected.eyeColor, hair: hair || selected.hair });
                  }}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">أسلوب الكلام واللهجة (Speech Dialect)</label>
                <input
                  type="text"
                  value={selected.speechDialect ?? 'العربية الفصحى السردية'}
                  onChange={(e) => updateChar({ speechDialect: e.target.value })}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">أول ظهور (حلقة)</label>
                  <input
                    type="number"
                    min={1}
                    value={selected.introducedInEpisode ?? 1}
                    onChange={(e) => updateChar({ introducedInEpisode: Number(e.target.value) })}
                    className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">أول ظهور (مشهد)</label>
                  <input
                    type="number"
                    min={1}
                    value={selected.introducedInScene ?? 1}
                    onChange={(e) => updateChar({ introducedInScene: Number(e.target.value) })}
                    className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100"
                  />
                </div>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs text-slate-400 mb-1">الزي الثابت (Outfit)</label>
                <input
                  type="text"
                  value={selected.outfit}
                  onChange={(e) => updateChar({ outfit: e.target.value })}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">لون الزي الأساسي (HEX)</label>
                <input
                  type="color"
                  value={selected.referenceSheet.palette.primary}
                  onChange={(e) =>
                    updateChar({
                      referenceSheet: {
                        ...selected.referenceSheet,
                        palette: { ...selected.referenceSheet.palette, primary: e.target.value },
                      },
                    })
                  }
                  className="h-10 w-24 rounded border border-slate-700 bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">لون الشعر (HEX)</label>
                <input
                  type="color"
                  value={selected.referenceSheet.palette.hair}
                  onChange={(e) =>
                    updateChar({
                      referenceSheet: {
                        ...selected.referenceSheet,
                        palette: { ...selected.referenceSheet.palette, hair: e.target.value },
                      },
                    })
                  }
                  className="h-10 w-24 rounded border border-slate-700 bg-slate-950"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs text-slate-400 mb-1">
                  المعلومات التي تعرفها الشخصية حالياً (سطر لكل معلومة — مهم لمنع التسرب المعرفي)
                </label>
                <textarea
                  rows={3}
                  value={selected.knownFacts.join('\n')}
                  onChange={(e) =>
                    updateChar({
                      knownFacts: e.target.value
                        .split('\n')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs text-slate-400 mb-1">
                  العلاقات الدرامية (سطر لكل علاقة بصيغة: معرّف_أو_اسم : العلاقة)
                </label>
                <textarea
                  rows={2}
                  value={selected.relationships
                    .map((r) => `${r.targetCharacterId} : ${r.relation}`)
                    .join('\n')}
                  onChange={(e) =>
                    updateChar({
                      relationships: e.target.value
                        .split('\n')
                        .map((line) => line.trim())
                        .filter(Boolean)
                        .map((line) => {
                          const [rawTarget, ...rest] = line.split(':');
                          const targetKey = (rawTarget || '').trim();
                          const matchedChar = project.characters.find(
                            (c) => c.id === targetKey || c.name === targetKey,
                          );
                          const existingRel = selected.relationships.find(
                            (r) => r.targetCharacterId === targetKey,
                          );
                          return {
                            targetCharacterId: matchedChar?.id || targetKey,
                            targetName: matchedChar?.name || existingRel?.targetName || targetKey,
                            relation: rest.join(':').trim() || 'حليف',
                            trustLevel: existingRel?.trustLevel ?? 75,
                            notes: existingRel?.notes ?? '',
                          };
                        }),
                    })
                  }
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const WorldBuilderView: React.FC<{
  project: AnimeProject;
  onSaveProject: (updated: AnimeProject) => Promise<void>;
}> = ({ project, onSaveProject }) => {
  const [world, setWorld] = useState(project.world);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = async () => {
    await onSaveProject({ ...project, world });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const addLocation = () => {
    setWorld({
      ...world,
      locations: [
        ...world.locations,
        {
          id: `loc-${Date.now()}`,
          name: 'موقع جديد',
          type: 'معلم',
          description: 'وصف الموقع الجغرافي والهندسي',
          lightingMood: 'إضاءة درامية',
          atmosphereColor: '#0F172A',
        },
      ],
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-100">بناء العالم والقوانين (World Builder)</h2>
          <p className="text-sm text-slate-400">
            تاريخ العالم، الجغرافيا، القوانين الداخلية، والمواقع المعتمدة للاستمرارية البصرية.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 whitespace-nowrap shrink-0"
        >
          <Save className="w-4 h-4" />
          <span>{savedNotice ? 'تم الحفظ' : 'حفظ العالم'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1">اسم العالم</label>
            <input
              type="text"
              value={world.worldName}
              onChange={(e) => setWorld({ ...world, worldName: e.target.value })}
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">الجغرافيا والتضاريس</label>
            <textarea
              rows={3}
              value={world.geography}
              onChange={(e) => setWorld({ ...world, geography: e.target.value })}
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">القوانين الداخلية للعالم (سطر لكل قانون)</label>
            <textarea
              rows={4}
              value={world.internalRules.join('\n')}
              onChange={(e) =>
                setWorld({
                  ...world,
                  internalRules: e.target.value
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-amber-400">المواقع الجغرافية والخلفيات</h3>
            <button
              type="button"
              onClick={addLocation}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:border-sky-500 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة موقع</span>
            </button>
          </div>
          <div className="space-y-3">
            {world.locations.map((loc, idx) => (
              <div key={loc.id} className="rounded-md border border-slate-800 bg-slate-950 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={loc.name}
                    onChange={(e) => {
                      const next = [...world.locations];
                      next[idx] = { ...loc, name: e.target.value };
                      setWorld({ ...world, locations: next });
                    }}
                    className="bg-transparent font-semibold text-sm text-sky-300 focus:outline-none w-full"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setWorld({
                        ...world,
                        locations: world.locations.filter((l) => l.id !== loc.id),
                      })
                    }
                    className="text-slate-500 hover:text-rose-400"
                    aria-label="حذف الموقع"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={loc.description}
                  onChange={(e) => {
                    const next = [...world.locations];
                    next[idx] = { ...loc, description: e.target.value };
                    setWorld({ ...world, locations: next });
                  }}
                  className="w-full rounded border border-slate-800 bg-[#070B14] px-2.5 py-1.5 text-xs text-slate-300"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
