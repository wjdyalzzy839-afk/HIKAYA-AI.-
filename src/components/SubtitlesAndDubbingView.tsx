import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  Languages,
  Mic2,
  Save,
} from 'lucide-react';
import type { AnimeProject, DialogueLine, Episode } from '../studio/types.ts';

interface SubtitlesAndDubbingViewProps {
  project: AnimeProject;
  activeEpisode: Episode;
  adminToken?: string | null;
  onSaveProject: (updated: AnimeProject) => Promise<void>;
  onRefreshProject: (updated: AnimeProject) => void;
}

export const SubtitlesAndDubbingView: React.FC<SubtitlesAndDubbingViewProps> = ({
  project,
  activeEpisode,
  adminToken,
  onSaveProject,
  onRefreshProject,
}) => {
  const [dubLang, setDubLang] = useState<'ar' | 'en' | 'ja'>('ar');
  const [preferredProvider, setPreferredProvider] = useState<'auto' | 'gemini' | 'openai'>('auto');
  const [previewLang, setPreviewLang] = useState<'ar' | 'en' | 'ja'>('ar');
  const [srtPreview, setSrtPreview] = useState<string | null>(null);
  const [dubbingLineId, setDubbingLineId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, []);

  const rtlEnabled = activeEpisode.rtlSubtitles !== false;

  const updateEpisode = async (nextEpisode: Episode, notice?: string) => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    setSaving(true);
    try {
      const nextEpisodes = project.episodes.map((ep) =>
        ep.id === nextEpisode.id ? nextEpisode : ep,
      );
      await onSaveProject({ ...project, episodes: nextEpisodes });
      if (notice) setBanner({ type: 'ok', text: notice });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'تعذر حفظ تعديلات الترجمة.' });
    } finally {
      setSaving(false);
    }
  };

  const patchDialogue = (
    sceneId: string,
    dialogueId: string,
    patch: Partial<DialogueLine>,
  ) => {
    const nextScenes = activeEpisode.scenes.map((sc) =>
      sc.id !== sceneId
        ? sc
        : {
            ...sc,
            dialogues: sc.dialogues.map((d) => (d.id === dialogueId ? { ...d, ...patch } : d)),
          },
    );
    const nextEpisode: Episode = { ...activeEpisode, scenes: nextScenes };
    const updatedProject: AnimeProject = {
      ...project,
      episodes: project.episodes.map((ep) => (ep.id === nextEpisode.id ? nextEpisode : ep)),
    };
    onRefreshProject(updatedProject);

    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      void onSaveProject(updatedProject)
        .then(() => setBanner({ type: 'ok', text: 'تم الحفظ التلقائي لتعديلات الترجمة والتوقيت.' }))
        .catch((err: any) =>
          setBanner({ type: 'err', text: err?.message || 'فشل الحفظ التلقائي للترجمة.' }),
        );
    }, 1000);
  };

  const handleSaveAllEdits = async () => {
    setBanner(null);
    await updateEpisode(activeEpisode, 'تم حفظ تعديلات الترجمة والتوقيت للحلقة بنجاح.');
  };

  const getAuthHeaders = (json = false): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (json) headers['Content-Type'] = 'application/json';
    if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
    return headers;
  };

  const handleLoadSrtPreview = async (lang: 'ar' | 'en' | 'ja') => {
    setPreviewLang(lang);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/studio/projects/${project.id}/episodes/${activeEpisode.id}/srt/${lang}?rtl=${rtlEnabled}`,
        { headers: getAuthHeaders(false) },
      );
      const text = await res.text();
      if (!res.ok) throw new Error('تعذر جلب معاينة ملف SRT.');
      setSrtPreview(text);
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل تحميل معاينة SRT.' });
    }
  };

  const handleDownloadSrt = async (lang: 'ar' | 'en' | 'ja') => {
    setBanner(null);
    try {
      const res = await fetch(
        `/api/studio/projects/${project.id}/episodes/${activeEpisode.id}/srt/${lang}?rtl=${rtlEnabled}`,
        { headers: getAuthHeaders(false) },
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'تعذر تنزيل ملف SRT.');
      }
      const text = await res.text();
      const blob = new Blob([text], { type: 'application/x-subrip;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.id}_ep${activeEpisode.episodeNumber}.${lang}.srt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل تنزيل ملف SRT.' });
    }
  };

  const handleCreateDub = async (sceneId: string, dialogueId: string) => {
    setDubbingLineId(dialogueId);
    setBanner(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
      const res = await fetch(
        `/api/studio/projects/${project.id}/episodes/${activeEpisode.id}/dub`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            sceneId,
            dialogueId,
            targetLanguage: dubLang,
            preferredProvider,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر إنشاء الدبلجة الصوتية.');

      const nextScenes = activeEpisode.scenes.map((sc) =>
        sc.id !== sceneId
          ? sc
          : {
              ...sc,
              dialogues: sc.dialogues.map((d) => (d.id === dialogueId ? data.dialogue : d)),
            },
      );
      const nextEp = { ...activeEpisode, scenes: nextScenes };
      onRefreshProject({
        ...project,
        episodes: project.episodes.map((ep) => (ep.id === nextEp.id ? nextEp : ep)),
      });
      setBanner({
        type: 'ok',
        text: `تم توليد مسار الدبلجة (${dubLang.toUpperCase()}) مع الإبقاء على المسار الصوتي الأصلي دون مساس.`,
      });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل توليد الدبلجة.' });
    } finally {
      setDubbingLineId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <div className="text-xs font-mono text-sky-400">MULTILINGUAL SUBTITLES & DUBBING STUDIO</div>
          <h2 className="text-2xl font-bold text-slate-100 mt-1">
            الترجمة والدبلجة (Subtitles & Dubbing)
          </h2>
          <p className="text-sm text-slate-400">
            تحرير الترجمة العربية والإنجليزية واليابانية مع ضبط التوقيت وRTL وتوليد مسارات دبلجة متعددة اللغات مع حفظ الصوت الأصلي.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveAllEdits()}
            className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'جاري الحفظ...' : 'حفظ الترجمات والتوقيت'}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              void updateEpisode(
                { ...activeEpisode, subtitlesApproved: !activeEpisode.subtitlesApproved },
                !activeEpisode.subtitlesApproved
                  ? 'تم اعتماد ترجمات الحلقة للنشر.'
                  : 'تم إلغاء اعتماد ترجمات الحلقة للتعديل.',
              )
            }
            className={`inline-flex items-center gap-2 rounded-md border px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
              activeEpisode.subtitlesApproved
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/50 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {activeEpisode.subtitlesApproved ? 'الترجمة معتمدة ✓' : 'اعتماد ترجمة الحلقة'}
            </span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-md border px-4 py-2.5 text-xs ${
            banner.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Episode Subtitle Settings & SRT Export / Preview */}
      <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={rtlEnabled}
                onChange={(e) =>
                  void updateEpisode(
                    { ...activeEpisode, rtlSubtitles: e.target.checked },
                    e.target.checked
                      ? 'تم تفعيل تنسيق RTL للترجمة العربية في ملفات SRT.'
                      : 'تم تعطيل علامات RTL الإضافية في SRT.',
                  )
                }
              />
              <span>تضمين توجيه RTL للنص العربي (\u202B) في SRT</span>
            </label>

            <div className="flex items-center gap-2">
              <Languages className="w-4 h-4 text-amber-400" />
              <span className="text-slate-400">لغة الدبلجة المستهدفة:</span>
              <select
                value={dubLang}
                onChange={(e) => setDubLang(e.target.value as 'ar' | 'en' | 'ja')}
                className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-200"
              >
                <option value="ar">العربية (Arabic Dub)</option>
                <option value="en">الإنجليزية (English Dub)</option>
                <option value="ja">اليابانية (Japanese Re-Dub)</option>
              </select>
              <select
                value={preferredProvider}
                onChange={(e) => setPreferredProvider(e.target.value as 'auto' | 'gemini' | 'openai')}
                className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-200"
              >
                <option value="auto">مزود تلقائي (Failover)</option>
                <option value="gemini">Gemini TTS</option>
                <option value="openai">OpenAI TTS</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(['ar', 'en', 'ja'] as const).map((lang) => (
              <React.Fragment key={lang}>
                <button
                  type="button"
                  onClick={() => void handleDownloadSrt(lang)}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200 hover:border-sky-500 whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5 text-sky-400" />
                  <span>{lang.toUpperCase()} .SRT</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleLoadSrtPreview(lang)}
                  className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-sky-300 hover:bg-sky-500/20 whitespace-nowrap shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>معاينة {lang.toUpperCase()}</span>
                </button>
              </React.Fragment>
            ))}
          </div>
        </div>

        {srtPreview !== null && (
          <div className="rounded border border-slate-800 bg-slate-950 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono text-amber-400">
              <span>SRT PREVIEW ({previewLang.toUpperCase()} · RTL={String(rtlEnabled)})</span>
              <button
                type="button"
                onClick={() => setSrtPreview(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                إغلاق المعاينة
              </button>
            </div>
            <pre
              dir={previewLang === 'ar' && rtlEnabled ? 'rtl' : 'ltr'}
              className="text-xs font-mono text-slate-200 whitespace-pre-wrap max-h-48 overflow-y-auto leading-relaxed"
            >
              {srtPreview}
            </pre>
          </div>
        )}
      </div>

      {/* Per-scene dialogue subtitle & dubbing editor */}
      <div className="space-y-5">
        {activeEpisode.scenes.map((scene) => (
          <section
            key={scene.id}
            className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-800/70 pb-3">
              <h3 className="font-semibold text-amber-400">
                المشهد {scene.sceneNumber}: {scene.title}
              </h3>
              <span className="text-xs font-mono text-slate-400">
                {scene.dialogues.length} أسطر حوار
              </span>
            </div>

            <div className="space-y-4">
              {scene.dialogues.map((dlg, idx) => (
                <div
                  key={dlg.id}
                  className="rounded-md border border-slate-800 bg-slate-950 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sky-400">#{idx + 1}</span>
                      <select
                        value={dlg.characterId}
                        onChange={(e) => {
                          const ch = project.characters.find((c) => c.id === e.target.value);
                          patchDialogue(scene.id, dlg.id, {
                            characterId: e.target.value,
                            characterName: ch?.name ?? dlg.characterName,
                          });
                        }}
                        className="rounded border border-slate-700 bg-[#0B101B] px-2 py-1 text-slate-200"
                      >
                        {project.characters.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-1.5 text-slate-400">
                        <span>بداية (ث):</span>
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          value={dlg.startSecOffset ?? 0}
                          onChange={(e) =>
                            patchDialogue(scene.id, dlg.id, {
                              startSecOffset: Number(e.target.value),
                            })
                          }
                          className="w-16 rounded border border-slate-700 bg-[#0B101B] px-2 py-1 font-mono text-slate-200"
                        />
                      </label>
                      <label className="flex items-center gap-1.5 text-slate-400">
                        <span>المدة (ث):</span>
                        <input
                          type="number"
                          min={0.5}
                          max={30}
                          step={0.1}
                          value={dlg.durationSec}
                          onChange={(e) =>
                            patchDialogue(scene.id, dlg.id, {
                              durationSec: Math.max(0.5, Number(e.target.value)),
                            })
                          }
                          className="w-16 rounded border border-slate-700 bg-[#0B101B] px-2 py-1 font-mono text-slate-200"
                        />
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(dlg.subtitlesApproved)}
                          onChange={(e) =>
                            patchDialogue(scene.id, dlg.id, {
                              subtitlesApproved: e.target.checked,
                            })
                          }
                        />
                        <span>اعتماد السطر</span>
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="block text-slate-400 mb-1">العربية (RTL)</label>
                      <input
                        type="text"
                        dir="rtl"
                        value={dlg.arabicSubtitle}
                        onChange={(e) =>
                          patchDialogue(scene.id, dlg.id, { arabicSubtitle: e.target.value })
                        }
                        className="w-full rounded border border-slate-700 bg-[#0B101B] px-3 py-1.5 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">English Subtitle</label>
                      <input
                        type="text"
                        dir="ltr"
                        value={dlg.englishSubtitle}
                        onChange={(e) =>
                          patchDialogue(scene.id, dlg.id, { englishSubtitle: e.target.value })
                        }
                        className="w-full rounded border border-slate-700 bg-[#0B101B] px-3 py-1.5 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">日本語 (Original)</label>
                      <input
                        type="text"
                        dir="ltr"
                        value={dlg.japaneseText}
                        onChange={(e) =>
                          patchDialogue(scene.id, dlg.id, { japaneseText: e.target.value })
                        }
                        className="w-full rounded border border-slate-700 bg-[#0B101B] px-3 py-1.5 text-slate-100"
                      />
                    </div>
                  </div>

                  {/* Original Track + Dubbed Tracks Audio Bar */}
                  <div className="pt-2 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      {dlg.audioBase64 ? (
                        <div className="flex items-center gap-2 rounded border border-slate-800 bg-[#0B101B] px-2.5 py-1">
                          <span className="font-mono text-emerald-400">الأصل (Original):</span>
                          <audio
                            controls
                            src={`data:${dlg.audioMimeType || 'audio/wav'};base64,${dlg.audioBase64}`}
                            className="h-8 w-44"
                          />
                        </div>
                      ) : (
                        <span className="font-mono text-slate-500">
                          الأصل (Original): غير مولّد بعد
                        </span>
                      )}

                      {(dlg.dubbedTracks ?? []).map((track) => (
                        <div
                          key={track.language}
                          className="flex items-center gap-2 rounded border border-sky-500/30 bg-sky-500/10 px-2.5 py-1"
                        >
                          <span className="font-mono text-sky-300">
                            دبلجة {track.language.toUpperCase()} ({track.providerUsed}):
                          </span>
                          <audio
                            controls
                            src={`data:${track.mimeType || 'audio/wav'};base64,${track.audioBase64}`}
                            className="h-8 w-44"
                          />
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={dubbingLineId === dlg.id}
                      onClick={() => void handleCreateDub(scene.id, dlg.id)}
                      className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Mic2 className="w-3.5 h-3.5" />
                      <span>
                        {dubbingLineId === dlg.id
                          ? 'جاري الدبلجة...'
                          : `إنشاء دبلجة (${dubLang.toUpperCase()})`}
                      </span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};
