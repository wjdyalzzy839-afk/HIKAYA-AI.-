import React, { useEffect, useRef, useState } from 'react';
import { Download, Film, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { AnimeProject, DialogueLine, Episode, Scene, VisemeFrame } from '../studio/types.ts';
import { audioSynth } from './AudioSynth.ts';

interface AnimePlayerCanvasProps {
  project: AnimeProject;
  episode: Episode;
  selectedSceneId?: string;
}

interface TimelineSegment {
  scene: Scene;
  startSec: number;
  endSec: number;
}

function getActiveViseme(dialogue: DialogueLine | undefined, elapsedInDialogueMs: number): VisemeFrame['viseme'] {
  if (!dialogue || !dialogue.visemes.length) return 'REST';
  for (const frame of dialogue.visemes) {
    if (elapsedInDialogueMs >= frame.timeMs && elapsedInDialogueMs < frame.timeMs + frame.durationMs) {
      return frame.viseme;
    }
  }
  return 'REST';
}

export const AnimePlayerCanvas: React.FC<AnimePlayerCanvasProps> = ({
  project,
  episode,
  selectedSceneId,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);

  const playedDialogueIdsRef = useRef<Set<string>>(new Set());
  const activeAudioElRef = useRef<HTMLAudioElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  const targetScenes = selectedSceneId
    ? episode.scenes.filter((s) => s.id === selectedSceneId)
    : episode.scenes;

  const segments: TimelineSegment[] = [];
  let totalDuration = 0;
  for (const scene of targetScenes) {
    const shotDur = scene.shots.reduce((acc, s) => acc + s.durationSec, 0);
    const dlgDur = scene.dialogues.reduce((acc, d) => acc + d.durationSec, 0);
    const dur = Math.max(4, shotDur, dlgDur);
    segments.push({ scene, startSec: totalDuration, endSec: totalDuration + dur });
    totalDuration += dur;
  }

  // Render current frame to Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;

    const activeSeg =
      segments.find((seg) => currentTimeSec >= seg.startSec && currentTimeSec < seg.endSec) ??
      segments[0];

    ctx.clearRect(0, 0, w, h);

    if (!activeSeg) {
      ctx.fillStyle = '#05070D';
      ctx.fillRect(0, 0, w, h);
      return;
    }

    const { scene } = activeSeg;
    const localTime = Math.max(0, currentTimeSec - activeSeg.startSec);

    // Find active shot
    let shotCursor = 0;
    let activeShot = scene.shots[0];
    let shotProgress = 0;
    for (const sh of scene.shots) {
      if (localTime >= shotCursor && localTime < shotCursor + sh.durationSec) {
        activeShot = sh;
        shotProgress = (localTime - shotCursor) / Math.max(0.1, sh.durationSec);
        break;
      }
      shotCursor += sh.durationSec;
    }

    // Find active dialogue
    let dlgCursor = 0;
    let activeDialogue: DialogueLine | undefined;
    let dlgElapsedMs = 0;
    for (const d of scene.dialogues) {
      if (localTime >= dlgCursor && localTime < dlgCursor + d.durationSec) {
        activeDialogue = d;
        dlgElapsedMs = (localTime - dlgCursor) * 1000;
        break;
      }
      dlgCursor += d.durationSec;
    }

    // Trigger real Japanese WAV audio if available when playing
    if (isPlaying && audioEnabled && activeDialogue && !playedDialogueIdsRef.current.has(activeDialogue.id)) {
      playedDialogueIdsRef.current.add(activeDialogue.id);
      if (activeDialogue.audioBase64) {
        try {
          if (activeAudioElRef.current) {
            activeAudioElRef.current.pause();
          }
          const audio = new Audio(
            `data:${activeDialogue.audioMimeType || 'audio/wav'};base64,${activeDialogue.audioBase64}`,
          );
          activeAudioElRef.current = audio;
          void audio.play().catch(() => {});
        } catch {
          // ignore autoplay restriction
        }
      }
    }

    // Camera transform
    ctx.save();
    const cam = activeShot?.cameraMovement ?? 'static';
    let zoom = 1;
    let panX = 0;
    if (cam === 'zoom-in') zoom = 1 + shotProgress * 0.12;
    else if (cam === 'zoom-out') zoom = 1.12 - shotProgress * 0.12;
    else if (cam === 'pan-right') panX = -24 + shotProgress * 48;
    else if (cam === 'pan-left') panX = 24 - shotProgress * 48;
    else if (cam === 'tracking') panX = Math.sin(localTime * 1.4) * 18;

    ctx.translate(w / 2 + panX, h / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-w / 2, -h / 2);

    // Sky / Atmosphere Gradient
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (scene.timeOfDay === 'dusk') {
      grad.addColorStop(0, '#09142A');
      grad.addColorStop(0.55, '#1B2D4F');
      grad.addColorStop(1, '#784421');
    } else if (scene.timeOfDay === 'night') {
      grad.addColorStop(0, '#03060E');
      grad.addColorStop(0.6, '#0B1730');
      grad.addColorStop(1, '#0F2442');
    } else if (scene.timeOfDay === 'dawn') {
      grad.addColorStop(0, '#0F1B33');
      grad.addColorStop(0.65, '#334E7B');
      grad.addColorStop(1, '#B47E3A');
    } else {
      grad.addColorStop(0, '#0C2D57');
      grad.addColorStop(0.65, '#1D4E89');
      grad.addColorStop(1, '#2B3A55');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(-50, -50, w + 100, h + 100);

    // Subtle architectural / desert horizon silhouettes
    ctx.fillStyle = 'rgba(5, 7, 13, 0.55)';
    ctx.beginPath();
    ctx.moveTo(-40, h);
    ctx.lineTo(-40, h * 0.68);
    ctx.lineTo(w * 0.18, h * 0.54);
    ctx.lineTo(w * 0.25, h * 0.54);
    ctx.lineTo(w * 0.28, h * 0.64);
    ctx.lineTo(w * 0.55, h * 0.60);
    ctx.lineTo(w * 0.72, h * 0.50);
    ctx.lineTo(w * 0.78, h * 0.50);
    ctx.lineTo(w + 40, h * 0.66);
    ctx.lineTo(w + 40, h);
    ctx.closePath();
    ctx.fill();

    // Ambient floating dust/energy motes
    for (let i = 0; i < 18; i += 1) {
      const px = ((i * 97 + localTime * 22) % (w + 40)) - 20;
      const py = ((i * 53 + Math.sin(localTime + i) * 16) % (h * 0.75)) + 20;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(212, 175, 55, 0.45)' : 'rgba(56, 189, 248, 0.4)';
      ctx.beginPath();
      ctx.arc(px, py, (i % 2) + 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw present characters
    const presentChars = scene.presentCharacterIds
      .map((cid) => project.characters.find((c) => c.id === cid))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    const blinkCycle = localTime % 3.6;
    const isBlinking = blinkCycle > 3.45;

    presentChars.forEach((char, idx) => {
      const spacing = w / (presentChars.length + 1);
      const cx = spacing * (idx + 1);
      const breathe = Math.sin(localTime * 2.2 + idx) * 2.5;
      const cy = h * 0.53 + breathe;
      const isSpeaking = activeDialogue?.characterId === char.id;
      const viseme = isSpeaking ? getActiveViseme(activeDialogue, dlgElapsedMs) : 'REST';
      const { primary, secondary, hair, eyes, skin, accent } = char.referenceSheet.palette;

      // Ground glow if speaking
      if (isSpeaking) {
        ctx.fillStyle = 'rgba(14, 165, 233, 0.14)';
        ctx.beginPath();
        ctx.ellipse(cx, cy + 125, 65, 16, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Coat / Body
      ctx.fillStyle = primary;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 38, cy + 28);
      ctx.lineTo(cx + 38, cy + 28);
      ctx.lineTo(cx + 46, cy + 130);
      ctx.lineTo(cx - 46, cy + 130);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Scarf/collar sway
      const sway = Math.sin(localTime * 3.1 + idx) * 6;
      ctx.fillStyle = secondary;
      ctx.beginPath();
      ctx.moveTo(cx - 24, cy + 28);
      ctx.lineTo(cx + 24, cy + 28);
      ctx.lineTo(cx + 34 + sway, cy + 62);
      ctx.lineTo(cx - 18 + sway, cy + 54);
      ctx.closePath();
      ctx.fill();

      // Neck & Head
      ctx.fillStyle = skin;
      ctx.fillRect(cx - 9, cy + 10, 18, 22);
      ctx.beginPath();
      ctx.ellipse(cx, cy - 12, 26, 30, 0, 0, Math.PI * 2);
      ctx.fill();

      // Hair silhouette
      ctx.fillStyle = hair;
      ctx.beginPath();
      ctx.arc(cx, cy - 18, 29, Math.PI, 0);
      ctx.lineTo(cx + 28, cy - 4);
      ctx.lineTo(cx + 12, cy - 18);
      ctx.lineTo(cx, cy - 8);
      ctx.lineTo(cx - 14, cy - 18);
      ctx.lineTo(cx - 28, cy - 4);
      ctx.closePath();
      ctx.fill();

      // Eyes
      if (isBlinking) {
        ctx.strokeStyle = hair;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(cx - 16, cy - 10);
        ctx.lineTo(cx - 6, cy - 10);
        ctx.moveTo(cx + 6, cy - 10);
        ctx.lineTo(cx + 16, cy - 10);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.ellipse(cx - 11, cy - 10, 5.5, 5.8, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + 11, cy - 10, 5.5, 5.8, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = eyes;
        ctx.beginPath();
        ctx.arc(cx - 11, cy - 10, 3.2, 0, Math.PI * 2);
        ctx.arc(cx + 11, cy - 10, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Mouth / Lip-Sync
      ctx.strokeStyle = '#5C3A2E';
      ctx.fillStyle = '#7F1D1D';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (viseme === 'A') {
        ctx.ellipse(cx, cy + 6, 7, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (viseme === 'O') {
        ctx.ellipse(cx, cy + 6, 4.5, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (viseme === 'E' || viseme === 'I') {
        ctx.rect(cx - 7, cy + 4, 14, 3.5);
        ctx.fill();
      } else if (viseme === 'U') {
        ctx.arc(cx, cy + 6, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.moveTo(cx - 6, cy + 6);
        ctx.lineTo(cx + 6, cy + 6);
        ctx.stroke();
      }
    });

    ctx.restore();

    // Cinematic letterbox & bottom scrim for Arabic Subtitles
    ctx.fillStyle = 'rgba(5, 7, 13, 0.85)';
    ctx.fillRect(0, 0, w, 34);
    const scrim = ctx.createLinearGradient(0, h - 105, 0, h);
    scrim.addColorStop(0, 'rgba(5, 7, 13, 0)');
    scrim.addColorStop(0.35, 'rgba(5, 7, 13, 0.82)');
    scrim.addColorStop(1, 'rgba(5, 7, 13, 0.96)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, h - 105, w, 105);

    // Top metadata line
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      `EP ${episode.episodeNumber} · SCENE ${scene.sceneNumber} · SHOT ${activeShot?.shotNumber ?? 1} (${cam})`,
      16,
      21,
    );

    ctx.fillStyle = '#D4AF37';
    ctx.textAlign = 'right';
    ctx.fillText(`${scene.locationName}`, w - 16, 21);

    // Subtitles
    if (activeDialogue) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#38BDF8';
      ctx.font = '600 13px "Cairo", sans-serif';
      ctx.fillText(
        `${activeDialogue.characterName} — ${activeDialogue.japaneseText}`,
        w / 2,
        h - 56,
      );

      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 18px "Cairo", sans-serif';
      ctx.fillText(activeDialogue.arabicSubtitle, w / 2, h - 24);
    }
  }, [currentTimeSec, isPlaying, audioEnabled, episode, project, selectedSceneId]);

  // Playback animation loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setCurrentTimeSec((prev) => {
        const next = prev + dt;
        if (next >= totalDuration) {
          setIsPlaying(false);
          audioSynth.stopBgm();
          if (recorderRef.current && recorderRef.current.state === 'recording') {
            recorderRef.current.stop();
          }
          return 0;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, totalDuration]);

  const togglePlay = () => {
    if (isPlaying) {
      setIsPlaying(false);
      audioSynth.stopBgm();
      if (activeAudioElRef.current) activeAudioElRef.current.pause();
    } else {
      if (currentTimeSec === 0) {
        playedDialogueIdsRef.current.clear();
      }
      setIsPlaying(true);
      if (audioEnabled) {
        const firstTrack = targetScenes[0]?.bgmTrack ?? 'mystery_ambience';
        audioSynth.playBgm(firstTrack);
      }
    }
  };

  const resetPlayback = () => {
    setIsPlaying(false);
    audioSynth.stopBgm();
    if (activeAudioElRef.current) activeAudioElRef.current.pause();
    playedDialogueIdsRef.current.clear();
    setCurrentTimeSec(0);
  };

  const recordWebm = () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined') return;
    setRecordedUrl(null);
    playedDialogueIdsRef.current.clear();
    setCurrentTimeSec(0);

    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      setRecordedUrl(URL.createObjectURL(blob));
      setIsRecording(false);
    };
    recorderRef.current = recorder;
    recorder.start();
    setIsRecording(true);
    setIsPlaying(true);
    if (audioEnabled) {
      audioSynth.playBgm(targetScenes[0]?.bgmTrack ?? 'mystery_ambience');
    }
  };

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#05070D]">
        <canvas ref={canvasRef} width={860} height={450} className="w-full h-auto block" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800/80 bg-[#0B101B] px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{isPlaying ? 'إيقاف مؤقت' : 'تشغيل المعاينة'}</span>
          </button>

          <button
            type="button"
            onClick={resetPlayback}
            className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 hover:border-slate-500 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-4 h-4" />
            <span>إعادة</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !audioEnabled;
              setAudioEnabled(next);
              if (!next) audioSynth.stopBgm();
            }}
            className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 hover:border-slate-500 transition-colors whitespace-nowrap shrink-0"
          >
            {audioEnabled ? <Volume2 className="w-4 h-4 text-sky-400" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
            <span>{audioEnabled ? 'الصوت مفعل' : 'صامت'}</span>
          </button>
        </div>

        <div className="flex items-center gap-3 flex-1 min-w-[200px]">
          <input
            type="range"
            min={0}
            max={Math.max(1, totalDuration)}
            step={0.1}
            value={currentTimeSec}
            onChange={(e) => setCurrentTimeSec(Number(e.target.value))}
            className="w-full accent-sky-500"
            aria-label="شريط وقت المشهد"
          />
          <span className="font-mono text-xs text-slate-400 whitespace-nowrap shrink-0">
            {currentTimeSec.toFixed(1)}s / {totalDuration.toFixed(1)}s
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isRecording}
            onClick={recordWebm}
            className="inline-flex items-center gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Film className="w-4 h-4" />
            <span>{isRecording ? 'جاري تسجيل WebM...' : 'تسجيل فيديو WebM'}</span>
          </button>

          {recordedUrl && (
            <a
              href={recordedUrl}
              download={`hikaya_ep${episode.episodeNumber}.webm`}
              className="inline-flex items-center gap-2 rounded-md bg-amber-500 px-3 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>تنزيل WebM</span>
            </a>
          )}
        </div>
      </div>
    </div>
  );
};
