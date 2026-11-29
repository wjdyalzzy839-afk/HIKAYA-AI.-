import React, { useEffect, useState } from 'react';
import {
  BookCheck,
  Camera,
  CheckCircle2,
  Download,
  Film,
  Image as ImageIcon,
  Palette,
  Plus,
  Save,
  Sparkles,
} from 'lucide-react';
import type {
  AnimeProject,
  ArtDirectorReview,
  Episode,
  ScriptReviewReport,
  VideoCapabilities,
} from '../studio/types.ts';
import { AnimePlayerCanvas } from './AnimePlayerCanvas.tsx';
import { CharacterSheetSVG } from './CharacterSheetSVG.tsx';

interface ProductionProps {
  project: AnimeProject;
  activeEpisode: Episode;
  adminToken?: string | null;
  onSaveProject: (updated: AnimeProject) => Promise<void>;
}

export const ScreenplayStudioView: React.FC<ProductionProps> = ({
  project,
  activeEpisode,
  adminToken,
  onSaveProject,
}) => {
  const [selectedSceneIdx, setSelectedSceneIdx] = useState(0);
  const [reviewReport, setReviewReport] = useState<ScriptReviewReport | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const scene = activeEpisode.scenes[selectedSceneIdx] ?? activeEpisode.scenes[0];

  const updateEpisode = (nextEp: Episode) => {
    const nextEps = project.episodes.map((ep) => (ep.id === nextEp.id ? nextEp : ep));
    void onSaveProject({ ...project, episodes: nextEps });
  };

  const runScriptReview = async (includeAiCritique: boolean) => {
    setReviewBusy(true);
    setReviewError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
      const res = await fetch(
        `/api/studio/projects/${project.id}/episodes/${activeEpisode.id}/script-review`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ includeAiCritique }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'تعذر تشغيل مراجعة السيناريو.');
      }
      setReviewReport(data.review ?? null);
    } catch (err: any) {
      setReviewError(err?.message || 'فشل فحص السيناريو.');
    } finally {
      setReviewBusy(false);
    }
  };

  const addDialogue = () => {
    if (!scene) return;
    const firstChar = project.characters[0];
    const nextDialogues = [
      ...scene.dialogues,
      {
        id: `dlg-${Date.now()}`,
        characterId: firstChar?.id ?? 'char-1',
        characterName: firstChar?.name ?? 'شخصية',
        japaneseText: 'さあ、行こう！',
        romaji: 'Saa, ikou!',
        arabicSubtitle: 'هيا بنا ننطلق!',
        englishSubtitle: "Let's go!",
        emotion: 'neutral' as const,
        durationSec: 3,
        visemes: [
          { timeMs: 0, durationMs: 400, viseme: 'A' as const, openness: 0.9, emotion: 'neutral' },
          { timeMs: 400, durationMs: 400, viseme: 'I' as const, openness: 0.4, emotion: 'neutral' },
          { timeMs: 800, durationMs: 400, viseme: 'O' as const, openness: 0.8, emotion: 'neutral' },
          { timeMs: 1200, durationMs: 400, viseme: 'REST' as const, openness: 0, emotion: 'neutral' },
        ],
      },
    ];
    const nextScenes = activeEpisode.scenes.map((s) =>
      s.id === scene.id ? { ...s, dialogues: nextDialogues } : s,
    );
    updateEpisode({ ...activeEpisode, scenes: nextScenes });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-100">استوديو السيناريو والإخراج (Screenplay Studio)</h2>
          <p className="text-sm text-slate-400">
            {activeEpisode.title} · {activeEpisode.scenes.length} مشاهد
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={reviewBusy}
            onClick={() => void runScriptReview(false)}
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap shrink-0"
          >
            <BookCheck className="w-4 h-4" />
            <span>{reviewBusy ? 'جاري المراجعة...' : 'مراجعة السيناريو (AI Reviewer)'}</span>
          </button>
          {scene && (
            <button
              type="button"
              onClick={addDialogue}
              className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة سطر حوار</span>
            </button>
          )}
        </div>
      </div>

      {reviewError && (
        <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {reviewError}
        </div>
      )}

      {reviewReport && (
        <div className="rounded-lg border border-emerald-500/30 bg-[#0B101B] p-4 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
            <span className="text-emerald-400 font-bold">
              AI Script Reviewer: {reviewReport.scriptScore}% · {reviewReport.pacingSummary}
            </span>
            <button
              type="button"
              onClick={() => void runScriptReview(true)}
              disabled={reviewBusy}
              className="text-sky-400 underline"
            >
              تعميق المراجعة عبر المزوّد (AI Critique)
            </button>
          </div>
          {reviewReport.issues.map((iss, i) => (
            <div key={i} className="text-amber-200">
              • [{iss.category}] {iss.message} — <span className="text-slate-400">{iss.recommendation}</span>
            </div>
          ))}
          {reviewReport.aiCritique && (
            <div className="rounded border border-slate-800 bg-slate-950 p-3 text-slate-200 whitespace-pre-wrap">
              {reviewReport.aiCritique}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {activeEpisode.scenes.map((sc, idx) => (
          <button
            key={sc.id}
            type="button"
            onClick={() => setSelectedSceneIdx(idx)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              idx === selectedSceneIdx
                ? 'bg-sky-500 text-slate-950'
                : 'border border-slate-800 bg-[#0B101B] text-slate-300 hover:border-slate-600'
            }`}
          >
            المشهد {sc.sceneNumber}: {sc.title}
          </button>
        ))}
      </div>

      {scene && (
        <div className="space-y-5">
          <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <span className="text-xs text-slate-400">الموقع والزمن</span>
              <div className="text-sm font-semibold text-amber-300 mt-1">
                {scene.locationName} · {scene.timeOfDay}
              </div>
            </div>
            <div className="md:col-span-2">
              <span className="text-xs text-slate-400">ملخص المشهد</span>
              <p className="text-sm text-slate-200 mt-1">{scene.summary}</p>
            </div>
          </div>

          <div className="space-y-3">
            {scene.dialogues.map((dlg, dIdx) => (
              <div
                key={dlg.id}
                className="rounded-lg border border-slate-800 bg-[#0B101B] p-4 grid grid-cols-1 md:grid-cols-2 gap-3"
              >
                <div className="flex items-center justify-between md:col-span-2 border-b border-slate-800/70 pb-2">
                  <span className="text-sm font-semibold text-sky-400">{dlg.characterName}</span>
                  <span className="font-mono text-xs text-slate-400">
                    {dlg.emotion} · {dlg.durationSec}s
                  </span>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">الحوار الياباني (Japanese)</label>
                  <input
                    type="text"
                    value={dlg.japaneseText}
                    onChange={(e) => {
                      const nextDlgs = [...scene.dialogues];
                      nextDlgs[dIdx] = { ...dlg, japaneseText: e.target.value };
                      const nextScenes = activeEpisode.scenes.map((s) =>
                        s.id === scene.id ? { ...s, dialogues: nextDlgs } : s,
                      );
                      updateEpisode({ ...activeEpisode, scenes: nextScenes });
                    }}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">الترجمة العربية (Arabic Subtitle)</label>
                  <input
                    type="text"
                    value={dlg.arabicSubtitle}
                    onChange={(e) => {
                      const nextDlgs = [...scene.dialogues];
                      nextDlgs[dIdx] = { ...dlg, arabicSubtitle: e.target.value };
                      const nextScenes = activeEpisode.scenes.map((s) =>
                        s.id === scene.id ? { ...s, dialogues: nextDlgs } : s,
                      );
                      updateEpisode({ ...activeEpisode, scenes: nextScenes });
                    }}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const StoryboardStudioView: React.FC<ProductionProps> = ({
  project,
  activeEpisode,
  onSaveProject,
}) => {
  const [savedFlag, setSavedFlag] = useState(false);

  const updateShot = (
    sceneId: string,
    shotId: string,
    patch: Partial<Episode['scenes'][number]['shots'][number]>,
  ) => {
    const nextScenes = activeEpisode.scenes.map((s) =>
      s.id !== sceneId
        ? s
        : {
            ...s,
            shots: s.shots.map((sh) => (sh.id === shotId ? { ...sh, ...patch } : sh)),
          },
    );
    const nextEps = project.episodes.map((ep) =>
      ep.id === activeEpisode.id ? { ...activeEpisode, scenes: nextScenes } : ep,
    );
    void onSaveProject({ ...project, episodes: nextEps });
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 1200);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-100">لوحة القصص واللقطات (Storyboard Studio)</h2>
          <p className="text-sm text-slate-400">
            تحديد زاوية الكاميرا، الإضاءة، تعبيرات الوجه، وحركة كل إطار بدقة قبل التحريك.
          </p>
        </div>
        {savedFlag && (
          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
            <Save className="w-3.5 h-3.5" />
            <span>تم التحديث</span>
          </span>
        )}
      </div>

      <div className="space-y-6">
        {activeEpisode.scenes.map((scene) => (
          <div key={scene.id} className="space-y-3">
            <h3 className="font-semibold text-amber-400">
              المشهد {scene.sceneNumber}: {scene.title}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {scene.shots.map((shot) => (
                <div
                  key={shot.id}
                  className="rounded-lg border border-slate-800 bg-[#0B101B] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-sky-400 inline-flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5" />
                      SHOT {shot.shotNumber} · {shot.shotType}
                    </span>
                    <span className="text-slate-400">
                      {shot.cameraMovement} · {shot.durationSec}s · {shot.transition}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="text-slate-400 block mb-1">حركة الكاميرا</label>
                      <select
                        value={shot.cameraMovement}
                        onChange={(e) =>
                          updateShot(scene.id, shot.id, {
                            cameraMovement: e.target.value as typeof shot.cameraMovement,
                          })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-200"
                      >
                        <option value="static">ثابتة (static)</option>
                        <option value="pan-left">تحريك لليسار (pan-left)</option>
                        <option value="pan-right">تحريك لليمين (pan-right)</option>
                        <option value="zoom-in">تقريب (zoom-in)</option>
                        <option value="zoom-out">تبعيد (zoom-out)</option>
                        <option value="tracking">تتبع (tracking)</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">المدة (ثانية)</label>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        step={0.5}
                        value={shot.durationSec}
                        onChange={(e) =>
                          updateShot(scene.id, shot.id, { durationSec: Number(e.target.value) })
                        }
                        className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-200"
                      />
                    </div>
                  </div>

                  <div className="text-xs text-slate-300 space-y-1">
                    <div>
                      <span className="text-slate-500">الحركة:</span> {shot.characterActions}
                    </div>
                    <div>
                      <span className="text-slate-500">التعبير:</span> {shot.facialExpression}
                    </div>
                    <div>
                      <span className="text-slate-500">الإضاءة:</span> {shot.lighting}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const ImageStudioView: React.FC<{
  project: AnimeProject;
  activeEpisode: Episode;
  adminToken?: string | null;
  onRefreshProject?: (updated: AnimeProject) => void;
}> = ({ project, activeEpisode, adminToken, onRefreshProject }) => {
  const [selectedCharIdx, setSelectedCharIdx] = useState(0);
  const [expr, setExpr] = useState<'neutral' | 'angry' | 'sad' | 'happy' | 'fear'>('neutral');
  const [preferredProvider, setPreferredProvider] = useState<'auto' | 'gemini' | 'openai'>('auto');
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);
  const [artReview, setArtReview] = useState<ArtDirectorReview | null>(null);
  const [reviewingArt, setReviewingArt] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const char = project.characters[selectedCharIdx] ?? project.characters[0];

  const getHeaders = (json = true): Record<string, string> => {
    const h: Record<string, string> = {};
    if (json) h['Content-Type'] = 'application/json';
    if (adminToken) h.Authorization = `Bearer ${adminToken}`;
    return h;
  };

  const generateRealImage = async (params: {
    targetType: 'character' | 'location' | 'shot';
    targetId: string;
    sceneId?: string;
    prompt?: string;
  }) => {
    setGeneratingKey(params.targetId);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}/images/generate`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({
          ...params,
          episodeId: activeEpisode.id,
          preferredProvider,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر توليد الصورة.');
      if (data.project && onRefreshProject) onRefreshProject(data.project);
      setStatusMsg({
        type: 'ok',
        text: `تم توليد وحفظ الصورة الحقيقية عبر ${String(data.image?.providerUsed).toUpperCase()} (${data.image?.modelUsed}).`,
      });
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || 'فشل توليد الصورة.' });
    } finally {
      setGeneratingKey(null);
    }
  };

  const handleApproveVisualAsset = async (assetId: string) => {
    setGeneratingKey(`approve-${assetId}`);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}/assets/${assetId}/approve`, {
        method: 'POST',
        headers: getHeaders(false),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر اعتماد الصورة.');
      if (data.project && onRefreshProject) onRefreshProject(data.project);
      setStatusMsg({ type: 'ok', text: `تم اعتماد الصورة ${data.approved?.fileName} كمرجع نشط.` });
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || 'تعذر اعتماد الصورة.' });
    } finally {
      setGeneratingKey(null);
    }
  };

  const runArtDirector = async (includeAiCritique: boolean) => {
    setReviewingArt(true);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}/art-director/review`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ episodeId: activeEpisode.id, includeAiCritique }),
      });
      if (res.ok) {
        const data = await res.json();
        setArtReview(data.review ?? null);
      }
    } finally {
      setReviewingArt(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-100">استوديو التصميم وتوليد الصور (Image Studio)</h2>
          <p className="text-sm text-slate-400">
            توليد صور حقيقية عبر Gemini Image / OpenAI gpt-image-1 مع مراجعة الإخراج الفني (AI Art Director) واعتماد الأصول البصرية.
          </p>
        </div>

        <select
          value={preferredProvider}
          onChange={(e) => setPreferredProvider(e.target.value as 'auto' | 'gemini' | 'openai')}
          className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
        >
          <option value="auto">مزود تلقائي + Failover</option>
          <option value="gemini">Google Gemini Image</option>
          <option value="openai">OpenAI gpt-image-1</option>
        </select>
      </div>

      {statusMsg && (
        <div
          className={`rounded-md border px-4 py-2.5 text-xs ${
            statusMsg.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Non-destructive AI Art Director */}
      <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-amber-400 flex items-center gap-2">
              <Palette className="w-4 h-4" />
              <span>المدير الفني الذكي (AI Art Director — مراجعة غير تدميرية)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              يدقق تناغم لوحة الألوان HEX، إضاءة المواقع، وتنوع زوايا اللقطات واكتمال المراجع البصرية.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={reviewingArt}
              onClick={() => void runArtDirector(false)}
              className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
            >
              {reviewingArt ? 'جاري الفحص...' : 'فحص الإخراج الفني'}
            </button>
            <button
              type="button"
              disabled={reviewingArt}
              onClick={() => void runArtDirector(true)}
              className="rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              مراجعة + نقد AI
            </button>
          </div>
        </div>

        {artReview && (
          <div className="rounded border border-slate-800 bg-slate-950 p-4 space-y-2 text-xs">
            <div className="font-mono text-amber-300 font-bold">
              Visual Consistency Score: {artReview.visualScore}% ({artReview.mode})
            </div>
            {artReview.colorHarmonyNotes.length > 0 && (
              <div className="text-slate-300 space-y-0.5 font-mono">
                {artReview.colorHarmonyNotes.map((n, i) => (
                  <div key={i}>• {n}</div>
                ))}
              </div>
            )}
            {artReview.findings.map((f, i) => (
              <div key={i} className="text-amber-200">
                [{f.severity.toUpperCase()} · {f.targetType}] {f.message} —{' '}
                <span className="text-sky-300">{f.recommendation}</span>
              </div>
            ))}
            {artReview.aiCritique && (
              <div className="rounded border border-sky-500/30 bg-sky-500/10 p-3 text-slate-200 whitespace-pre-wrap">
                {artReview.aiCritique}
              </div>
            )}
          </div>
        )}
      </div>

      {char && (
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              {project.characters.map((c, idx) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCharIdx(idx)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 ${
                    idx === selectedCharIdx
                      ? 'bg-sky-500 text-slate-950'
                      : 'border border-slate-700 text-slate-300'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                {(['neutral', 'happy', 'angry', 'sad', 'fear'] as const).map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => setExpr(e)}
                    className={`px-2.5 py-1 rounded text-xs font-mono whitespace-nowrap shrink-0 ${
                      expr === e
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'border border-slate-700 text-slate-400'
                    }`}
                  >
                    {e}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={generatingKey === char.id}
                onClick={() =>
                  void generateRealImage({ targetType: 'character', targetId: char.id })
                }
                className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {generatingKey === char.id ? 'جاري التوليد...' : 'توليد صورة مرجعية للشخصية'}
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-5 items-center justify-center md:justify-start">
            <CharacterSheetSVG character={char} view="front" expression={expr} size={170} />
            <CharacterSheetSVG character={char} view="side" expression={expr} size={170} />
            <CharacterSheetSVG character={char} view="back" expression={expr} size={170} />
            {char.referenceImageUrl && (
              <div className="space-y-1">
                <div className="text-[11px] font-mono text-emerald-400">AI GENERATED REFERENCE</div>
                <img
                  src={char.referenceImageUrl}
                  alt={char.name}
                  className="h-44 w-auto rounded border border-emerald-500/40 object-cover"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {(project.visualAssets ?? []).length > 0 && (
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
          <h3 className="font-semibold text-emerald-400">
            سجل الصور المولدة واعتماد النسخة النشطة ({(project.visualAssets ?? []).length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            {(project.visualAssets ?? []).map((asset) => (
              <div
                key={asset.id}
                className={`rounded border p-3 space-y-2 ${
                  asset.approved
                    ? 'border-emerald-500/50 bg-emerald-500/5'
                    : 'border-slate-800 bg-slate-950'
                }`}
              >
                <img
                  src={asset.imageUrl}
                  alt={asset.fileName}
                  className="w-full h-32 object-cover rounded border border-slate-800"
                />
                <div className="font-mono text-sky-400">
                  {asset.targetType}:{asset.targetId} · {asset.providerUsed}
                </div>
                {asset.approved ? (
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>معتمدة</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={generatingKey === `approve-${asset.id}`}
                    onClick={() => void handleApproveVisualAsset(asset.id)}
                    className="rounded border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-sky-300 hover:bg-sky-500/20"
                  >
                    اعتماد كنسخة نشطة
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
        <h3 className="font-semibold text-slate-100 flex items-center gap-2">
          <ImageIcon className="w-4 h-4 text-sky-400" />
          <span>توليد لقطات الحلقة {activeEpisode.episodeNumber} (AI Keyframes)</span>
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {activeEpisode.scenes.flatMap((s) =>
            s.shots.map((sh) => (
              <div key={sh.id} className="rounded border border-slate-800 bg-slate-950 p-3 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sky-400">
                    Scene {s.sceneNumber} · Shot {sh.shotNumber}
                  </span>
                  <button
                    type="button"
                    disabled={generatingKey === sh.id}
                    onClick={() =>
                      void generateRealImage({
                        targetType: 'shot',
                        targetId: sh.id,
                        sceneId: s.id,
                        prompt: sh.imagePrompt,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>{generatingKey === sh.id ? 'جاري التوليد...' : 'توليد صورة بالذكاء'}</span>
                  </button>
                </div>
                <div className="font-mono text-slate-300 leading-relaxed">{sh.imagePrompt}</div>
                {sh.generatedImageUrl && (
                  <img
                    src={sh.generatedImageUrl}
                    alt={`Scene ${s.sceneNumber} Shot ${sh.shotNumber}`}
                    className="w-full max-h-48 object-cover rounded border border-emerald-500/40"
                  />
                )}
              </div>
            )),
          )}
        </div>
      </div>
    </div>
  );
};

export const AnimationStudioView: React.FC<{
  project: AnimeProject;
  activeEpisode: Episode;
  adminToken?: string | null;
  onRefreshProject?: (updated: AnimeProject) => void;
}> = ({ project, activeEpisode, adminToken, onRefreshProject }) => {
  const [selectedSceneId, setSelectedSceneId] = useState<string>('');
  const [subtitleLang, setSubtitleLang] = useState<'ar' | 'en' | 'ja' | 'none'>('ar');
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<VideoCapabilities | null>(null);
  const [lastRenderedUrl, setLastRenderedUrl] = useState<string | null>(
    activeEpisode.renderedVideos?.[activeEpisode.renderedVideos.length - 1]?.videoUrl ?? null,
  );

  useEffect(() => {
    void fetch('/api/video/capabilities')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setCapabilities(data);
      })
      .catch(() => {});
  }, []);

  const handleServerRender = async (sceneOnly: boolean) => {
    setRendering(true);
    setRenderError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
      const res = await fetch(
        `/api/studio/projects/${project.id}/episodes/${activeEpisode.id}/render-video`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            sceneId: sceneOnly ? selectedSceneId || activeEpisode.scenes[0]?.id : undefined,
            subtitleLang,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل تصيير الفيديو.');
      if (data.video?.videoUrl) setLastRenderedUrl(data.video.videoUrl);
      if (data.project && onRefreshProject) onRefreshProject(data.project);
    } catch (err: any) {
      setRenderError(err?.message || 'تعذر تصيير الفيديو على الخادم.');
    } finally {
      setRendering(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-100">استوديو التحريك وتصيير الفيديو (Animation Studio)</h2>
          <p className="text-sm text-slate-400">
            تحريك ثنائي الأبعاد لحظي + تصيير Animatic MP4 عبر FFmpeg (1280x720 H.264/AAC) مع فحص حقيقي لعُقد التحريك العصبي الخارجية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedSceneId}
            onChange={(e) => setSelectedSceneId(e.target.value)}
            className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          >
            <option value="">كل مشاهد الحلقة ({activeEpisode.scenes.length})</option>
            {activeEpisode.scenes.map((sc) => (
              <option key={sc.id} value={sc.id}>
                المشهد {sc.sceneNumber}: {sc.title}
              </option>
            ))}
          </select>

          <select
            value={subtitleLang}
            onChange={(e) => setSubtitleLang(e.target.value as 'ar' | 'en' | 'ja' | 'none')}
            className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          >
            <option value="ar">ترجمة عربية (AR)</option>
            <option value="en">English Subtitles</option>
            <option value="ja">日本語字幕</option>
            <option value="none">بدون ترجمة</option>
          </select>
        </div>
      </div>

      {/* Video Capabilities Honesty & External Workers Health */}
      {capabilities && (
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-4 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-amber-400">
              وضع التصيير الحالي: Animatic MP4 (FFmpeg + Pan/Zoom + Lip-Sync + Audio)
            </span>
            <span className="font-mono text-slate-400">
              {capabilities.ffmpegAvailable ? `FFmpeg OK` : 'FFmpeg Missing'} · Neural Animation:{' '}
              {capabilities.neuralVideoReady ? 'READY' : 'EXTERNAL GPU WORKER REQUIRED'}
            </span>
          </div>
          <p className="text-slate-400">{capabilities.honestNote}</p>
          {capabilities.externalWorkersHealth && capabilities.externalWorkersHealth.length > 0 && (
            <div className="flex flex-wrap gap-3 font-mono text-[11px] pt-1">
              {capabilities.externalWorkersHealth.map((w) => (
                <span
                  key={w.name}
                  className={w.reachable ? 'text-emerald-400' : 'text-amber-300'}
                >
                  {w.name}: {w.reachable ? `ONLINE (${w.latencyMs}ms)` : `${w.status.toUpperCase()} — ${w.notes}`}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Server-side FFmpeg MP4 Video Render Bar */}
      <div className="rounded-lg border border-sky-500/30 bg-[#0B101B] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-300">
            <span className="font-semibold text-sky-400">محرك التصيير الخادمي (FFmpeg Animatic MP4):</span>{' '}
            يحوّل اللقطات (والصور المولدة بالذكاء عند توفرها) وحركة الكاميرا والمسار الصوتي والترجمة إلى ملف MP4 فعلي.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={rendering}
              onClick={() => void handleServerRender(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Film className="w-3.5 h-3.5" />
              <span>{rendering ? 'جاري التصيير...' : 'تصيير مشهد واحد MP4'}</span>
            </button>
            <button
              type="button"
              disabled={rendering}
              onClick={() => void handleServerRender(false)}
              className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Film className="w-3.5 h-3.5" />
              <span>{rendering ? 'جاري التصيير...' : 'تصيير الحلقة كاملة MP4'}</span>
            </button>
          </div>
        </div>

        {renderError && (
          <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {renderError}
          </div>
        )}

        {lastRenderedUrl && (
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono text-emerald-400">RENDERED MP4 OUTPUT: {lastRenderedUrl}</span>
              <a
                href={lastRenderedUrl}
                download
                className="inline-flex items-center gap-1 rounded bg-emerald-500 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تنزيل MP4</span>
              </a>
            </div>
            <video controls src={lastRenderedUrl} className="w-full rounded border border-slate-800 max-h-80 bg-black" />
          </div>
        )}
      </div>

      <AnimePlayerCanvas
        project={project}
        episode={activeEpisode}
        selectedSceneId={selectedSceneId || undefined}
      />
    </div>
  );
};
