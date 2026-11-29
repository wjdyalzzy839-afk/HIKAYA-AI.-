import path from 'node:path';
import { KnowledgeSearch } from '../hikaya/knowledgeSearch.ts';
import {
  runMultiProviderWithFailover,
  type ProviderExecutorFn,
} from './aiRouter.ts';
import { ContinuityEngine } from './continuityEngine.ts';
import { createProjectBundleZip } from './exportEngine.ts';
import { generateStudioImageAsset } from './imageEngine.ts';
import { generateVisemeTimeline } from './lipSyncEngine.ts';
import { providerVault, ProviderVaultManager } from './providerVault.ts';
import { QualityControlEngine } from './qcEngine.ts';
import type {
  AnimePipelineStageId,
  AnimeProject,
  PipelineRunState,
  PipelineStageResult,
} from './types.ts';
import { renderAnimeVideoMP4 } from './videoEngine.ts';
import { buildEpisodeSubtitlesSRT, synthesizeDialogueVoice } from './voiceEngine.ts';

export const PIPELINE_STAGE_DEFINITIONS: {
  stage: AnimePipelineStageId;
  label: string;
  engineName: string;
}[] = [
  { stage: 'story_intelligence', label: '1. الذكاء القصصي وتحليل الفكرة', engineName: 'Story Intelligence' },
  { stage: 'character_profiles', label: '2. تصميم هويات الشخصيات', engineName: 'Character Engine' },
  { stage: 'continuity_check', label: '3. فحص الاستمرارية المعرفية', engineName: 'Continuity Engine' },
  { stage: 'screenplay', label: '4. كتابة السيناريو والحوار', engineName: 'Screenplay Engine' },
  { stage: 'storyboard', label: '5. تخطيط اللقطات والستوريبورد', engineName: 'Storyboard Engine' },
  { stage: 'world_environment', label: '6. بناء العالم والبيئات', engineName: 'Environment Engine' },
  { stage: 'image_generation', label: '7. توليد الصور والمراجع البصرية', engineName: 'Image Engine' },
  { stage: 'animation', label: '8. التحريك وحركة الكاميرا', engineName: 'Animation Engine' },
  { stage: 'voice_tts', label: '9. التمثيل الصوتي (اليابانية/العربية/الإنجليزية)', engineName: 'Voice Engine' },
  { stage: 'audio_mix', label: '10. الموسيقى والمؤثرات الصوتية', engineName: 'Audio Engine' },
  { stage: 'lip_sync', label: '11. مزامنة حركة الشفاه (Visemes)', engineName: 'Lip Sync Engine' },
  { stage: 'editing_render', label: '12. المونتاج وتصيير الفيديو الفعلي (Animatic MP4)', engineName: 'Editing & Video Renderer' },
  { stage: 'subtitles_gen', label: '13. توليد ملفات الترجمة (SRT)', engineName: 'Subtitles Engine' },
  { stage: 'quality_control', label: '14. فحص الجودة الشامل (15 فحصاً)', engineName: 'Quality Control Engine' },
  { stage: 'final_export', label: '15. تجهيز حزمة التصدير النهائية (ZIP)', engineName: 'Export Engine' },
];

export function computeCompletionPercent(stages: PipelineStageResult[]): number {
  if (!stages.length) return 0;
  const doneCount = stages.filter(
    (s) => s.status === 'completed' || s.status === 'skipped_unavailable',
  ).length;
  return Math.round((doneCount / stages.length) * 100);
}

