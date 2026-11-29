import fs from 'node:fs';
import path from 'node:path';
import { ContinuityEngine } from './continuityEngine.ts';
import { GENERATED_IMAGES_DIR } from './imageEngine.ts';
import type { AnimeProject, Episode, QCCheckItem, QCCheckStatus, QCReport } from './types.ts';
import { GENERATED_VIDEOS_DIR, probeVideoFile } from './videoEngine.ts';

function makeCheck(item: {
  code: string;
  label: string;
  passed: boolean;
  critical: boolean;
  score: number;
  details: string;
  affectedSceneIds: string[];
  suggestions?: string[];
}): QCCheckItem {
  const status: QCCheckStatus = item.passed ? 'PASS' : item.critical ? 'FAIL' : 'WARNING';
  return {
    ...item,
    status,
    suggestions: item.passed ? [] : item.suggestions ?? [],
  };
}

export class QualityControlEngine {
  private readonly continuity: ContinuityEngine;

  constructor(continuity: ContinuityEngine) {
    this.continuity = continuity;
  }

  evaluateEpisode(project: AnimeProject, episode: Episode): QCReport {
    const scenes = episode.scenes;
    const continuityIssues = this.continuity.auditEpisode(project, episode);
    const charMap = new Map(project.characters.map((c) => [c.id, c]));

    const missingIdentityScenes = scenes
      .filter((s) =>
        s.presentCharacterIds.some((cid) => {
          const c = charMap.get(cid);
          return !c || !c.referenceSheet?.frontPoseDesc || !c.outfit;
        }),
      )
      .map((s) => s.id);

    const missingOutfitOrFaceScenes = scenes
      .filter((s) =>
        s.shots.some((sh) => !sh.facialExpression?.trim() || !sh.characterActions?.trim()),
      )
      .map((s) => s.id);

    const missingVisualPromptScenes = scenes
      .filter((s) => s.shots.length === 0 || s.shots.some((sh) => !sh.imagePrompt?.trim()))
      .map((s) => s.id);

    const missingMotionScenes = scenes
      .filter((s) => s.shots.some((sh) => !sh.cameraMovement || sh.durationSec <= 0))
      .map((s) => s.id);

    const missingDialogueAudioScenes = scenes
      .filter((s) => s.dialogues.some((d) => !d.audioBase64))
      .map((s) => s.id);

    const missingLipSyncScenes = scenes
      .filter((s) => s.dialogues.some((d) => !d.visemes || d.visemes.length === 0 || d.durationSec <= 0))
      .map((s) => s.id);

    const missingSubtitleScenes = scenes
      .filter((s) =>
        s.dialogues.some((d) => !d.arabicSubtitle?.trim() || !d.japaneseText?.trim()),
      )
      .map((s) => s.id);

    const missingTransitionsScenes = scenes
      .filter((s) => s.shots.some((sh) => !sh.transition || !sh.lighting?.trim()))
      .map((s) => s.id);

    const missingAssetScenes = scenes
      .filter((s) =>
        s.shots.some((sh) => {
          if (!sh.generatedImageUrl) return false;
          const full = path.join(GENERATED_IMAGES_DIR, path.basename(sh.generatedImageUrl));
          return !fs.existsSync(full);
        }),
      )
      .map((s) => s.id);

    let corruptOrMissingVideo = false;
    for (const vid of episode.renderedVideos ?? []) {
      const full = path.join(GENERATED_VIDEOS_DIR, path.basename(vid.videoUrl));
      if (!fs.existsSync(full)) {
        corruptOrMissingVideo = true;
        break;
      }
      try {
        const probe = probeVideoFile(full);
        if (!probe.valid || !probe.hasAudioTrack) {
          corruptOrMissingVideo = true;
          break;
        }
      } catch {
        corruptOrMissingVideo = true;
        break;
      }
    }

    const outOfOrderScenes = scenes
      .filter((s, idx) => s.sceneNumber !== idx + 1 || s.shots.length === 0)
      .map((s) => s.id);

    const continuityErrorScenes = continuityIssues
      .filter((i) => i.severity === 'error' && i.sceneId)
      .map((i) => i.sceneId as string);

    const historicalFactWarnScenes = continuityIssues
      .filter((i) => i.category === 'historical_fact' && i.sceneId)
      .map((i) => i.sceneId as string);

    const duplicateOrDriftScenes = continuityIssues
      .filter(
        (i) =>
          (i.category === 'duplicate_scene' ||
            i.category === 'outfit_drift' ||
            i.category === 'premature_appearance') &&
          i.sceneId,
      )
      .map((i) => i.sceneId as string);

    const durationMismatchScenes = scenes
      .filter((s) => {
        const shotSum = s.shots.reduce((acc, sh) => acc + Math.max(0, sh.durationSec), 0);
        const dlgSum = s.dialogues.reduce((acc, d) => acc + Math.max(0, d.durationSec), 0);
        const hasNegativeTiming = s.dialogues.some(
          (d) => d.durationSec <= 0 || (typeof d.startSecOffset === 'number' && d.startSecOffset < 0),
        );
        return shotSum <= 0 || hasNegativeTiming || (dlgSum > 0 && dlgSum > shotSum + 4);
      })
      .map((s) => s.id);

    const zeroDurationScene = scenes.some(
      (s) => s.shots.reduce((acc, sh) => acc + Math.max(0, sh.durationSec), 0) <= 0,
    );

    const checks: QCCheckItem[] = [
      makeCheck({
        code: 'QC-01',
        label: 'ثبات هوية الشخصيات والمرجع البصري',
        critical: true,
        passed: missingIdentityScenes.length === 0 && scenes.length > 0,
        score: missingIdentityScenes.length === 0 && scenes.length > 0 ? 100 : 40,
        details:
          missingIdentityScenes.length === 0
            ? 'جميع الشخصيات في المشاهد تمتلك ملف هوية ومرجعاً بصرياً.'
            : `${missingIdentityScenes.length} مشهد يحتاج استكمال مرجع الشخصية.`,
        affectedSceneIds: missingIdentityScenes,
        suggestions: ['أكمل وصف الزي والوقفة الأمامية لكل شخصية في استوديو الشخصيات.'],
      }),
      makeCheck({
        code: 'QC-02',
        label: 'ثبات الملابس والوجوه والتعبيرات',
        critical: false,
        passed: missingOutfitOrFaceScenes.length === 0 && scenes.length > 0,
        score: missingOutfitOrFaceScenes.length === 0 && scenes.length > 0 ? 100 : 65,
        details:
          missingOutfitOrFaceScenes.length === 0
            ? 'جميع اللقطات محددة التعبيرات والحركات.'
            : `${missingOutfitOrFaceScenes.length} مشهد تنقصه تفاصيل التعبير أو الحركة.`,
        affectedSceneIds: missingOutfitOrFaceScenes,
        suggestions: ['أضف التعبير الوجهي وحركة الشخصية داخل لقطات السيناريو والستوريبورد.'],
      }),
      makeCheck({
        code: 'QC-03',
        label: 'جاهزية أوامر التصميم البصري والإطارات',
        critical: true,
        passed: missingVisualPromptScenes.length === 0 && scenes.length > 0,
        score: missingVisualPromptScenes.length === 0 && scenes.length > 0 ? 100 : 40,
        details:
          missingVisualPromptScenes.length === 0
            ? 'جميع اللقطات تحتوي أوامر وصفية ومشاهد مرسومة.'
            : `${missingVisualPromptScenes.length} مشهد بدون لقطات مكتملة.`,
        affectedSceneIds: missingVisualPromptScenes,
        suggestions: ['تأكد من وجود لقطة واحدة على الأقل وموجّه imagePrompt في كل مشهد.'],
      }),
      makeCheck({
        code: 'QC-04',
        label: 'حركة الكاميرا وتوقيت اللقطات',
        critical: true,
        passed: missingMotionScenes.length === 0 && scenes.length > 0,
        score: missingMotionScenes.length === 0 && scenes.length > 0 ? 100 : 50,
        details:
          missingMotionScenes.length === 0
            ? 'حركات الكاميرا والمدد الزمنية مضبوطة لكل لقطة.'
            : `${missingMotionScenes.length} مشهد به لقطات بدون حركة كاميرا أو مدة.`,
        affectedSceneIds: missingMotionScenes,
        suggestions: ['حدد cameraMovement ومدة موجبة (durationSec > 0) لكل لقطة.'],
      }),
      makeCheck({
        code: 'QC-05',
        label: 'جودة التمثيل الصوتي (TTS Audio)',
        critical: false,
        passed: missingDialogueAudioScenes.length === 0 && scenes.length > 0,
        score: missingDialogueAudioScenes.length === 0 ? 100 : 75,
        details:
          missingDialogueAudioScenes.length === 0
            ? 'تم توليد مقاطع الصوت لجميع الحوارات.'
            : `${missingDialogueAudioScenes.length} مشهد بانتظار توليد الصوت من استوديو الصوت (تحذير غير مانع للتصدير).`,
        affectedSceneIds: missingDialogueAudioScenes,
        suggestions: ['افتح استوديو الصوت أو الدبلجة لتوليد الصوت عبر Gemini/OpenAI TTS.'],
      }),
      makeCheck({
        code: 'QC-06',
        label: 'تزامن حركة الشفاه (Lip-Sync Visemes)',
        critical: false,
        passed: missingLipSyncScenes.length === 0 && scenes.length > 0,
        score: missingLipSyncScenes.length === 0 && scenes.length > 0 ? 100 : 60,
        details:
          missingLipSyncScenes.length === 0
            ? 'تم حساب مخطط الشفاه لكل سطر حوار.'
            : `${missingLipSyncScenes.length} مشهد يفتقر لمخطط حركة الشفاه أو به مدة غير صالحة.`,
        affectedSceneIds: missingLipSyncScenes,
        suggestions: ['شغّل خطوة lip_sync أو احسب الفونيمات من استوديو الصوت.'],
      }),
      makeCheck({
        code: 'QC-07',
        label: 'اكتمال الترجمة العربية واليابانية',
        critical: true,
        passed: missingSubtitleScenes.length === 0 && scenes.length > 0,
        score: missingSubtitleScenes.length === 0 && scenes.length > 0 ? 100 : 35,
        details:
          missingSubtitleScenes.length === 0
            ? 'الترجمة العربية والحوار الياباني مكتملان لكل المشاهد.'
            : `${missingSubtitleScenes.length} مشهد تنقصه الترجمة العربية أو اليابانية.`,
        affectedSceneIds: missingSubtitleScenes,
        suggestions: ['أكمل الحقول المفقودة في تبويب الترجمة والدبلجة (Subtitles & Dubbing).'],
      }),
      makeCheck({
        code: 'QC-08',
        label: 'تناسق الانتقالات والإضاءة بين المشاهد',
        critical: false,
        passed: missingTransitionsScenes.length === 0 && scenes.length > 0,
        score: missingTransitionsScenes.length === 0 && scenes.length > 0 ? 100 : 70,
        details:
          missingTransitionsScenes.length === 0
            ? 'الانتقالات والإضاءة محددة بوضوح.'
            : `${missingTransitionsScenes.length} مشهد يحتاج تحديد الإضاءة أو الانتقال.`,
        affectedSceneIds: missingTransitionsScenes,
        suggestions: ['حدّد transition و lighting داخل كل لقطة لضمان سلاسة المونتاج.'],
      }),
      makeCheck({
        code: 'QC-09',
        label: 'استمرارية الأحداث ومعرفة الشخصيات',
        critical: true,
        passed: continuityErrorScenes.length === 0,
        score: continuityErrorScenes.length === 0 ? 100 : 25,
        details:
          continuityErrorScenes.length === 0
            ? 'لم تُكتشف تناقضات زمنية أو ظهور مبكر أو تسرب معرفي في الحوار.'
            : `تم رصد ${continuityIssues.filter((i) => i.severity === 'error').length} خطأ استمرارية حرج.`,
        affectedSceneIds: Array.from(new Set(continuityErrorScenes)),
        suggestions: ['استخدم زر الإصلاح التلقائي في السيناريو أو راجع ظهور الشخصيات وتسرب المعلومات.'],
      }),
      makeCheck({
        code: 'QC-10',
        label: 'تدقيق الحقائق التاريخية/الجغرافية عبر HIKAYA',
        critical: false,
        passed: historicalFactWarnScenes.length === 0,
        score: historicalFactWarnScenes.length === 0 ? 100 : 85,
        details:
          historicalFactWarnScenes.length === 0
            ? 'لا توجد تعارضات مع السجلات الموثقة في قاعدة حكاية.'
            : 'توجد مشاهد تلامس حقائق في قاعدة المعرفة بانتظار الاعتماد البشري (تحذير).',
        affectedSceneIds: Array.from(new Set(historicalFactWarnScenes)),
        suggestions: ['اعتمد السجلات التاريخية من محرك المعرفة قبل النشر النهائي.'],
      }),
      makeCheck({
        code: 'QC-11',
        label: 'جاهزية حزمة التصدير (ZIP + SRT + MP4)',
        critical: true,
        passed: scenes.length > 0 && continuityErrorScenes.length === 0 && !corruptOrMissingVideo,
        score: scenes.length > 0 && continuityErrorScenes.length === 0 && !corruptOrMissingVideo ? 100 : 40,
        details:
          scenes.length > 0 && continuityErrorScenes.length === 0 && !corruptOrMissingVideo
            ? 'الحلقة جاهزة لتصدير حزمة المشروع والترجمة ومقاطع الفيديو.'
            : 'التصدير النهائي محجوب لحين حل الأخطاء الحرجة في الاستمرارية أو ملفات الفيديو.',
        affectedSceneIds: Array.from(new Set(continuityErrorScenes)),
        suggestions: ['عالج أخطاء الاستمرارية الحرجة أو أعد تصيير الفيديو قبل طلب حزمة ZIP.'],
      }),
      makeCheck({
        code: 'QC-12',
        label: 'سلامة ملفات الصور والفيديو المرتبطة على الخادم (FFprobe)',
        critical: true,
        passed: missingAssetScenes.length === 0 && !corruptOrMissingVideo,
        score: missingAssetScenes.length === 0 && !corruptOrMissingVideo ? 100 : 30,
        details:
          missingAssetScenes.length === 0 && !corruptOrMissingVideo
            ? 'جميع روابط الصور المولدة وملفات الفيديو MP4 صالحة ومفحوصة عبر FFprobe.'
            : 'تم رصد صورة مفقودة أو ملف MP4 غير صالح في data/generated.',
        affectedSceneIds: missingAssetScenes,
        suggestions: ['أعد توليد الصور أو تصيير الفيديو التالف من استوديو الصور/التحريك.'],
      }),
      makeCheck({
        code: 'QC-13',
        label: 'تسلسل المشاهد وتماسك ترتيب اللقطات',
        critical: true,
        passed: outOfOrderScenes.length === 0 && scenes.length > 0,
        score: outOfOrderScenes.length === 0 && scenes.length > 0 ? 100 : 50,
        details:
          outOfOrderScenes.length === 0
            ? 'ترقيم المشاهد وتسلسل اللقطات متسقان دون فجوات.'
            : `${outOfOrderScenes.length} مشهد به خلل في الترقيم أو خلو من اللقطات.`,
        affectedSceneIds: outOfOrderScenes,
        suggestions: ['أعد ترقيم المشاهد (1..N) وأضف لقطة واحدة على الأقل لكل مشهد.'],
      }),
      makeCheck({
        code: 'QC-14',
        label: 'اكتشاف المشاهد المكررة وانحراف الملابس',
        critical: false,
        passed: duplicateOrDriftScenes.length === 0,
        score: duplicateOrDriftScenes.length === 0 ? 100 : 75,
        details:
          duplicateOrDriftScenes.length === 0
            ? 'لا توجد مشاهد مكررة أو انحرافات غير مصرح بها في ملابس الشخصيات.'
            : `تم رصد ملاحظة في ${Array.from(new Set(duplicateOrDriftScenes)).length} مشهد حول تكرار أو تغيّر ملابس.`,
        affectedSceneIds: Array.from(new Set(duplicateOrDriftScenes)),
        suggestions: ['راجع وصف الملابس في اللقطات مقارنة بملف الشخصية القياسي.'],
      }),
      makeCheck({
        code: 'QC-15',
        label: 'تزامن مدة الصوت والحوار مع مدة المشهد',
        critical: zeroDurationScene || scenes.length === 0,
        passed: durationMismatchScenes.length === 0 && scenes.length > 0,
        score: zeroDurationScene || scenes.length === 0 ? 40 : durationMismatchScenes.length === 0 ? 100 : 80,
        details:
          durationMismatchScenes.length === 0 && scenes.length > 0
            ? 'مدد اللقطات متوافقة زمنياً مع طول الحوار في كل مشهد.'
            : 'مدة الحوار أطول من مدة اللقطات أو تحتوي توقيتاً غير صالح في بعض المشاهد.',
        affectedSceneIds: durationMismatchScenes,
        suggestions: ['مدّد مدة اللقطات في الستوريبورد أو اختصر مدة الحوارات لتفادي التداخل.'],
      }),
    ];

    const overallScore = Math.round(
      checks.reduce((acc, item) => acc + item.score, 0) / checks.length,
    );

    const criticalFailureCount = checks.filter((c) => c.status === 'FAIL').length;
    const warningCount = checks.filter((c) => c.status === 'WARNING').length;

    const repairSet = new Set<string>();
    for (const check of checks) {
      if (check.status === 'FAIL') {
        for (const sid of check.affectedSceneIds) {
          repairSet.add(sid);
        }
      }
    }

    return {
      episodeId: episode.id,
      generatedAt: new Date().toISOString(),
      overallScore,
      approved: criticalFailureCount === 0,
      criticalFailureCount,
      warningCount,
      checks,
      scenesNeedingRepair: Array.from(repairSet),
    };
  }
}
