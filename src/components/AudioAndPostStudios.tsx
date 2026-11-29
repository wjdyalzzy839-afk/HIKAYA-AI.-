import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Mic,
  Play,
  RefreshCw,
  ShieldCheck,
  Volume2,
  Wrench,
} from 'lucide-react';
import type {
  AnimeProject,
  ContinuityIssue,
  Episode,
  VisemeFrame,
} from '../studio/types.ts';
import { AnimePlayerCanvas } from './AnimePlayerCanvas.tsx';
import { audioSynth, type BgmTrackId } from './AudioSynth.ts';
import { CharacterSheetSVG } from './CharacterSheetSVG.tsx';

interface AudioPostProps {
  project: AnimeProject;
  activeEpisode: Episode;
  adminToken?: string | null;
  onSaveProject: (updated: AnimeProject) => Promise<void>;
  onRefreshProject: (updated: AnimeProject) => void;
}

export const VoiceStudioView: React.FC<AudioPostProps> = ({
  project,
  activeEpisode,
  adminToken,
  onRefreshProject,
}) => {
  const [loadingLineId, setLoadingLineId] = useState<string | null>(null);
  const [language, setLanguage] = useState<'ja' | 'ar' | 'en'>('ja');
  const [preferredProvider, setPreferredProvider] = useState<'auto' | 'gemini' | 'openai'>('auto');
  const [error, setError] = useState<string | null>(null);

  const generateVoice = async (sceneId: string, dialogueId: string) => {
    setLoadingLineId(dialogueId);
    setError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
      const res = await fetch(
        `/api/studio/projects/${project.id}/episodes/${activeEpisode.id}/tts`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ sceneId, dialogueId, language, preferredProvider }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل توليد الصوت.');

      const nextScenes = activeEpisode.scenes.map((s) =>
        s.id !== sceneId
          ? s
          : {
              ...s,
              dialogues: s.dialogues.map((d) =>
                d.id !== dialogueId
                  ? d
                  : {
                      ...d,
                      audioBase64: data.audioBase64,
                      audioMimeType: data.mimeType,
                      visemes: data.visemes,
                    },
              ),
            },
      );
      const nextEps = project.episodes.map((ep) =>
        ep.id === activeEpisode.id ? { ...activeEpisode, scenes: nextScenes } : ep,
      );
      onRefreshProject({ ...project, episodes: nextEps });
    } catch (err: any) {
      setError(err?.message || 'تعذر توليد الصوت عبر مزودي TTS.');
    } finally {
      setLoadingLineId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-100">استوديو الصوت متعدد اللغات (Voice Studio)</h2>
          <p className="text-sm text-slate-400">
            توليد أداء صوتي باليابانية أو العربية أو الإنجليزية عبر Gemini TTS وOpenAI TTS مع التحويل التلقائي وثبات صوت الشخصية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as 'ja' | 'ar' | 'en')}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-200"
          >
            <option value="ja">اليابانية (Japanese)</option>
            <option value="ar">العربية (Arabic)</option>
            <option value="en">الإنجليزية (English)</option>
          </select>
          <select
            value={preferredProvider}
            onChange={(e) => setPreferredProvider(e.target.value as 'auto' | 'gemini' | 'openai')}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-200"
          >
            <option value="auto">تلقائي (Gemini ↔ OpenAI)</option>
            <option value="gemini">Gemini TTS</option>
            <option value="openai">OpenAI TTS</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="space-y-4">
        {activeEpisode.scenes.map((scene) => (
          <div key={scene.id} className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
            <div className="font-semibold text-amber-400">
              المشهد {scene.sceneNumber}: {scene.title}
            </div>
            <div className="divide-y divide-slate-800/80">
              {scene.dialogues.map((dlg) => {
                const char = project.characters.find((c) => c.id === dlg.characterId);
                return (
                  <div key={dlg.id} className="py-3 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1 max-w-2xl">
                      <div className="text-xs font-mono text-sky-400">
                        {dlg.characterName} · Voice: {char?.voiceProfile.geminiVoiceName ?? 'Charon'} ·{' '}
                        {dlg.emotion}
                      </div>
                      <div className="text-sm font-medium text-slate-100">{dlg.japaneseText}</div>
                      <div className="text-xs text-slate-300">{dlg.arabicSubtitle}</div>
                      <div className="text-[11px] font-mono text-slate-500">{dlg.englishSubtitle}</div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {dlg.audioBase64 && (
                        <audio
                          controls
                          src={`data:${dlg.audioMimeType || 'audio/wav'};base64,${dlg.audioBase64}`}
                          className="h-9 w-52"
                        />
                      )}
                      <button
                        type="button"
                        disabled={loadingLineId === dlg.id}
                        onClick={() => generateVoice(scene.id, dlg.id)}
                        className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Mic className="w-3.5 h-3.5" />
                        <span>
                          {loadingLineId === dlg.id
                            ? 'جاري التوليد...'
                            : dlg.audioBase64
                              ? `إعادة التوليد (${language.toUpperCase()})`
                              : `توليد صوت (${language.toUpperCase()})`}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const AudioStudioView: React.FC<{ project: AnimeProject; activeEpisode: Episode }> = ({
  project,
  activeEpisode,
}) => {
  const [bgmVol, setBgmVol] = useState(0.2);
  const [sfxVol, setSfxVol] = useState(0.35);
  const [playingTrack, setPlayingTrack] = useState<BgmTrackId | null>(null);
  const [testText, setTestText] = useState('Kore ga inishie no Saba oukoku no chizu ka');
  const [visemes, setVisemes] = useState<VisemeFrame[]>([]);
  const [lipMeta, setLipMeta] = useState<{
    detectedScript?: string;
    mode?: string;
    honestNote?: string;
  } | null>(null);
  const [activeVisemeIdx, setActiveVisemeIdx] = useState(0);

  useEffect(() => {
    audioSynth.setVolumes(bgmVol, sfxVol);
  }, [bgmVol, sfxVol]);

  useEffect(() => {
    return () => {
      audioSynth.stopBgm();
    };
  }, []);

  const runLipSyncTest = async () => {
    const res = await fetch('/api/studio/lipsync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: testText, durationSec: 3.5, emotion: 'neutral' }),
    });
    const data = await res.json();
    const list: VisemeFrame[] = data.visemes ?? [];
    setVisemes(list);
    setLipMeta({
      detectedScript: data.detectedScript,
      mode: data.mode,
      honestNote: data.honestNote,
    });
    setActiveVisemeIdx(0);
    list.forEach((frame, idx) => {
      setTimeout(() => setActiveVisemeIdx(idx), frame.timeMs);
    });
  };

  const firstChar = project.characters[0];
  const currentViseme = visemes[activeVisemeIdx]?.viseme ?? 'REST';

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800/80 pb-4">
        <h2 className="text-2xl font-bold text-slate-100">استوديو الموسيقى والمؤثرات + Lip-Sync</h2>
        <p className="text-sm text-slate-400">
          مؤلف موسيقى ومؤثرات بيئية عبر Web Audio API + مزامنة شفاه تقديرية مبنية على الفونيمات والحروف العربية واليابانية وليست محاذاة صوتية Acoustic.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
          <h3 className="font-semibold text-amber-400 flex items-center gap-2">
            <Volume2 className="w-4 h-4" />
            <span>الموسيقى الخلفية والمؤثرات الصوتية</span>
          </h3>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">مستوى الموسيقى ({Math.round(bgmVol * 100)}%)</label>
              <input
                type="range"
                min={0}
                max={0.6}
                step={0.02}
                value={bgmVol}
                onChange={(e) => setBgmVol(Number(e.target.value))}
                className="w-full accent-sky-500"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">مستوى المؤثرات ({Math.round(sfxVol * 100)}%)</label>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.02}
                value={sfxVol}
                onChange={(e) => setSfxVol(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                ['desert_wind', 'رياح الصحراء'],
                ['calm_koto', 'وتر ياباني هادئ'],
                ['mystery_ambience', 'أجواء الغموض'],
                ['tension_taiko', 'طبول التوتر'],
                ['epic_brass', 'موسيقى ملحمية'],
              ] as [BgmTrackId, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (playingTrack === id) {
                    audioSynth.stopBgm();
                    setPlayingTrack(null);
                  } else {
                    audioSynth.playBgm(id);
                    setPlayingTrack(id);
                  }
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 ${
                  playingTrack === id
                    ? 'bg-sky-500 text-slate-950'
                    : 'border border-slate-700 text-slate-200 hover:border-sky-500'
                }`}
              >
                {playingTrack === id ? `إيقاف: ${label}` : label}
              </button>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-800/80 space-y-2">
            <div className="text-xs text-slate-400">مؤثرات فورية:</div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['wind', 'عاصفة رياح'],
                  ['footstep', 'خطوات'],
                  ['chime', 'رنين سحري'],
                  ['impact', 'ضربة معركة'],
                  ['transition', 'انتقال مشهد'],
                ] as const
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => audioSynth.playSfx(kind)}
                  className="px-3 py-1.5 rounded border border-amber-500/40 bg-amber-500/10 text-xs text-amber-300 hover:bg-amber-500/20 whitespace-nowrap shrink-0"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-4">
          <div>
            <h3 className="font-semibold text-sky-400">
              مختبر مزامنة الشفاه العربية واليابانية (Phoneme-Estimated Lip-Sync)
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              مزامنة شفاه تقديرية مبنية على الفونيمات والحروف العربية واليابانية وليست محاذاة صوتية Acoustic.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {firstChar && (
              <CharacterSheetSVG
                character={firstChar}
                view="front"
                viseme={currentViseme}
                size={140}
              />
            )}
            <div className="flex-1 space-y-3 min-w-[200px]">
              <div className="flex flex-wrap gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setTestText('هذه خريطة مملكة سبأ القديمة في مأرب!')}
                  className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-emerald-300"
                >
                  مثال عربي
                </button>
                <button
                  type="button"
                  onClick={() => setTestText('Kore ga inishie no Saba oukoku no chizu ka')}
                  className="rounded border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-sky-300"
                >
                  مثال ياباني / Romaji
                </button>
              </div>
              <input
                type="text"
                value={testText}
                onChange={(e) => setTestText(e.target.value)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-100"
              />
              <button
                type="button"
                onClick={runLipSyncTest}
                className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                <span>تشغيل محاكاة Lip-Sync ({activeEpisode.scenes[0]?.dialogues.length ?? 0} أسطر بالحلقة)</span>
              </button>
              <div className="font-mono text-xs text-amber-300">
                Active Viseme: {currentViseme} ({visemes.length} frames)
                {lipMeta?.detectedScript ? ` · script=${lipMeta.detectedScript} · ${lipMeta.mode}` : ''}
              </div>
              {lipMeta?.honestNote && (
                <div className="text-[11px] text-slate-400">{lipMeta.honestNote}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const EditingStudioView: React.FC<{
  project: AnimeProject;
  activeEpisode: Episode;
  adminToken?: string | null;
  onRefreshProject?: (updated: AnimeProject) => void;
}> = ({ project, activeEpisode, adminToken, onRefreshProject }) => {
  const [rendering, setRendering] = useState(false);
  const [renderInfo, setRenderInfo] = useState<string | null>(null);

  const renderEpisodeMp4 = async () => {
    setRendering(true);
    setRenderInfo(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
      const res = await fetch(
        `/api/studio/projects/${project.id}/episodes/${activeEpisode.id}/render-video`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ subtitleLang: 'ar' }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل تصيير الفيديو.');
      if (data.project && onRefreshProject) onRefreshProject(data.project);
      setRenderInfo(`تم تصيير فيديو الحلقة الكامل (${data.video?.fileName}) بنجاح.`);
    } catch (err: any) {
      setRenderInfo(err?.message || 'فشل تصيير الفيديو.');
    } finally {
      setRendering(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-100">استوديو المونتاج والخط الزمني (Editing Studio)</h2>
          <p className="text-sm text-slate-400">
            دمج اللقطات والحوار والترجمة والمؤثرات الصوتية ومعاينة الحلقة النهائية وتصييرها بصيغة MP4 أو WebM.
          </p>
        </div>
        <button
          type="button"
          disabled={rendering}
          onClick={() => void renderEpisodeMp4()}
          className="inline-flex items-center gap-2 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{rendering ? 'جاري تصيير MP4...' : 'تصيير الحلقة النهائية (FFmpeg MP4)'}</span>
        </button>
      </div>

      {renderInfo && (
        <div className="rounded-md border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          {renderInfo}
        </div>
      )}

      <AnimePlayerCanvas project={project} episode={activeEpisode} />

      <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
        <h3 className="font-semibold text-slate-100">مسارات الخط الزمني (Multi-Track Timeline)</h3>
        <div className="space-y-2 text-xs font-mono">
          <div className="flex items-center gap-2">
            <span className="w-28 text-slate-400 shrink-0">VIDEO / SHOTS</span>
            <div className="flex-1 flex gap-1.5 overflow-x-auto pb-1">
              {activeEpisode.scenes.flatMap((sc) =>
                sc.shots.map((sh) => (
                  <div
                    key={sh.id}
                    className="rounded border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-sky-200 whitespace-nowrap shrink-0"
                  >
                    S{sc.sceneNumber}.{sh.shotNumber} ({sh.durationSec}s)
                  </div>
                )),
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-28 text-slate-400 shrink-0">JP VOICE / LIP</span>
            <div className="flex-1 flex gap-1.5 overflow-x-auto pb-1">
              {activeEpisode.scenes.flatMap((sc) =>
                sc.dialogues.map((d) => (
                  <div
                    key={d.id}
                    className={`rounded border px-3 py-2 whitespace-nowrap shrink-0 ${
                      d.audioBase64
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    {d.characterName} ({d.durationSec}s) {d.audioBase64 ? 'WAV' : 'Viseme Only'}
                  </div>
                )),
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-28 text-slate-400 shrink-0">SUBTITLES AR</span>
            <div className="flex-1 flex gap-1.5 overflow-x-auto pb-1">
              {activeEpisode.scenes.flatMap((sc) =>
                sc.dialogues.map((d) => (
                  <div
                    key={`sub-${d.id}`}
                    className="rounded border border-slate-700 bg-slate-900 px-3 py-2 text-slate-300 truncate max-w-[220px] shrink-0"
                  >
                    {d.arabicSubtitle}
                  </div>
                )),
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const QualityControlView: React.FC<AudioPostProps> = ({
  project,
  activeEpisode,
  adminToken,
  onRefreshProject,
}) => {
  const [continuityIssues, setContinuityIssues] = useState<ContinuityIssue[]>([]);
  const [running, setRunning] = useState(false);
  const [repairingSceneId, setRepairingSceneId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const authHeaders = (json = false): Record<string, string> => {
    const h: Record<string, string> = {};
    if (json) h['Content-Type'] = 'application/json';
    if (adminToken) h.Authorization = `Bearer ${adminToken}`;
    return h;
  };

  const runFullAudit = async () => {
    setRunning(true);
    setMsg(null);
    try {
      const [contRes, qcRes] = await Promise.all([
        fetch(`/api/studio/projects/${project.id}/episodes/${activeEpisode.id}/continuity`, {
          method: 'POST',
          headers: authHeaders(false),
        }),
        fetch(`/api/studio/projects/${project.id}/episodes/${activeEpisode.id}/qc`, {
          method: 'POST',
          headers: authHeaders(false),
        }),
      ]);
      const contData = await contRes.json();
      const qcData = await qcRes.json();
      setContinuityIssues(contData.issues ?? []);

      if (qcData.episode) {
        const nextEps = project.episodes.map((ep) =>
          ep.id === activeEpisode.id ? qcData.episode : ep,
        );
        onRefreshProject({ ...project, episodes: nextEps });
      }
    } finally {
      setRunning(false);
    }
  };

  const repairScene = async (sceneId: string) => {
    setRepairingSceneId(sceneId);
    setMsg(null);
    try {
      const res = await fetch(
        `/api/studio/projects/${project.id}/episodes/${activeEpisode.id}/scenes/${sceneId}/repair`,
        {
          method: 'POST',
          headers: authHeaders(true),
          body: JSON.stringify({
            instruction: 'حل أخطاء الاستمرارية وضبط تعبيرات الوجه وتناسق الحوار واللقطات.',
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل إصلاح المشهد.');
      if (data.project) onRefreshProject(data.project);
      setMsg('تمت إعادة إنتاج المشهد المصاب فقط وتحديث تقرير الجودة.');
    } catch (err: any) {
      setMsg(err?.message || 'تعذر إصلاح المشهد.');
    } finally {
      setRepairingSceneId(null);
    }
  };

  const report = activeEpisode.qcReport;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-100">مراقبة الجودة والاستمرارية (Quality Control)</h2>
          <p className="text-sm text-slate-400">
            فحص 15 معياراً إنتاجياً واكتشاف التناقضات الزمنية والتسرب المعرفي وتزامن الحوار وسلامة ملفات الفيديو والصور مع اقتراحات الإصلاح.
          </p>
        </div>

        <button
          type="button"
          disabled={running}
          onClick={runFullAudit}
          className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${running ? 'animate-spin' : ''}`} />
          <span>{running ? 'جاري الفحص...' : 'تشغيل فحص الجودة والاستمرارية'}</span>
        </button>
      </div>

      {msg && (
        <div className="rounded-md border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          {msg}
        </div>
      )}

      {report ? (
        <div className="space-y-5">
          <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs text-slate-400">نتيجة فحص الحلقة {activeEpisode.episodeNumber}</div>
              <div className="text-3xl font-bold font-mono text-amber-400 mt-1">
                {report.overallScore}%
              </div>
            </div>
            <div className="flex items-center gap-2 text-sm">
              {report.approved ? (
                <span className="inline-flex items-center gap-2 text-emerald-400 font-semibold">
                  <CheckCircle2 className="w-5 h-5" />
                  معتمد للنشر والتصدير
                </span>
              ) : (
                <span className="inline-flex items-center gap-2 text-rose-400 font-semibold">
                  <AlertTriangle className="w-5 h-5" />
                  {report.criticalFailureCount > 0
                    ? `يوجد ${report.criticalFailureCount} فشل حرج (يمنع ZIP)`
                    : `توجد ${report.warningCount} تحذيرات قابلة للتحسين`}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#0B101B] divide-y divide-slate-800/80">
            {report.checks.map((chk) => {
              const badgeStatus = chk.status ?? (chk.passed ? 'PASS' : 'WARNING');
              const badgeClass =
                badgeStatus === 'PASS'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : badgeStatus === 'FAIL'
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-300';
              return (
                <div key={chk.code} className="p-4 flex flex-wrap items-start justify-between gap-4 text-xs">
                  <div className="space-y-1 max-w-2xl">
                    <div className="font-semibold text-slate-100">
                      <span className="font-mono text-sky-400 ml-2">{chk.code}</span>
                      {chk.label}
                    </div>
                    <div className="text-slate-400">{chk.details}</div>
                    {chk.suggestions && chk.suggestions.length > 0 && (
                      <div className="text-sky-300 text-[11px] space-y-0.5 pt-1">
                        {chk.suggestions.map((sug, sIdx) => (
                          <div key={sIdx}>↳ اقتراح إصلاح: {sug}</div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="font-mono text-left shrink-0 flex items-center gap-2">
                    <span className="text-slate-300">{chk.score}%</span>
                    <span className={`rounded border px-2 py-0.5 font-semibold ${badgeClass}`}>
                      {badgeStatus}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {report.scenesNeedingRepair.length > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
              <div className="font-semibold text-amber-300 text-sm">
                إعادة إنتاج انتقائية للمشاهد التي فشلت في الجودة:
              </div>
              <div className="flex flex-wrap gap-2">
                {report.scenesNeedingRepair.map((sid) => {
                  const sc = activeEpisode.scenes.find((s) => s.id === sid);
                  return (
                    <button
                      key={sid}
                      type="button"
                      disabled={repairingSceneId === sid}
                      onClick={() => repairScene(sid)}
                      className="inline-flex items-center gap-2 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>
                        {repairingSceneId === sid
                          ? 'جاري الإصلاح...'
                          : `إصلاح المشهد ${sc?.sceneNumber ?? sid}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-8 text-center text-sm text-slate-400">
          اضغط على &quot;تشغيل فحص الجودة والاستمرارية&quot; لتوليد تقرير الحلقة.
        </div>
      )}

      {continuityIssues.length > 0 && (
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-5 space-y-3">
          <h3 className="font-semibold text-sky-400 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" />
            <span>نتائج فحص الاستمرارية والمعرفة ({continuityIssues.length})</span>
          </h3>
          <ul className="space-y-2 text-xs">
            {continuityIssues.map((iss) => (
              <li
                key={iss.id}
                className={iss.severity === 'error' ? 'text-rose-300' : 'text-amber-300'}
              >
                • [{iss.category}] {iss.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
