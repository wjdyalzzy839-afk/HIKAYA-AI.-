import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Film,
  Layers,
  Plus,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  AnimeProject,
  Phase1AuditReport,
  ProductionJob,
  StudioSectionId,
} from '../studio/types.ts';

interface DashboardViewProps {
  project: AnimeProject;
  audit: Phase1AuditReport | null;
  jobs: ProductionJob[];
  geminiConfigured: boolean;
  onNavigate: (section: StudioSectionId) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  project,
  audit,
  jobs,
  geminiConfigured,
  onNavigate,
}) => {
  const activeEpisode = project.episodes[0];
  const totalScenes = project.episodes.reduce((acc, ep) => acc + ep.scenes.length, 0);
  const totalShots = project.episodes.reduce(
    (acc, ep) => acc + ep.scenes.reduce((sAcc, s) => sAcc + s.shots.length, 0),
    0,
  );
  const totalDialogues = project.episodes.reduce(
    (acc, ep) => acc + ep.scenes.reduce((sAcc, s) => sAcc + s.dialogues.length, 0),
    0,
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-6 border-b border-slate-800/80 pb-6">
        <div className="space-y-2 max-w-3xl">
          <div className="flex items-center gap-2 text-xs text-amber-400 font-mono">
            <span>HIKAYA-STUDIO-GOOGLE-V5</span>
            <span aria-hidden="true">·</span>
            <span>{project.genre}</span>
            <span aria-hidden="true">·</span>
            <span>{geminiConfigured ? 'Gemini API متصل' : 'وضع محلي بدون مفتاح Gemini'}</span>
          </div>
          <h2 className="text-3xl font-bold text-slate-50 tracking-tight">
            {project.title}
          </h2>
          <p className="text-sm text-sky-400 font-mono">{project.japaneseTitle}</p>
          <p className="text-sm text-slate-300 leading-relaxed">{project.premise}</p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('animation')}
            className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0"
          >
            <Film className="w-4 h-4" />
            <span>معاينة الحلقة</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('new-project')}
            className="inline-flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm font-medium text-amber-300 hover:bg-amber-500/20 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>مشروع جديد</span>
          </button>
        </div>
      </div>

      {/* Key Studio Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-4">
          <div className="text-xs text-slate-400">الشخصيات الموثقة</div>
          <div className="mt-1 text-2xl font-bold font-mono text-sky-400">
            {project.characters.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Character Identity Profiles</div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-4">
          <div className="text-xs text-slate-400">الحلقات والمشاهد</div>
          <div className="mt-1 text-2xl font-bold font-mono text-slate-100">
            {project.episodes.length} / {totalScenes}
          </div>
          <div className="mt-1 text-xs text-slate-500">{totalShots} لقطة Storyboard</div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-4">
          <div className="text-xs text-slate-400">حوارات يابانية + Lip-Sync</div>
          <div className="mt-1 text-2xl font-bold font-mono text-amber-400">
            {totalDialogues}
          </div>
          <div className="mt-1 text-xs text-slate-500">مع ترجمة عربية وإنجليزية</div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-4">
          <div className="text-xs text-slate-400">الملفات الأصلية المحمية</div>
          <div className="mt-1 text-2xl font-bold font-mono text-emerald-400">
            {audit?.summary.originalFilesPreserved ?? 16}
          </div>
          <div className="mt-1 text-xs text-slate-500">محفوظة دون حذف أو تدريب</div>
        </div>
      </div>

      {/* Production Pipeline Stages */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-slate-100">مسار الإنتاج المتكامل</h3>
          <span className="text-xs text-slate-400">
            الفكرة ← القصة ← الشخصيات ← السيناريو ← Storyboard ← التحريك ← الصوت ← المونتاج ← التصدير
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('story')}
            className="text-right rounded-lg border border-slate-800 bg-[#0B101B] p-4 hover:border-sky-500/50 transition-colors"
          >
            <div className="flex items-center justify-between text-sky-400">
              <Sparkles className="w-5 h-5" />
              <ArrowLeft className="w-4 h-4" />
            </div>
            <div className="mt-3 font-semibold text-slate-100">1. الذكاء القصصي وبناء العالم</div>
            <p className="mt-1 text-xs text-slate-400">
              {project.world.worldName} · {project.world.locations.length} مواقع · {project.world.internalRules.length} قوانين
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('characters')}
            className="text-right rounded-lg border border-slate-800 bg-[#0B101B] p-4 hover:border-sky-500/50 transition-colors"
          >
            <div className="flex items-center justify-between text-amber-400">
              <Users className="w-5 h-5" />
              <ArrowLeft className="w-4 h-4" />
            </div>
            <div className="mt-3 font-semibold text-slate-100">2. الشخصيات والاستمرارية</div>
            <p className="mt-1 text-xs text-slate-400">
              هويات بصرية ثابتة، ذاكرة معرفة، ومرجع أمامي/جانبي/خلفي
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('qc')}
            className="text-right rounded-lg border border-slate-800 bg-[#0B101B] p-4 hover:border-sky-500/50 transition-colors"
          >
            <div className="flex items-center justify-between text-emerald-400">
              <CheckCircle2 className="w-5 h-5" />
              <ArrowLeft className="w-4 h-4" />
            </div>
            <div className="mt-3 font-semibold text-slate-100">3. مراقبة الجودة والتصدير</div>
            <p className="mt-1 text-xs text-slate-400">
              {activeEpisode?.qcReport
                ? `آخر فحص جودة: ${activeEpisode.qcReport.overallScore}%`
                : '15 فحصاً قياسياً + بوابة تصدير + MP4/ZIP/SRT'}
            </p>
          </button>
        </div>
      </div>

      {/* Recent Jobs & Audit Honesty Note */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-slate-100 flex items-center gap-2">
              <Layers className="w-4 h-4 text-sky-400" />
              <span>سجل المهام الإنتاجية (Job Manager)</span>
            </h3>
            <span className="font-mono text-xs text-slate-400">{jobs.length} مهام</span>
          </div>

          {jobs.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">لا توجد مهام منفذة بعد.</p>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {jobs.slice(0, 6).map((job) => (
                <div key={job.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="font-medium text-slate-200">{job.stage}</div>
                    <div className="text-slate-400 mt-0.5">{job.message}</div>
                  </div>
                  <div className="font-mono text-left shrink-0">
                    <span
                      className={
                        job.status === 'completed'
                          ? 'text-emerald-400'
                          : job.status === 'failed'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                      }
                    >
                      {job.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-slate-100 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-amber-400" />
              <span>ملخص فحص المرحلة الأولى وحماية الأصول</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-xs text-sky-400 hover:underline whitespace-nowrap shrink-0"
            >
              التقرير الكامل
            </button>
          </div>
          <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
            {(audit?.findings.reusedAssets ?? []).map((item, idx) => (
              <li key={idx}>• {item}</li>
            ))}
            {(audit?.findings.externalOrPaidModelsNeeded ?? []).map((item, idx) => (
              <li key={idx} className="text-amber-300/90">
                • {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};

interface NewProjectViewProps {
  geminiConfigured: boolean;
  openaiConfigured: boolean;
  onCreateProject: (payload: {
    mode: 'auto' | 'gemini' | 'openai' | 'hikaya-local' | 'local';
    title: string;
    japaneseTitle: string;
    genre: string;
    premise: string;
  }) => Promise<void>;
}

export const NewProjectView: React.FC<NewProjectViewProps> = ({
  geminiConfigured,
  openaiConfigured,
  onCreateProject,
}) => {
  const [title, setTitle] = useState('');
  const [japaneseTitle, setJapaneseTitle] = useState('');
  const [genre, setGenre] = useState('خيال تاريخي ومغامرة');
  const [premise, setPremise] = useState('');
  const [mode, setMode] = useState<'auto' | 'gemini' | 'openai' | 'hikaya-local' | 'local'>(
    geminiConfigured || openaiConfigured ? 'auto' : 'hikaya-local',
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!premise.trim()) {
      setError('يرجى كتابة الفكرة الأساسية للمشروع.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onCreateProject({ mode, title, japaneseTitle, genre, premise });
    } catch (err: any) {
      setError(err?.message || 'حدث خطأ أثناء إنشاء المشروع.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="border-b border-slate-800/80 pb-4">
        <h2 className="text-2xl font-bold text-slate-100">إنشاء مشروع أنمي جديد</h2>
        <p className="text-sm text-slate-400 mt-1">
          ابدأ عبر التحويل التلقائي (Google Gemini / OpenAI ChatGPT)، أو نموذج حكاية المحلي (HIKAYA Local)، أو قالب يدوي بدون استدعاء API.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5 rounded-lg border border-slate-800 bg-[#0B101B] p-6">
        <div className="flex flex-wrap items-center gap-2 p-1 bg-slate-900 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setMode('auto')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'auto'
                ? 'bg-violet-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            تلقائي (Auto Failover)
          </button>
          <button
            type="button"
            onClick={() => setMode('gemini')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'gemini'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Google Gemini
          </button>
          <button
            type="button"
            onClick={() => setMode('openai')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'openai'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            OpenAI ChatGPT
          </button>
          <button
            type="button"
            onClick={() => setMode('hikaya-local')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'hikaya-local'
                ? 'bg-cyan-400 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            نموذج حكاية المحلي (HIKAYA Local)
          </button>
          <button
            type="button"
            onClick={() => setMode('local')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'local'
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            قالب يدوي (بدون API)
          </button>
        </div>

        {mode === 'hikaya-local' && (
          <div className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-4 py-2.5 text-xs text-cyan-200 leading-relaxed">
            يعتمد نموذج حكاية المحلي على قاعدة المعارف الموثقة (<span className="font-mono">data/knowledge.json</span>) ومحرك التقطيع <span className="font-mono">HikayaTokenizer</span> لبناء مسودة أولية مترابطة من 3 مشاهد مجاناً دون الحاجة لمفاتيح خارجية (قدرته الإبداعية أقل من Gemini/OpenAI).
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              اسم المسلسل (اختياري مع الذكاء الاصطناعي)
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثال: فرسان القمر الأزرق"
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              التصنيف (Genre)
            </label>
            <input
              type="text"
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        {(mode === 'local' || mode === 'hikaya-local') && (
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              العنوان الياباني
            </label>
            <input
              type="text"
              value={japaneseTitle}
              onChange={(e) => setJapaneseTitle(e.target.value)}
              placeholder="青い月の騎士"
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 font-mono focus:border-sky-500 focus:outline-none"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            الفكرة الأصلية للأنمي (Premise)
          </label>
          <textarea
            rows={5}
            value={premise}
            onChange={(e) => setPremise(e.target.value)}
            placeholder="اكتب فكرة القصة، الصراع الرئيسي، والبيئة التاريخية أو الخيالية..."
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 leading-relaxed focus:border-sky-500 focus:outline-none"
          />
        </div>

        {error && (
          <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-3">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4" />
            <span>
              {submitting
                ? 'جاري بناء المشروع...'
                : mode === 'local'
                  ? 'إنشاء القالب اليدوي محلياً'
                  : mode === 'hikaya-local'
                    ? 'توليد مسودة عبر نموذج حكاية المحلي'
                    : mode === 'auto'
                      ? 'توليد المسلسل عبر التحويل التلقائي (Multi-Provider)'
                      : `توليد المسلسل عبر ${mode === 'openai' ? 'OpenAI ChatGPT' : 'Google Gemini'}`}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