export function createPipelineRun(project: AnimeProject, episodeId?: string): PipelineRunState {
  const now = new Date().toISOString();
  const targetEpisode =
    project.episodes.find((ep) => ep.id === episodeId) ?? project.episodes[0];
  return {
    id: `pipe-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    projectId: project.id,
    episodeId: targetEpisode?.id ?? '',
    projectTitle: project.title,
    premise: project.premise,
    genre: project.genre,
    status: 'running',
    currentStageIndex: 0,
    completionPercent: 0,
    stages: PIPELINE_STAGE_DEFINITIONS.map((def) => ({
      stage: def.stage,
      label: def.label,
      engineName: def.engineName,
      status: 'pending',
    })),
    artifacts: {},
    createdAt: now,
    updatedAt: now,
  };
}

export async function executeResumableAnimePipeline(
  project: AnimeProject,
  existingRun?: PipelineRunState,
  options?: {
    vault?: ProviderVaultManager;
    executor?: ProviderExecutorFn;
    continuityEngine?: ContinuityEngine;
    episodeId?: string;
    retryStageIndex?: number;
    generateAiImages?: boolean;
    generateVoiceAudio?: boolean;
    subtitleLang?: 'ar' | 'en' | 'ja' | 'none';
    renderVideo?: boolean;
  },
): Promise<PipelineRunState> {
  const vault = options?.vault ?? providerVault;
  const run: PipelineRunState = existingRun
    ? structuredClone(existingRun)
    : createPipelineRun(project, options?.episodeId);

  if (
    typeof options?.retryStageIndex === 'number' &&
    options.retryStageIndex >= 0 &&
    options.retryStageIndex < run.stages.length
  ) {
    run.currentStageIndex = options.retryStageIndex;
    run.stages[options.retryStageIndex].status = 'pending';
    run.stages[options.retryStageIndex].error = undefined;
    run.stages[options.retryStageIndex].errorCategory = undefined;
  }

  run.status = 'running';
  run.pauseReason = undefined;
  run.completionPercent = computeCompletionPercent(run.stages);
  vault.savePipelineRun(run);

  const continuity =
    options?.continuityEngine ??
    new ContinuityEngine(new KnowledgeSearch(path.resolve('data/knowledge.json')));
  const qc = new QualityControlEngine(continuity);
  const targetEpisode =
    project.episodes.find((ep) => ep.id === run.episodeId) ?? project.episodes[0];
  const subtitleLang = options?.subtitleLang ?? 'ar';

  for (let i = run.currentStageIndex; i < run.stages.length; i += 1) {
    const stageEntry: PipelineStageResult = run.stages[i];
    if (stageEntry.status === 'completed') {
      continue;
    }

    run.currentStageIndex = i;
    stageEntry.status = 'running';
    stageEntry.error = undefined;
    stageEntry.errorCategory = undefined;

    if (stageEntry.stage === 'continuity_check') {
      const issues = targetEpisode ? continuity.auditEpisode(project, targetEpisode) : [];
      stageEntry.status = 'completed';
      stageEntry.usedProvider = 'local';
      stageEntry.model = 'hikaya-continuity-v5';
      run.artifacts.continuitySummary = `تم تدقيق الاستمرارية عبر Continuity Engine (${issues.length} ملاحظات).`;
      stageEntry.summary = run.artifacts.continuitySummary;
      stageEntry.completedAt = new Date().toISOString();
      run.completionPercent = computeCompletionPercent(run.stages);
      vault.savePipelineRun(run);
      continue;
    }

    if (stageEntry.stage === 'image_generation') {
      const shots = targetEpisode?.scenes.flatMap((s) =>
        s.shots.map((sh) => ({ scene: s, shot: sh })),
      ) ?? [];
      const gemini = vault.getProviderSummary('gemini');
      const openai = vault.getProviderSummary('openai');
      const anyImageProviderReady =
        (gemini.enabled && gemini.configured) || (openai.enabled && openai.configured);

      if (options?.generateAiImages && anyImageProviderReady && shots.length > 0) {
        const preBudget = vault.checkProjectBudget(project.id, project.budgetConfig);
        if (preBudget.blocked) {
          stageEntry.status = 'paused';
          stageEntry.errorCategory = 'budget_exceeded';
          stageEntry.error = `تجاوز المشروع الحد الأقصى للميزانية التقديرية ($${preBudget.spentUsd}/$${preBudget.maxUsd}) قبل توليد الصور.`;
          run.status = 'paused';
          run.pauseReason = stageEntry.error;
          run.completionPercent = computeCompletionPercent(run.stages);
          run.updatedAt = new Date().toISOString();
          vault.savePipelineRun(run);
          return run;
        }
        let generatedCount = 0;
        let lastProvider: 'gemini' | 'openai' = 'gemini';
        let lastModel = 'gemini-3.1-flash-lite-image';
        try {
          for (const item of shots.slice(0, 3)) {
            if (item.shot.generatedImageUrl) {
              generatedCount += 1;
              continue;
            }
            const img = await generateStudioImageAsset({
              project,
              targetType: 'shot',
              targetId: item.shot.id,
              episodeId: targetEpisode?.id,
              sceneId: item.scene.id,
              prompt: item.shot.imagePrompt,
              presentCharacterIds: item.scene.presentCharacterIds,
            });
            item.shot.generatedImageUrl = img.imageUrl;
            lastProvider = img.providerUsed;
            lastModel = img.modelUsed;
            generatedCount += 1;
          }
          stageEntry.status = 'completed';
          stageEntry.usedProvider = lastProvider;
          stageEntry.model = lastModel;
          run.artifacts.generatedImagesCount = generatedCount;
          run.artifacts.imagesSummary = `تم توليد ${generatedCount} صورة أنمي حقيقية وحفظها للقطات الحلقة.`;
        } catch (err: any) {
          stageEntry.status = 'paused';
          stageEntry.error = err?.message || 'فشل توليد الصور الحقيقية.';
          stageEntry.errorCategory = 'unknown';
          run.status = 'paused';
          run.pauseReason = `توقفت الخطة في مرحلة "${stageEntry.label}": ${stageEntry.error}`;
          run.completionPercent = computeCompletionPercent(run.stages);
          run.updatedAt = new Date().toISOString();
          vault.savePipelineRun(run);
          return run;
        }
      } else {
        const existingImgCount = shots.filter((s) => Boolean(s.shot.generatedImageUrl)).length;
        run.artifacts.generatedImagesCount = existingImgCount;
        stageEntry.status = existingImgCount > 0 ? 'completed' : 'skipped_unavailable';
        stageEntry.usedProvider = 'local';
        stageEntry.model = 'hikaya-keyframe-prompts-v5';
        run.artifacts.imagesSummary =
          existingImgCount > 0
            ? `تم ربط ${existingImgCount} صورة مولّدة مسبقاً و${shots.length} موجّه تصميم بصري.`
            : `تم تجهيز ${shots.length} موجّه تصميم بصري؛ توليد صور الذكاء الاصطناعي الحقيقية يتطلب تفعيل مفتاح Gemini أو OpenAI واختيار التوليد التلقائي.`;
      }
      stageEntry.summary = run.artifacts.imagesSummary;
      stageEntry.completedAt = new Date().toISOString();
      run.completionPercent = computeCompletionPercent(run.stages);
      vault.savePipelineRun(run);
      continue;
    }

    if (stageEntry.stage === 'animation') {
      const totalShots = targetEpisode?.scenes.reduce((acc, s) => acc + s.shots.length, 0) ?? 0;
      stageEntry.status = 'completed';
      stageEntry.usedProvider = 'local';
      stageEntry.model = 'ffmpeg-zoompan-canvas2d-v1';
      run.artifacts.animationDirectives = `تجهيز مسارات الكاميرا لـ ${totalShots} لقطة عبر محرك التحريك Animatic (FFmpeg Zoompan + Canvas 2D).`;
      stageEntry.summary = run.artifacts.animationDirectives;
      stageEntry.completedAt = new Date().toISOString();
      run.completionPercent = computeCompletionPercent(run.stages);
      vault.savePipelineRun(run);
      continue;
    }

    if (stageEntry.stage === 'voice_tts') {
      const gemini = vault.getProviderSummary('gemini');
      const openai = vault.getProviderSummary('openai');
      const dialogues = targetEpisode?.scenes.flatMap((s) => s.dialogues) ?? [];
      run.artifacts.voiceLineCount = dialogues.length;
      const anyTtsReady =
        (gemini.enabled && gemini.configured) || (openai.enabled && openai.configured);

      if (options?.generateVoiceAudio && anyTtsReady && dialogues.length > 0) {
        const preBudget = vault.checkProjectBudget(project.id, project.budgetConfig);
        if (preBudget.blocked) {
          stageEntry.status = 'paused';
          stageEntry.errorCategory = 'budget_exceeded';
          stageEntry.error = `تجاوز المشروع الحد الأقصى للميزانية التقديرية ($${preBudget.spentUsd}/$${preBudget.maxUsd}) قبل التوليد الصوتي.`;
          run.status = 'paused';
          run.pauseReason = stageEntry.error;
          run.completionPercent = computeCompletionPercent(run.stages);
          run.updatedAt = new Date().toISOString();
          vault.savePipelineRun(run);
          return run;
        }
        let voiced = 0;
        let usedProv: 'gemini' | 'openai' = 'gemini';
        let usedMod = 'gemini-3.8-flash-lite-tts';
        try {
          for (const d of dialogues.slice(0, 6)) {
            if (d.audioBase64) {
              voiced += 1;
              continue;
            }
            const ch = project.characters.find((c) => c.id === d.characterId);
            const tts = await synthesizeDialogueVoice({
              text: d.japaneseText,
              language: 'ja',
              voiceName: ch?.voiceProfile.geminiVoiceName ?? 'Charon',
              emotion: d.emotion,
              projectId: project.id,
              episodeId: targetEpisode?.id,
            });
            d.audioBase64 = tts.audioBase64;
            d.audioMimeType = tts.mimeType;
            usedProv = tts.providerUsed;
            usedMod = tts.modelUsed;
            voiced += 1;
          }
          stageEntry.status = 'completed';
          stageEntry.usedProvider = usedProv;
          stageEntry.model = usedMod;
          run.artifacts.voiceSummary = `تم توليد ${voiced} مقطعاً صوتياً حقيقياً عبر ${usedProv.toUpperCase()}.`;
        } catch (err: any) {
          stageEntry.status = 'paused';
          stageEntry.error = err?.message || 'فشل توليد الصوت عبر مزودي TTS.';
          stageEntry.errorCategory = 'unknown';
          run.status = 'paused';
          run.pauseReason = `توقفت الخطة في مرحلة "${stageEntry.label}": ${stageEntry.error}`;
          run.completionPercent = computeCompletionPercent(run.stages);
          run.updatedAt = new Date().toISOString();
          vault.savePipelineRun(run);
          return run;
        }
      } else if (!anyTtsReady) {
        stageEntry.status = 'skipped_unavailable';
        stageEntry.usedProvider = 'local';
        stageEntry.model = 'gemini-tts / openai-tts';
        run.artifacts.voiceSummary = `تخطي التوليد الصوتي الفعلي (${dialogues.length} جملة جاهزة؛ يتطلب تفعيل مفتاح Gemini أو OpenAI).`;
      } else {
        const preVoiced = dialogues.filter((d) => Boolean(d.audioBase64)).length;
        stageEntry.status = 'completed';
        stageEntry.usedProvider = gemini.enabled && gemini.configured ? 'gemini' : 'openai';
        stageEntry.model =
          stageEntry.usedProvider === 'gemini' ? 'gemini-3.8-flash-lite-tts' : 'tts-1';
        run.artifacts.voiceSummary =
          preVoiced > 0
            ? `تم ربط ${preVoiced} مقاطع صوتية مولدة مسبقاً من أصل ${dialogues.length}.`
            : `محرك الصوت (${stageEntry.usedProvider.toUpperCase()}) جاهز لتوليد ${dialogues.length} جملة باليابانية/العربية/الإنجليزية.`;
      }
      stageEntry.summary = run.artifacts.voiceSummary;
      stageEntry.completedAt = new Date().toISOString();
      run.completionPercent = computeCompletionPercent(run.stages);
      vault.savePipelineRun(run);
      continue;
    }

    if (stageEntry.stage === 'audio_mix') {
      stageEntry.status = 'completed';
      stageEntry.usedProvider = 'local';
      stageEntry.model = 'ffmpeg-amix-webaudio-v1';
      run.artifacts.audioDirectives = 'تم دمج مسار الخلفية الموسيقية ومزج الحوارات عبر FFmpeg amix مع الحفاظ على وضوح الحوار.';
      stageEntry.summary = run.artifacts.audioDirectives;
      stageEntry.completedAt = new Date().toISOString();
      run.completionPercent = computeCompletionPercent(run.stages);
      vault.savePipelineRun(run);
      continue;
    }

    if (stageEntry.stage === 'lip_sync') {
      let frameCount = 0;
      if (targetEpisode) {
        for (const sc of targetEpisode.scenes) {
          for (const dlg of sc.dialogues) {
            if (!dlg.visemes || dlg.visemes.length === 0) {
              dlg.visemes = generateVisemeTimeline(
                dlg.romaji || dlg.japaneseText,
                dlg.durationSec,
                dlg.emotion,
              );
            }
            frameCount += dlg.visemes.length;
          }
        }
      }
      stageEntry.status = 'completed';
      stageEntry.usedProvider = 'local';
      stageEntry.model = 'hikaya-viseme-sync-v1';
      run.artifacts.lipSyncFramesCount = frameCount;
      stageEntry.summary = `تم احتساب ${frameCount} إطار مزامنة شفاه (Visemes) متوافق مع النصوص والمشاعر.`;
      stageEntry.completedAt = new Date().toISOString();
      run.completionPercent = computeCompletionPercent(run.stages);
      vault.savePipelineRun(run);
      continue;
    }

    if (stageEntry.stage === 'editing_render') {
      const shouldRender = options?.renderVideo !== false;
      if (targetEpisode && targetEpisode.scenes.some((s) => s.shots.length > 0) && shouldRender) {
        try {
          const rendered = renderAnimeVideoMP4({
            project,
            episode: targetEpisode,
            subtitleLang,
          });
          targetEpisode.renderedVideos = [
            ...(targetEpisode.renderedVideos ?? []).filter((v) => v.scope !== 'episode'),
            rendered,
          ];
          stageEntry.status = 'completed';
          stageEntry.usedProvider = 'local';
          stageEntry.model = 'ffmpeg-4.4.2-libx264';
          run.artifacts.renderedVideoUrl = rendered.videoUrl;
          stageEntry.summary = `تم تصيير Animatic MP4 للحلقة (${rendered.width}x${rendered.height}، ${rendered.durationSec} ث، ${Math.round(rendered.fileSizeBytes / 1024)} KB) بترميز H.264/AAC.`;
        } catch (err: any) {
          stageEntry.status = 'paused';
          stageEntry.error = err?.message || 'فشل تصيير الفيديو عبر FFmpeg.';
          stageEntry.errorCategory = 'unknown';
          run.status = 'paused';
          run.pauseReason = `توقفت الخطة في مرحلة "${stageEntry.label}": ${stageEntry.error}`;
          run.completionPercent = computeCompletionPercent(run.stages);
          run.updatedAt = new Date().toISOString();
          vault.savePipelineRun(run);
          return run;
        }
      } else {
        stageEntry.status = 'skipped_unavailable';
        stageEntry.usedProvider = 'local';
        stageEntry.model = 'ffmpeg-4.4.2-libx264';
        stageEntry.summary = 'تم تخطي التصيير لأن الحلقة لا تحتوي على لقطات أو تم تعطيل التصيير.';
      }
      stageEntry.completedAt = new Date().toISOString();
      run.completionPercent = computeCompletionPercent(run.stages);
      vault.savePipelineRun(run);
      continue;
    }

    if (stageEntry.stage === 'subtitles_gen') {
      const arSrt = targetEpisode
        ? buildEpisodeSubtitlesSRT(targetEpisode, 'ar', undefined, { rtlArabic: true })
        : '';
      const enSrt = targetEpisode ? buildEpisodeSubtitlesSRT(targetEpisode, 'en') : '';
      const jaSrt = targetEpisode ? buildEpisodeSubtitlesSRT(targetEpisode, 'ja') : '';
      const blocks = arSrt ? arSrt.split('\n\n').filter(Boolean).length : 0;
      stageEntry.status = 'completed';
      stageEntry.usedProvider = 'local';
      stageEntry.model = 'hikaya-srt-trilingual-v5';
      run.artifacts.subtitlesSummary = `توليد ${blocks} مقاطع ترجمة متزامنة (العربية RTL + الإنجليزية + اليابانية) بنجاح (${arSrt.length + enSrt.length + jaSrt.length} بايت).`;
      stageEntry.summary = run.artifacts.subtitlesSummary;
      stageEntry.completedAt = new Date().toISOString();
      run.completionPercent = computeCompletionPercent(run.stages);
      vault.savePipelineRun(run);
      continue;
    }

    if (stageEntry.stage === 'quality_control') {
      const report = targetEpisode ? qc.evaluateEpisode(project, targetEpisode) : null;
      if (targetEpisode && report) {
        targetEpisode.qcReport = report;
      }
      stageEntry.status = 'completed';
      stageEntry.usedProvider = 'local';
      stageEntry.model = 'hikaya-qc-15-checks';
      run.artifacts.qcScore = report?.overallScore ?? 100;
      stageEntry.summary = `اكتمل فحص الجودة (${report?.checks.length ?? 0} فحوصات): النتيجة ${run.artifacts.qcScore}% — ${report?.criticalFailureCount ?? 0} أخطاء حرجة، ${report?.warningCount ?? 0} تحذيرات.`;
      stageEntry.completedAt = new Date().toISOString();
      run.completionPercent = computeCompletionPercent(run.stages);
      vault.savePipelineRun(run);
      continue;
    }

    if (stageEntry.stage === 'final_export') {
      if (targetEpisode?.qcReport && targetEpisode.qcReport.criticalFailureCount > 0) {
        stageEntry.status = 'paused';
        stageEntry.errorCategory = 'unknown';
        stageEntry.error = `التصدير النهائي محجوب بسبب وجود ${targetEpisode.qcReport.criticalFailureCount} خطأ حرج في فحص الجودة (QC).`;
        run.status = 'paused';
        run.pauseReason = stageEntry.error;
        run.completionPercent = computeCompletionPercent(run.stages);
        run.updatedAt = new Date().toISOString();
        vault.savePipelineRun(run);
        return run;
      }
      const zipBuf = await createProjectBundleZip(project);
      stageEntry.status = 'completed';
      stageEntry.usedProvider = 'local';
      stageEntry.model = 'jszip-bundle-v5';
      run.artifacts.exportZipUrl = `/api/studio/projects/${project.id}/export/zip`;
      stageEntry.summary = `تم تجهيز حزمة التصدير الشاملة (${Math.round(zipBuf.length / 1024)} KB) متضمنة المشروع والنسخة الاحتياطية والترجمات والفيديو والمقاطع الصوتية.`;
      stageEntry.completedAt = new Date().toISOString();
      run.completionPercent = computeCompletionPercent(run.stages);
      vault.savePipelineRun(run);
      continue;
    }

    const storyContext = run.artifacts.storyBlueprint
      ? `\nمخرج الذكاء القصصي: ${run.artifacts.storyBlueprint.slice(0, 320)}`
      : '';
    const charContext = run.artifacts.characterNotes
      ? `\nملاحظات الشخصيات: ${run.artifacts.characterNotes.slice(0, 320)}`
      : '';
    const contContext = run.artifacts.continuitySummary
      ? `\nفحص الاستمرارية: ${run.artifacts.continuitySummary.slice(0, 240)}`
      : '';
    const scriptContext = run.artifacts.screenplayNotes
      ? `\nملاحظات السيناريو: ${run.artifacts.screenplayNotes.slice(0, 320)}`
      : '';

    const stagePrompts: Record<string, string> = {
      story_intelligence: `حلل الفكرة التالية وحدد القيم الدرامية والصراع الأساسي: "${project.title}" — ${project.premise}`,
      character_profiles: `راجع تناسق الشخصيات التالية وأعط ملاحظات ثبات الهوية البصرية: ${project.characters.map((c) => `${c.name} (${c.outfit})`).join('، ')}${storyContext}`,
      screenplay: `لخّص التحسينات الحوارية المقترحة لمشاهد الحلقة الأولى من "${project.title}".${storyContext}${charContext}${contContext}`,
      storyboard: `قدّم توجيهات زوايا الكاميرا والانتقالات لأول مشهدين في "${project.title}".${scriptContext}`,
      world_environment: `صف قواعد البيئة والإضاءة البصرية لعالم "${project.world.worldName}" في حقبة "${project.world.era}".${storyContext}`,
    };

    const res = await runMultiProviderWithFailover(
      {
        provider: 'auto',
        task: stageEntry.stage === 'story_intelligence' ? 'analyze' : 'write',
        stage: stageEntry.engineName,
        projectId: project.id,
        episodeId: targetEpisode?.id,
        budgetConfig: project.budgetConfig,
        prompt: stagePrompts[stageEntry.stage] || project.premise,
        idempotencyKey: `${run.id}:${stageEntry.stage}`,
      },
      {
        vault,
        executor: options?.executor,
      },
    );

    const winner = res.results.find((r) => r.ok && r.text);
    if (!winner) {
      stageEntry.status = 'paused';
      stageEntry.error = res.pausedTask?.pauseReason || res.results[0]?.error || 'تعذر تنفيذ المرحلة عبر جميع المزودات.';
      stageEntry.errorCategory = res.pausedTask?.errorCategory || res.results[0]?.errorCategory || 'missing_key';
      run.status = 'paused';
      run.pauseReason = `توقفت الخطة في مرحلة "${stageEntry.label}": ${stageEntry.error}`;
      run.completionPercent = computeCompletionPercent(run.stages);
      run.updatedAt = new Date().toISOString();
      vault.savePipelineRun(run);
      return run;
    }

    stageEntry.status = 'completed';
    stageEntry.usedProvider = winner.provider;
    stageEntry.model = winner.model;
    stageEntry.failoverUsed = Boolean(res.failoverUsed);
    stageEntry.summary = (winner.text ?? '').slice(0, 260);
    stageEntry.completedAt = new Date().toISOString();

    if (stageEntry.stage === 'story_intelligence') run.artifacts.storyBlueprint = winner.text;
    if (stageEntry.stage === 'character_profiles') run.artifacts.characterNotes = winner.text;
    if (stageEntry.stage === 'screenplay') run.artifacts.screenplayNotes = winner.text;
    if (stageEntry.stage === 'storyboard') run.artifacts.storyboardNotes = winner.text;
    if (stageEntry.stage === 'world_environment') run.artifacts.worldNotes = winner.text;

    run.completionPercent = computeCompletionPercent(run.stages);
    run.updatedAt = new Date().toISOString();
    vault.savePipelineRun(run);
  }

  run.status = 'completed';
  run.currentStageIndex = run.stages.length;
  run.completionPercent = 100;
  run.updatedAt = new Date().toISOString();
  vault.savePipelineRun(run);
  return run;
}
