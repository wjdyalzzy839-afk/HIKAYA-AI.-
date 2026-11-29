import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { GENERATED_IMAGES_DIR } from './imageEngine.ts';
import { assertSafeFileWithinDir, validateExternalHttpUrl } from './securityMiddleware.ts';
import type {
  AnimeProject,
  Episode,
  RenderedVideoArtifact,
  Scene,
  StoryboardShot,
} from './types.ts';
import { buildEpisodeSubtitlesSRT } from './voiceEngine.ts';

export const GENERATED_VIDEOS_DIR = path.resolve('data/generated/videos');
const TEMP_RENDER_DIR = path.resolve('data/generated/tmp');

export interface ExternalAnimationAdapter {
  id: string;
  name: string;
  mode: 'gpu_cloud' | 'external_worker';
  envKey: 'COMFYUI_API_URL' | 'EXTERNAL_VIDEO_WORKER_URL';
  isAvailable(): boolean;
  notes: string;
}

export interface ExternalWorkerHealthStatus {
  id: string;
  name: string;
  available: boolean;
  reachable: boolean;
  status: 'unconfigured' | 'online' | 'unreachable' | 'invalid_url';
  latencyMs?: number;
  notes: string;
}

export const EXTERNAL_ANIMATION_ADAPTERS: ExternalAnimationAdapter[] = [
  {
    id: 'animatediff-comfyui',
    name: 'AnimateDiff / ComfyUI Worker',
    mode: 'external_worker',
    envKey: 'COMFYUI_API_URL',
    isAvailable: () => Boolean(process.env.COMFYUI_API_URL?.trim()),
    notes: 'يتطلب خادم GPU خارجي متصلاً عبر COMFYUI_API_URL لتحويل الإطارات إلى حركة عصبية كاملة.',
  },
  {
    id: 'cloud-video-gen',
    name: 'Cloud Video Diffusion Adapter',
    mode: 'gpu_cloud',
    envKey: 'EXTERNAL_VIDEO_WORKER_URL',
    isAvailable: () => Boolean(process.env.EXTERNAL_VIDEO_WORKER_URL?.trim()),
    notes: 'واجهة توسعة لمحرك فيديو سحابي خارجي عبر EXTERNAL_VIDEO_WORKER_URL؛ غير مفعلة محلياً في بيئة CPU الحالية.',
  },
];

export async function checkExternalAnimationWorkersHealth(): Promise<
  ExternalWorkerHealthStatus[]
> {
  const results: ExternalWorkerHealthStatus[] = [];
  for (const adapter of EXTERNAL_ANIMATION_ADAPTERS) {
    const rawUrl = process.env[adapter.envKey]?.trim();
    if (!rawUrl) {
      results.push({
        id: adapter.id,
        name: adapter.name,
        available: false,
        reachable: false,
        status: 'unconfigured',
        notes: adapter.notes,
      });
      continue;
    }

    const validation = validateExternalHttpUrl(rawUrl, { allowLoopback: true });
    if (!validation.valid) {
      results.push({
        id: adapter.id,
        name: adapter.name,
        available: true,
        reachable: false,
        status: 'invalid_url',
        notes: `${validation.reason || 'عنوان URL غير صالح'} (${adapter.notes})`,
      });
      continue;
    }

    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const target =
        adapter.id === 'animatediff-comfyui'
          ? new URL('/system_stats', rawUrl).toString()
          : new URL('/health', rawUrl).toString();
      const resp = await fetch(target, {
        method: 'GET',
        signal: controller.signal,
      });
      const latencyMs = Date.now() - startedAt;
      results.push({
        id: adapter.id,
        name: adapter.name,
        available: true,
        reachable: resp.ok,
        status: resp.ok ? 'online' : 'unreachable',
        latencyMs,
        notes: resp.ok
          ? `الخادم متصل ويستجيب (${resp.status}) خلال ${latencyMs}ms.`
          : `الخادم أعاد الحالة HTTP ${resp.status}.`,
      });
    } catch {
      results.push({
        id: adapter.id,
        name: adapter.name,
        available: true,
        reachable: false,
        status: 'unreachable',
        latencyMs: Date.now() - startedAt,
        notes: 'العنوان مضبوط لكن تعذر الوصول إلى خدمة العقدة الخارجية (مهلة الاتصال 1.5ث).',
      });
    } finally {
      clearTimeout(timer);
    }
  }
  return results;
}

