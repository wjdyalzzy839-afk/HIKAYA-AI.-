import React, { useState } from 'react';
import { Camera, Lock, Plus, Save } from 'lucide-react';
import type { AnimeProject, Episode } from '../studio/types.ts';
import { AnimePlayerCanvas } from './AnimePlayerCanvas.tsx';
import { CharacterSheetSVG } from './CharacterSheetSVG.tsx';

interface ProductionProps {
  project: AnimeProject;
  activeEpisode: Episode;
  onSaveProject: (updated: AnimeProject) => Promise<void>;
}

export const ScreenplayStudioView: React.FC<ProductionProps> = ({
  project,
  activeEpisode,
  onSaveProject,
}) => {
  const [selectedSceneIdx, setSelectedSceneIdx] = useState(0);
  const scene = activeEpisode.scenes[selectedSceneIdx] ?? activeEpisode.scenes[0];

  const updateEpisode = (nextEp: Episode) => {
    const nextEps = project.episodes.map((ep) => (ep.id === nextEp.id ? nextEp : ep));
    void onSaveProject({ ...project, episodes: nextEps });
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

export const ImageStudioView: React.FC<{ project: AnimeProject; activeEpisode: Episode }> = ({
  project,
  activeEpisode,
}) => {
  const [selectedCharIdx, setSelectedCharIdx] = useState(0);
  const [expr, setExpr] = useState<'neutral' | 'angry' | 'sad' | 'happy' | 'fear'>('neutral');
  const char = project.characters[selectedCharIdx] ?? project.characters[0];

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800/80 pb-4">
        <h2 className="text-2xl font-bold text-slate-100">استوديو التصميم والمرجع البصري (Image Studio)</h2>
        <p className="text-sm text-slate-400">
          توليد لوحات المرجع الثابتة للشخصيات (Front / Side / Back / Expressions) وإدارة موجهات الرسم.
        </p>
      </div>

      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 flex items-start gap-3 text-xs text-amber-200">
        <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
        <div>
          نماذج توليد الصور السحابية (Nano Banana / Gemini Image) تتطلب مفتاح API مدفوعاً، لذا تظل معطّلة افتراضياً احتراماً لقاعدة عدم استخدام أي API مدفوع دون موافقتك. يتم عرض أوراق المرجع التفاعلية الثابتة بالمتجهات الدقيقة هنا دون تكلفة.
        </div>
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
          </div>

          <div className="flex flex-wrap gap-5 justify-center md:justify-start">
            <CharacterSheetSVG character={char} view="front" expression={expr} size={180} />
            <CharacterSheetSVG character={char} view="side" expression={expr} size={180} />
            <CharacterSheetSVG character={char} view="back" expression={expr} size={180} />
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
        <h3 className="font-semibold text-slate-100">أوامر التصميم البصري للقطات الحلقة {activeEpisode.episodeNumber}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {activeEpisode.scenes.flatMap((s) =>
            s.shots.map((sh) => (
              <div key={sh.id} className="rounded border border-slate-800 bg-slate-950 p-3 text-xs space-y-1">
                <div className="font-mono text-sky-400">
                  Scene {s.sceneNumber} · Shot {sh.shotNumber}
                </div>
                <div className="font-mono text-slate-300 leading-relaxed">{sh.imagePrompt}</div>
              </div>
            )),
          )}
        </div>
      </div>
    </div>
  );
};

export const AnimationStudioView: React.FC<{ project: AnimeProject; activeEpisode: Episode }> = ({
  project,
  activeEpisode,
}) => {
  const [selectedSceneId, setSelectedSceneId] = useState<string>('');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-100">استوديو التحريك التفاعلي (Animation Studio)</h2>
          <p className="text-sm text-slate-400">
            تحريك ثنائي الأبعاد لحظي للشخصيات والكاميرا والشفاه والملابس والطقس مع تصدير WebM مباشر من المتصفح.
          </p>
        </div>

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
      </div>

      <AnimePlayerCanvas
        project={project}
        episode={activeEpisode}
        selectedSceneId={selectedSceneId || undefined}
      />
    </div>
  );
};
