import React, { useEffect, useState } from 'react';
import {
  Archive,
  BookOpen,
  CheckCircle2,
  Database,
  Download,
  FileText,
  FolderOpen,
  Lock,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import type {
  AIProviderInfo,
  AnimeProject,
  Episode,
  Phase1AuditReport,
  ProductionJob,
} from '../studio/types.ts';

export const ExportCenterView: React.FC<{ project: AnimeProject; activeEpisode: Episode }> = ({
  project,
  activeEpisode,
}) => {
  const downloadProjectJson = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800/80 pb-4">
        <h2 className="text-2xl font-bold text-slate-100">مركز التصدير (Export Center)</h2>
        <p className="text-sm text-slate-400">
          تصدير حزمة المشروع الكاملة بصيغة ZIP (تتضمن السيناريو، الشخصيات، الاستمرارية، ملفات الصوت WAV، وتقارير الجودة) مع ملفات الترجمة SRT.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-lg border border-amber-500/40 bg-[#0B101B] p-6 space-y-4">
          <div className="flex items-center gap-2 text-amber-400 font-semibold">
            <Archive className="w-5 h-5" />
            <span>حزمة المشروع النهائية (ZIP Bundle)</span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            يجمع ملف ZIP الحقيقي جميع بيانات المشروع والشخصيات والعالم والسيناريو وترجمات SRT الثلاث وملفات WAV اليابانية المولدة وتقارير QC.
          </p>
          <a
            href={`/api/studio/projects/${project.id}/export/zip`}
            download={`hikaya_${project.id}.zip`}
            className="inline-flex items-center gap-2 rounded-md bg-amber-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>تنزيل حزمة ZIP الكاملة</span>
          </a>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-6 space-y-4">
          <div className="flex items-center gap-2 text-sky-400 font-semibold">
            <FileText className="w-5 h-5" />
            <span>ترجمات الحلقة {activeEpisode.episodeNumber} (SRT) وملف JSON</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/studio/projects/${project.id}/episodes/${activeEpisode.id}/srt/ar`}
              className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-300 hover:bg-sky-500/20 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>ترجمة عربية (.srt)</span>
            </a>
            <a
              href={`/api/studio/projects/${project.id}/episodes/${activeEpisode.id}/srt/en`}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>English (.srt)</span>
            </a>
            <a
              href={`/api/studio/projects/${project.id}/episodes/${activeEpisode.id}/srt/ja`}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>日本語 (.srt)</span>
            </a>
            <button
              type="button"
              onClick={downloadProjectJson}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>project.json</span>
            </button>
          </div>
          <p className="text-xs text-slate-500">
            لتصدير فيديو MP4 عبر خادم FFmpeg أو تسجيل WebM من المتصفح، انتقل إلى استوديو التحريك أو المونتاج.
          </p>
        </div>
      </div>

      {(activeEpisode.renderedVideos ?? []).length > 0 && (
        <div className="rounded-lg border border-emerald-500/30 bg-[#0B101B] p-6 space-y-4">
          <div className="font-semibold text-emerald-400">
            ملفات الفيديو المُصيّرة للحلقة (FFmpeg MP4)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(activeEpisode.renderedVideos ?? []).map((vid) => (
              <div key={vid.id} className="rounded border border-slate-800 bg-slate-950 p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between font-mono text-sky-400">
                  <span>{vid.scope === 'episode' ? 'FULL EPISODE MP4' : `SCENE ${vid.sceneId}`}</span>
                  <span>
                    {vid.width}x{vid.height} · {vid.durationSec}s · {Math.round(vid.fileSizeBytes / 1024)} KB
                  </span>
                </div>
                <video controls src={vid.videoUrl} className="w-full rounded border border-slate-800 max-h-48" />
                <a
                  href={vid.videoUrl}
                  download={vid.fileName}
                  className="inline-flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تنزيل {vid.fileName}</span>
                </a>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

interface LibraryCoreProps {
  projects: AnimeProject[];
  activeProjectId: string;
  onSelectProject: (id: string) => void;
  onDeleteProject: (id: string) => Promise<void>;
}

export const ProjectLibraryAndCoreView: React.FC<LibraryCoreProps> = ({
  projects,
  activeProjectId,
  onSelectProject,
  onDeleteProject,
}) => {
  const [question, setQuestion] = useState('ما هو موقع اليمن أو مملكة سبأ؟');
  const [qaResult, setQaResult] = useState<any>(null);
  const [knowledgeRecords, setKnowledgeRecords] = useState<any[]>([]);
  const [auditLog, setAuditLog] = useState<any[]>([]);
  const [reviewer, setReviewer] = useState('HIKAYA Studio Reviewer');
  const [reviewNote, setReviewNote] = useState('تمت مطابقة المعلومة مع رابط المصدر.');
  const [confirmVerify, setConfirmVerify] = useState(false);

  const [memContent, setMemContent] = useState('');
  const [memories, setMemories] = useState<any[]>([]);
  const [tokText, setTokText] = useState('تقع اليمن في جنوب غرب شبه الجزيرة العربية.');
  const [tokEncoded, setTokEncoded] = useState<{ tokens: string[]; ids: number[] } | null>(null);
  const [corpusInfo, setCorpusInfo] = useState<{
    vocabSize: number;
    trainingLines: string[];
    modelConfig: any;
  } | null>(null);

  const loadKnowledgeAndMemory = async () => {
    const [kRes, mRes, tRes] = await Promise.all([
      fetch('/api/knowledge'),
      fetch('/api/memories'),
      fetch('/api/tokenizer/vocab'),
    ]);
    const kData = await kRes.json();
    const mData = await mRes.json();
    const tData = await tRes.json();
    setKnowledgeRecords(kData.records ?? []);
    setAuditLog(kData.auditLog ?? []);
    setMemories(mData.items ?? []);
    setCorpusInfo(tData);
  };

  useEffect(() => {
    void loadKnowledgeAndMemory();
  }, []);

  const askQA = async () => {
    const res = await fetch('/api/qa/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, top_k: 5 }),
    });
    setQaResult(await res.json());
  };

  const addMemory = async () => {
    if (!memContent.trim()) return;
    await fetch('/api/qa/remember', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: memContent, category: 'تاريخ' }),
    });
    setMemContent('');
    await loadKnowledgeAndMemory();
  };

  const updateKnowledgeStatus = async (id: string, newStatus: string) => {
    const res = await fetch(`/api/knowledge/${id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        new_status: newStatus,
        reviewer,
        note: reviewNote,
        confirm_review: confirmVerify,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setQaResult({ error: data.error });
      return;
    }
    await loadKnowledgeAndMemory();
  };

  const runEncode = async () => {
    const res = await fetch('/api/tokenizer/encode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: tokText }),
    });
    setTokEncoded(await res.json());
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-800/80 pb-4">
        <h2 className="text-2xl font-bold text-slate-100">مكتبة المشاريع + محرك حكاية الأصلي</h2>
        <p className="text-sm text-slate-400">
          إدارة مشاريع الأنمي المحفوظة مع واجهة تشغيل كاملة لمحرك المعرفة والذاكرة والمُقطِّع اللغوي الأصلي.
        </p>
      </div>

      {/* Saved Projects */}
      <div className="space-y-3">
        <h3 className="font-semibold text-amber-400 flex items-center gap-2">
          <FolderOpen className="w-4 h-4" />
          <span>مشاريع الاستوديو ({projects.length})</span>
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map((p) => (
            <div
              key={p.id}
              className={`rounded-lg border p-4 flex items-start justify-between gap-4 ${
                p.id === activeProjectId
                  ? 'border-sky-500 bg-sky-500/10'
                  : 'border-slate-800 bg-[#0B101B]'
              }`}
            >
              <div className="space-y-1">
                <div className="font-semibold text-slate-100">{p.title}</div>
                <div className="text-xs font-mono text-sky-400">
                  {p.japaneseTitle} · {p.episodes.length} حلقات · {p.characters.length} شخصيات
                </div>
                <p className="text-xs text-slate-400 line-clamp-2">{p.premise}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectProject(p.id)}
                  className="rounded border border-sky-500/40 px-3 py-1.5 text-xs text-sky-300 hover:bg-sky-500/20 whitespace-nowrap shrink-0"
                >
                  {p.id === activeProjectId ? 'نشط' : 'فتح'}
                </button>
                {projects.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteProject(p.id)}
                    className="rounded border border-slate-700 p-1.5 text-slate-400 hover:text-rose-400"
                    aria-label="حذف المشروع"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Original HIKAYA Knowledge & QA Engine */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
          <h3 className="font-semibold text-sky-400 flex items-center gap-2">
            <Search className="w-4 h-4" />
            <span>محرك البحث والأسئلة وتقييم المصادر (KnowledgeQA + Evaluator)</span>
          </h3>
          <div className="flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
            <button
              type="button"
              onClick={askQA}
              className="rounded bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 whitespace-nowrap shrink-0"
            >
              بحث وتقييم
            </button>
          </div>
          {qaResult?.error && (
            <div className="text-xs text-rose-400">{qaResult.error}</div>
          )}
          {qaResult?.answer && (
            <div className="space-y-2 text-xs border-t border-slate-800 pt-3">
              <div className="flex items-center justify-between text-amber-300">
                <span>{qaResult.answer.message}</span>
                <span className="font-mono">
                  Evaluator Score: {qaResult.evaluation?.score ?? 0}%
                </span>
              </div>
              {(qaResult.answer.results ?? []).map((r: any) => (
                <div key={r.id} className="rounded border border-slate-800 bg-slate-950 p-3 space-y-1">
                  <div className="font-medium text-slate-100">{r.fact}</div>
                  <div className="text-slate-400 font-mono">
                    {r.id} · {r.status} · score={r.score} · {r.origin}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
          <h3 className="font-semibold text-amber-400 flex items-center gap-2">
            <Database className="w-4 h-4" />
            <span>مخزن الذاكرة (HikayaMemory) — {memories.length} سجل</span>
          </h3>
          <div className="flex gap-2">
            <input
              type="text"
              value={memContent}
              onChange={(e) => setMemContent(e.target.value)}
              placeholder="أضف معلومة تاريخية أو جغرافية جديدة للذاكرة..."
              className="flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
            <button
              type="button"
              onClick={addMemory}
              className="inline-flex items-center gap-1 rounded bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>حفظ</span>
            </button>
          </div>
          <div className="space-y-2 max-h-44 overflow-y-auto text-xs">
            {memories.map((m) => (
              <div key={m.id} className="rounded border border-slate-800 bg-slate-950 px-3 py-2">
                <div className="text-slate-200">{m.content}</div>
                <div className="text-slate-500 font-mono mt-0.5">
                  {m.category} · {m.status}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Knowledge Manager & Tokenizer */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
          <h3 className="font-semibold text-slate-100 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>إدارة وتوثيق قاعدة المعرفة (KnowledgeManager)</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={reviewer}
              onChange={(e) => setReviewer(e.target.value)}
              placeholder="اسم المراجع"
              className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
            />
            <label className="inline-flex items-center gap-1.5 text-slate-300">
              <input
                type="checkbox"
                checked={confirmVerify}
                onChange={(e) => setConfirmVerify(e.target.checked)}
              />
              <span>تأكيد المراجعة للاعتماد (verified)</span>
            </label>
          </div>
          <input
            type="text"
            value={reviewNote}
            onChange={(e) => setReviewNote(e.target.value)}
            placeholder="ملاحظة المراجعة"
            className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
          />
          <div className="space-y-2">
            {knowledgeRecords.map((rec) => (
              <div key={rec.id} className="rounded border border-slate-800 bg-slate-950 p-3 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sky-400">{rec.id} · {rec.status}</span>
                  <button
                    type="button"
                    onClick={() => updateKnowledgeStatus(rec.id, 'verified')}
                    className="rounded border border-emerald-500/40 px-2.5 py-1 text-emerald-300 hover:bg-emerald-500/15 whitespace-nowrap shrink-0"
                  >
                    اعتماد (verify)
                  </button>
                </div>
                <div className="text-slate-200">{rec.fact}</div>
                <div className="text-slate-500 font-mono truncate">{rec.source_url}</div>
              </div>
            ))}
          </div>
          {auditLog.length > 0 && (
            <div className="text-[11px] font-mono text-slate-400 pt-2 border-t border-slate-800">
              آخر تدقيق: {auditLog[0].record_id} ({auditLog[0].old_status} → {auditLog[0].new_status})
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
          <h3 className="font-semibold text-slate-100 flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-sky-400" />
            <span>المُقطِّع اللغوي العربي (HikayaTokenizer) والنموذج الأصلي</span>
          </h3>
          {corpusInfo && (
            <div className="text-xs font-mono text-slate-400">
              Vocab: {corpusInfo.vocabSize} tokens · Training lines: {corpusInfo.trainingLines.length} ·
              Weights preserved: {String(corpusInfo.modelConfig.weightsPreserved)} (hikaya_model.pt)
            </div>
          )}
          <div className="flex gap-2">
            <input
              type="text"
              value={tokText}
              onChange={(e) => setTokText(e.target.value)}
              className="flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
            />
            <button
              type="button"
              onClick={runEncode}
              className="rounded bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0"
            >
              تقطيع (Encode)
            </button>
          </div>
          {tokEncoded && (
            <div className="rounded border border-slate-800 bg-slate-950 p-3 text-xs font-mono space-y-1">
              <div className="text-sky-300">Tokens: {tokEncoded.tokens.join(' | ')}</div>
              <div className="text-amber-300">IDs: [{tokEncoded.ids.join(', ')}]</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const SettingsAndAuditView: React.FC<{
  audit: Phase1AuditReport | null;
  providers: AIProviderInfo[];
  jobs: ProductionJob[];
  envStatus: {
    port: number;
    host: string;
    nodeEnv: string;
    geminiConfigured: boolean;
    openaiConfigured: boolean;
    internalSecretSource: string;
    geminiTextModel: string;
    geminiTtsModel: string;
    openaiModel: string;
    openaiBaseUrl: string;
    defaultProvider: string;
  } | null;
}> = ({ audit, providers, jobs, envStatus }) => {
  const [testingTarget, setTestingTarget] = useState<'openai' | 'gemini' | 'both' | null>(null);
  const [testResults, setTestResults] = useState<any[] | null>(null);

  const runLiveTest = async (target: 'openai' | 'gemini' | 'both') => {
    setTestingTarget(target);
    setTestResults(null);
    try {
      const res = await fetch('/api/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target }),
      });
      const data = await res.json();
      setTestResults(data.results ?? []);
    } finally {
      setTestingTarget(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-800/80 pb-4">
        <h2 className="text-2xl font-bold text-slate-100">الإعدادات، مزودو الذكاء الاصطناعي، وتقرير المرحلة الأولى</h2>
        <p className="text-sm text-slate-400">
          إدارة حالة متغيرات البيئة في الخادم واختبار اتصال Google Gemini وOpenAI ChatGPT بشفافية تامة.
        </p>
      </div>

      {/* Safe Server Environment Status & Live Provider Test */}
      <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-amber-400">حالة متغيرات البيئة والمفاتيح بالخادم (Server Secrets Status)</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              تُقرأ المفاتيح السرية من بيئة الخادم أو الخزنة المشفرة (AI Providers Management) ولا تُمرّر أبداً إلى المتصفح.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={testingTarget !== null}
              onClick={() => runLiveTest('gemini')}
              className="rounded-md border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {testingTarget === 'gemini' ? 'جاري اختبار Gemini...' : 'اختبار Gemini'}
            </button>
            <button
              type="button"
              disabled={testingTarget !== null}
              onClick={() => runLiveTest('openai')}
              className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {testingTarget === 'openai' ? 'جاري اختبار OpenAI...' : 'اختبار OpenAI'}
            </button>
            <button
              type="button"
              disabled={testingTarget !== null}
              onClick={() => runLiveTest('both')}
              className="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {testingTarget === 'both' ? 'جاري الاختبار...' : 'اختبار كليهما'}
            </button>
          </div>
        </div>

        {envStatus && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-mono">
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-500">HOST : PORT</div>
              <div className="text-slate-100 mt-1">{envStatus.host}:{envStatus.port}</div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-500">GEMINI_API_KEY</div>
              <div className={`mt-1 ${envStatus.geminiConfigured ? 'text-emerald-400' : 'text-amber-400'}`}>
                {envStatus.geminiConfigured ? 'CONFIGURED' : 'NOT SET'}
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-500">OPENAI_API_KEY</div>
              <div className={`mt-1 ${envStatus.openaiConfigured ? 'text-emerald-400' : 'text-amber-400'}`}>
                {envStatus.openaiConfigured ? 'CONFIGURED' : 'NOT SET'}
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-500">GEMINI_TEXT_MODEL</div>
              <div className="text-slate-200 mt-1">{envStatus.geminiTextModel}</div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-500">OPENAI_MODEL</div>
              <div className="text-slate-200 mt-1">{envStatus.openaiModel}</div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-500">INTERNAL_SECRET / VAULT</div>
              <div className="text-sky-400 mt-1">{envStatus.internalSecretSource}</div>
            </div>
          </div>
        )}

        {testResults && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
            {testResults.map((r, i) => (
              <div key={i} className="rounded border border-slate-800 bg-slate-950 p-3 text-xs font-mono space-y-1">
                <div className="flex justify-between">
                  <span className="text-sky-400 uppercase">{r.provider} ({r.model})</span>
                  <span className={r.ok ? 'text-emerald-400' : 'text-rose-400'}>
                    {r.ok ? `CONNECTED (${r.latencyMs}ms)` : `FAILED (${r.statusCode ?? 503})`}
                  </span>
                </div>
                <div className="text-slate-300">{r.ok ? r.text : r.error}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* AI Provider Manager */}
      <div className="space-y-3">
        <h3 className="font-semibold text-sky-400">مدير مزودي الذكاء الاصطناعي (AI Provider Manager)</h3>
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] divide-y divide-slate-800/80">
          {providers.map((p) => (
            <div key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="space-y-1 max-w-2xl">
                <div className="font-semibold text-slate-100 flex items-center gap-2">
                  {p.requiresPaidApproval && <Lock className="w-3.5 h-3.5 text-amber-400" />}
                  <span>{p.name}</span>
                </div>
                <div className="text-slate-400">{p.notes}</div>
              </div>
              <div className="font-mono text-left shrink-0 space-y-1">
                <div className="text-slate-300">{p.modelId}</div>
                <div className={p.available ? 'text-emerald-400' : 'text-amber-400'}>
                  {p.available
                    ? 'AVAILABLE'
                    : p.requiresPaidApproval
                      ? 'LOCKED (PAID APPROVAL REQUIRED)'
                      : p.requiresGpu
                        ? 'EXTERNAL GPU REQUIRED'
                        : 'API KEY NOT SET IN SECRETS'}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Phase 1 Audit Findings */}
      {audit && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
            <h3 className="font-semibold text-amber-400">ما هو موجود ويعمل فعلياً</h3>
            <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed">
              {audit.findings.existingInOriginalRepo.map((item, i) => (
                <li key={i}>• {item}</li>
              ))}
              {audit.findings.actuallyWorkingNow.map((item, i) => (
                <li key={`w-${i}`} className="text-emerald-300">
                  • {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
            <h3 className="font-semibold text-rose-300">المفقود في المستودع الأصلي ومتطلبات الموارد</h3>
            <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed">
              {audit.findings.missingFromOriginalRepo.map((item, i) => (
                <li key={i}>• {item}</li>
              ))}
              {audit.findings.externalOrPaidModelsNeeded.map((item, i) => (
                <li key={`e-${i}`} className="text-amber-300">
                  • {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Architectural File Map */}
      {audit && (
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
          <h3 className="font-semibold text-slate-100">خريطة الملفات والوحدات ({audit.modules.length})</h3>
          <div className="divide-y divide-slate-800/70 text-xs">
            {audit.modules.map((m) => (
              <div key={m.path} className="py-2 flex items-center justify-between gap-4">
                <div>
                  <span className="font-mono text-sky-300">{m.path}</span>
                  <div className="text-slate-400 mt-0.5">{m.description}</div>
                </div>
                <span className="font-mono text-slate-300 shrink-0">{m.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Jobs History */}
      <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-2">
        <h3 className="font-semibold text-slate-100">سجل التنفيذ ({jobs.length})</h3>
        {jobs.map((j) => (
          <div key={j.id} className="text-xs font-mono text-slate-400 flex justify-between gap-4">
            <span>{j.stage} — {j.message}</span>
            <span>{j.status}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