export function checkVideoCapabilities(): {
  ffmpegAvailable: boolean;
  ffmpegVersion: string | null;
  ffprobeAvailable: boolean;
  imageMagickAvailable: boolean;
  codecs: { libx264: boolean; aac: boolean };
  subtitlesFilterAvailable: boolean;
  arabicFontAvailable: boolean;
  arabicFontPath: string | null;
  renderKind: 'animatic';
  externalAnimationAdapters: { id: string; name: string; available: boolean; notes: string }[];
} {
  let ffmpegAvailable = false;
  let ffmpegVersion: string | null = null;
  let libx264 = false;
  let aac = false;
  let subtitlesFilterAvailable = false;
  let ffprobeAvailable = false;
  let imageMagickAvailable = false;

  try {
    const out = execFileSync('ffmpeg', ['-version'], { encoding: 'utf-8', stdio: 'pipe' });
    ffmpegAvailable = true;
    ffmpegVersion = out.split('\n')[0]?.trim() || 'ffmpeg';
    const encoders = execFileSync('ffmpeg', ['-encoders'], { encoding: 'utf-8', stdio: 'pipe' });
    libx264 = encoders.includes('libx264');
    aac = encoders.includes(' aac ') || encoders.includes('aac\n');
    const filters = execFileSync('ffmpeg', ['-filters'], { encoding: 'utf-8', stdio: 'pipe' });
    subtitlesFilterAvailable = filters.includes(' subtitles ');
  } catch {
    ffmpegAvailable = false;
  }

  try {
    execFileSync('ffprobe', ['-version'], { stdio: 'pipe' });
    ffprobeAvailable = true;
  } catch {
    ffprobeAvailable = false;
  }

  try {
    execFileSync('convert', ['-version'], { stdio: 'pipe' });
    imageMagickAvailable = true;
  } catch {
    imageMagickAvailable = false;
  }

  const fontCandidates = [
    '/usr/share/fonts/truetype/noto/NotoNaskhArabic-Regular.ttf',
    '/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  ];
  const arabicFontPath = fontCandidates.find((p) => fs.existsSync(p)) ?? null;

  return {
    ffmpegAvailable,
    ffmpegVersion,
    ffprobeAvailable,
    imageMagickAvailable,
    codecs: { libx264, aac },
    subtitlesFilterAvailable,
    arabicFontAvailable: Boolean(arabicFontPath && arabicFontPath.includes('Arabic')),
    arabicFontPath,
    renderKind: 'animatic',
    externalAnimationAdapters: EXTERNAL_ANIMATION_ADAPTERS.map((a) => ({
      id: a.id,
      name: a.name,
      available: a.isAvailable(),
      notes: a.notes,
    })),
  };
}

export async function checkVideoCapabilitiesWithHealth() {
  const base = checkVideoCapabilities();
  const externalWorkersHealth = await checkExternalAnimationWorkersHealth();
  const neuralVideoReady = externalWorkersHealth.some((w) => w.reachable);
  const honestNote = neuralVideoReady
    ? 'عقدة التحريك العصبي الخارجية متصلة وجاهزة، مع إبقاء محرك Animatic MP4 المحلي متاحاً.'
    : 'وضع التصيير الحالي هو Animatic MP4 عبر FFmpeg (تحريك كاميرا وصور ثابتة ومزامنة صوت وترجمة). التحريك العصبي الكامل يتطلب توصيل خادم GPU خارجي (COMFYUI_API_URL أو EXTERNAL_VIDEO_WORKER_URL).';
  return {
    ...base,
    neuralVideoReady,
    honestNote,
    externalWorkersHealth,
  };
}

function getSkyPalette(timeOfDay: Scene['timeOfDay']): [string, string, string] {
  switch (timeOfDay) {
    case 'dawn':
      return ['#1a1738', '#9e4770', '#f6ad55'];
    case 'day':
      return ['#0f294a', '#2b6cb0', '#90cdf4'];
    case 'night':
      return ['#040711', '#0f172a', '#1e293b'];
    case 'dusk':
    default:
      return ['#140d26', '#7c2d12', '#d97706'];
  }
}

function escapeDrawText(str: string): string {
  return str.replace(/\\/g, ' ').replace(/'/g, '').replace(/"/g, '').slice(0, 64);
}

function buildShotAnimaticPng(
  project: AnimeProject,
  scene: Scene,
  shot: StoryboardShot,
  outPngPath: string,
): void {
  const [sky1, , sky3] = getSkyPalette(scene.timeOfDay);
  const chars = project.characters.filter((c) => scene.presentCharacterIds.includes(c.id)).slice(0, 3);
  const locationLabel = escapeDrawText(`${scene.locationName} (${scene.timeOfDay.toUpperCase()})`);
  const sceneTitle = escapeDrawText(`S${scene.sceneNumber} Shot ${shot.shotNumber} [${shot.shotType}]`);

  const args: string[] = [
    '-size',
    '1280x720',
    `gradient:${sky1}-${sky3}`,
    '-fill',
    'rgba(254,240,138,0.32)',
    '-draw',
    'circle 960,175 1018,175',
    '-fill',
    '#0f172a',
    '-draw',
    'polygon 0,540 280,450 580,505 920,465 1280,490 1280,720 0,720',
    '-fill',
    '#090d16',
    '-draw',
    'rectangle 0,550 1280,720',
  ];

  chars.forEach((ch, idx) => {
    const cx = chars.length === 1 ? 640 : chars.length === 2 ? 430 + idx * 420 : 320 + idx * 320;
    const cy = 415;
    const p = ch.referenceSheet.palette;
    const mouthR = idx === 0 && scene.dialogues.length > 0 ? 11 : 4;

    args.push(
      '-fill',
      'rgba(0,0,0,0.45)',
      '-draw',
      `ellipse ${cx},${cy + 185} 68,18 0,360`,
      '-fill',
      p.primary,
      '-stroke',
      '#0f172a',
      '-strokewidth',
      '3',
      '-draw',
      `polygon ${cx - 78},${cy + 175} ${cx - 54},${cy + 48} ${cx + 54},${cy + 48} ${cx + 78},${cy + 175}`,
      '-stroke',
      'none',
      '-fill',
      p.secondary,
      '-draw',
      `polygon ${cx - 32},${cy + 48} ${cx},${cy + 96} ${cx + 32},${cy + 48}`,
      '-fill',
      p.skin,
      '-draw',
      `roundrectangle ${cx - 18},${cy + 16} ${cx + 18},${cy + 52} 8,8`,
      '-stroke',
      '#0f172a',
      '-strokewidth',
      '3',
      '-draw',
      `ellipse ${cx},${cy - 22} 46,52 0,360`,
      '-fill',
      p.hair,
      '-strokewidth',
      '2',
      '-draw',
      `ellipse ${cx},${cy - 54} 48,26 0,360`,
      '-stroke',
      'none',
      '-fill',
      '#ffffff',
      '-draw',
      `ellipse ${cx - 16},${cy - 18} 9,7 0,360`,
      '-draw',
      `ellipse ${cx + 16},${cy - 18} 9,7 0,360`,
      '-fill',
      p.eyes,
      '-draw',
      `circle ${cx - 16},${cy - 18} ${cx - 16},${cy - 13}`,
      '-draw',
      `circle ${cx + 16},${cy - 18} ${cx + 16},${cy - 13}`,
      '-fill',
      '#7f1d1d',
      '-draw',
      `ellipse ${cx},${cy + 6} 9,${mouthR} 0,360`,
    );
  });

  args.push(
    '-fill',
    'rgba(5,7,13,0.78)',
    '-stroke',
    'rgba(56,189,248,0.55)',
    '-strokewidth',
    '1.5',
    '-draw',
    'roundrectangle 28,28 470,86 8,8',
    '-stroke',
    'none',
    '-font',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '-pointsize',
    '18',
    '-fill',
    '#38bdf8',
    '-draw',
    `text 44,54 '${sceneTitle}'`,
    '-font',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '-pointsize',
    '13',
    '-fill',
    '#cbd5e1',
    '-draw',
    `text 44,75 '${locationLabel}'`,
    '-fill',
    '#000000',
    '-draw',
    'rectangle 0,0 1280,22',
    '-draw',
    'rectangle 0,698 1280,720',
    outPngPath,
  );

  execFileSync('convert', args, { stdio: 'pipe' });
}

function getCameraMotionFilter(shot: StoryboardShot, fps: number): string {
  const frames = Math.max(fps, Math.round(shot.durationSec * fps));
  switch (shot.cameraMovement) {
    case 'zoom-in':
      return `scale=2560:1440,zoompan=z='min(zoom+0.0018,1.25)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1280x720:fps=${fps}`;
    case 'zoom-out':
      return `scale=2560:1440,zoompan=z='if(lte(on,1),1.22,max(1.0,zoom-0.0018))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1280x720:fps=${fps}`;
    case 'pan-left':
      return `scale=1600:900,crop=1280:720:x='max(0,320-(n/${frames})*320)':y=90`;
    case 'pan-right':
      return `scale=1600:900,crop=1280:720:x='min(320,(n/${frames})*320)':y=90`;
    case 'tracking':
      return `scale=1440:810,crop=1280:720:x='80+40*sin(n*0.08)':y='45+15*cos(n*0.06)'`;
    case 'static':
    default:
      return `scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2`;
  }
}

export function probeVideoFile(filePath: string): {
  valid: boolean;
  durationSec: number;
  width: number;
  height: number;
  fileSizeBytes: number;
  hasAudioTrack: boolean;
} {
  if (!fs.existsSync(filePath)) {
    return {
      valid: false,
      durationSec: 0,
      width: 0,
      height: 0,
      fileSizeBytes: 0,
      hasAudioTrack: false,
    };
  }
  const stat = fs.statSync(filePath);
  const raw = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath],
    { encoding: 'utf-8' },
  );
  const info = JSON.parse(raw);
  const streams: any[] = Array.isArray(info.streams) ? info.streams : [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');
  const durationSec = Number(info.format?.duration ?? videoStream?.duration ?? 0);

  return {
    valid: Boolean(videoStream) && stat.size > 0 && durationSec > 0,
    durationSec: Number(durationSec.toFixed(2)),
    width: Number(videoStream?.width ?? 1280),
    height: Number(videoStream?.height ?? 720),
    fileSizeBytes: stat.size,
    hasAudioTrack: Boolean(audioStream),
  };
}

export function renderAnimeVideoMP4(options: {
  project: AnimeProject;
  episode: Episode;
  sceneId?: string;
  subtitleLang?: 'ar' | 'en' | 'ja' | 'none';
}): RenderedVideoArtifact {
  const caps = checkVideoCapabilities();
  if (!caps.ffmpegAvailable || !caps.ffprobeAvailable || !caps.codecs.libx264) {
    throw new Error('أدوات FFmpeg/FFprobe أو ترميز H.264 غير متوفرة في النظام.');
  }

  fs.mkdirSync(GENERATED_VIDEOS_DIR, { recursive: true });
  const runTmp = path.join(TEMP_RENDER_DIR, `render_${Date.now()}_${Math.floor(Math.random() * 1000)}`);
  fs.mkdirSync(runTmp, { recursive: true });

  const subtitleLang = options.subtitleLang ?? 'ar';
  const scenes = options.sceneId
    ? options.episode.scenes.filter((s) => s.id === options.sceneId)
    : options.episode.scenes;

  if (scenes.length === 0) {
    throw new Error('لم يتم العثور على مشاهد لتصيير الفيديو.');
  }

  const fps = 24;
  const clipPaths: string[] = [];
  let usesRealAiImages = false;

  try {
    let shotGlobalIdx = 0;
    for (const scene of scenes) {
      for (const shot of scene.shots) {
        shotGlobalIdx += 1;
        const shotPng = path.join(runTmp, `frame_${shotGlobalIdx}.png`);
        const clipMp4 = path.join(runTmp, `clip_${shotGlobalIdx}.mp4`);

        let usedGeneratedImage = false;
        if (shot.generatedImageUrl) {
          const baseName = path.basename(shot.generatedImageUrl);
          try {
            const candidatePath = assertSafeFileWithinDir(GENERATED_IMAGES_DIR, baseName);
            if (fs.existsSync(candidatePath)) {
              // Maintain 16:9 aspect ratio safely without stretching
              execFileSync(
                'convert',
                [
                  candidatePath,
                  '-resize',
                  '1280x720^',
                  '-gravity',
                  'center',
                  '-extent',
                  '1280x720',
                  shotPng,
                ],
                { stdio: 'pipe' },
              );
              usedGeneratedImage = true;
              usesRealAiImages = true;
            }
          } catch {
            usedGeneratedImage = false;
          }
        }

        if (!usedGeneratedImage) {
          buildShotAnimaticPng(options.project, scene, shot, shotPng);
        }

        const motionFilter = getCameraMotionFilter(shot, fps);
        const dur = Math.max(1.5, Number(shot.durationSec || 3));
        const fadeFilters =
          shot.transition === 'fade' || shot.transition === 'dissolve'
            ? `,fade=t=in:st=0:d=0.25,fade=t=out:st=${Math.max(0.5, dur - 0.25).toFixed(2)}:d=0.25`
            : '';

        execFileSync(
          'ffmpeg',
          [
            '-y',
            '-loop',
            '1',
            '-framerate',
            String(fps),
            '-i',
            shotPng,
            '-t',
            String(dur),
            '-vf',
            `${motionFilter}${fadeFilters},format=yuv420p`,
            '-c:v',
            'libx264',
            '-preset',
            'ultrafast',
            '-pix_fmt',
            'yuv420p',
            '-an',
            clipMp4,
          ],
          { stdio: 'pipe' },
        );
        clipPaths.push(clipMp4);
      }
    }

    const videoOnlyMp4 = path.join(runTmp, 'video_only.mp4');
    if (clipPaths.length === 1) {
      fs.copyFileSync(clipPaths[0], videoOnlyMp4);
    } else {
      const concatListPath = path.join(runTmp, 'concat.txt');
      fs.writeFileSync(
        concatListPath,
        clipPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'),
        'utf-8',
      );
      execFileSync(
        'ffmpeg',
        [
          '-y',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          concatListPath,
          '-c',
          'copy',
          videoOnlyMp4,
        ],
        { stdio: 'pipe' },
      );
    }

    const videoInfo = probeVideoFile(videoOnlyMp4);
    const totalDuration = Math.max(2, videoInfo.durationSec);
    const baseAudioWav = path.join(runTmp, 'audio_mix.wav');

    // Keep soft ambient bed very quiet (-32dB / volume 0.025) so dialogue remains clear and balanced
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=110:sample_rate=24000:duration=${totalDuration}`,
        '-af',
        'volume=0.025',
        baseAudioWav,
      ],
      { stdio: 'pipe' },
    );

    const dialogueFiles: { file: string; startSec: number }[] = [];
    let sceneStartCursor = 0;
    for (const scene of scenes) {
      let lineCursor = sceneStartCursor;
      for (let dIdx = 0; dIdx < scene.dialogues.length; dIdx += 1) {
        const d = scene.dialogues[dIdx];
        if (d.audioBase64) {
          const ext =
            d.audioMimeType?.includes('mp3') || d.audioMimeType?.includes('mpeg') ? 'mp3' : 'wav';
          const dlgPath = path.join(runTmp, `dlg_${scene.sceneNumber}_${dIdx}.${ext}`);
          fs.writeFileSync(dlgPath, Buffer.from(d.audioBase64, 'base64'));
          const startAt =
            typeof d.startSecOffset === 'number' && d.startSecOffset >= 0
              ? sceneStartCursor + d.startSecOffset
              : lineCursor;
          dialogueFiles.push({ file: dlgPath, startSec: startAt });
        }
        lineCursor += Math.max(1, d.durationSec);
      }
      const sceneDur = Math.max(
        scene.shots.reduce((acc, s) => acc + s.durationSec, 0),
        lineCursor - sceneStartCursor,
      );
      sceneStartCursor += sceneDur;
    }

    let finalAudioInput = baseAudioWav;
    if (dialogueFiles.length > 0) {
      const mixedWav = path.join(runTmp, 'audio_with_voices.wav');
      const args: string[] = ['-y', '-i', baseAudioWav];
      const filterParts: string[] = ['[0:a]aformat=sample_rates=24000:channel_layouts=mono[base]'];
      const mixLabels = ['[base]'];

      dialogueFiles.forEach((df, idx) => {
        args.push('-i', df.file);
        const delayMs = Math.max(0, Math.round(df.startSec * 1000));
        filterParts.push(
          `[${idx + 1}:a]aformat=sample_rates=24000:channel_layouts=mono,volume=1.35,adelay=${delayMs}|${delayMs}[v${idx}]`,
        );
        mixLabels.push(`[v${idx}]`);
      });

      filterParts.push(
        `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:normalize=0[aout]`,
      );
      args.push('-filter_complex', filterParts.join(';'), '-map', '[aout]', mixedWav);
      execFileSync('ffmpeg', args, { stdio: 'pipe' });
      finalAudioInput = mixedWav;
    }

    const scope = options.sceneId ? 'scene' : 'episode';
    const safeScopeId = (options.sceneId || options.episode.id).replace(/[^a-zA-Z0-9_-]/g, '');
    const fileName = `${options.project.id}_${scope}_${safeScopeId}_${subtitleLang}_${Date.now()}.mp4`;
    const finalMp4Path = assertSafeFileWithinDir(GENERATED_VIDEOS_DIR, fileName);

    const srtContent =
      subtitleLang !== 'none'
        ? buildEpisodeSubtitlesSRT(options.episode, subtitleLang, options.sceneId)
        : '';

    if (subtitleLang !== 'none' && srtContent.trim() && caps.subtitlesFilterAvailable) {
      const srtPath = path.join(runTmp, 'subs.srt');
      fs.writeFileSync(srtPath, srtContent, 'utf-8');
      const escapedSrt = srtPath.replace(/\\/g, '/').replace(/:/g, '\\:');
      execFileSync(
        'ffmpeg',
        [
          '-y',
          '-i',
          videoOnlyMp4,
          '-i',
          finalAudioInput,
          '-vf',
          `subtitles='${escapedSrt}':force_style='FontName=Noto Naskh Arabic,FontSize=20,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BackColour=&H80000000,BorderStyle=3'`,
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-shortest',
          finalMp4Path,
        ],
        { stdio: 'pipe' },
      );
    } else {
      execFileSync(
        'ffmpeg',
        [
          '-y',
          '-i',
          videoOnlyMp4,
          '-i',
          finalAudioInput,
          '-c:v',
          'copy',
          '-c:a',
          'aac',
          '-shortest',
          finalMp4Path,
        ],
        { stdio: 'pipe' },
      );
    }

    const finalProbe = probeVideoFile(finalMp4Path);
    if (!finalProbe.valid || !finalProbe.hasAudioTrack) {
      throw new Error('فشل التحقق من سلامة ملف الفيديو أو المسار الصوتي عبر ffprobe.');
    }

    return {
      id: `vid-${Date.now()}`,
      scope,
      renderKind: 'animatic',
      sceneId: options.sceneId,
      episodeId: options.episode.id,
      subtitleLang,
      fileName,
      videoUrl: `/api/media/videos/${fileName}`,
      durationSec: finalProbe.durationSec,
      width: finalProbe.width,
      height: finalProbe.height,
      fileSizeBytes: finalProbe.fileSizeBytes,
      hasAudioTrack: finalProbe.hasAudioTrack,
      usesRealAiImages,
      renderer: 'ffmpeg-animatic-v1',
      createdAt: new Date().toISOString(),
    };
  } finally {
    fs.rmSync(runTmp, { recursive: true, force: true });
  }
}
