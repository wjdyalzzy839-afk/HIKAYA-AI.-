import fs from 'node:fs';
import path from 'node:path';
import { ContinuityEngine } from './continuityEngine.ts';
import { GENERATED_IMAGES_DIR } from './imageEngine.ts';
import type { AnimeProject, Episode, QCCheckItem, QCReport } from './types.ts';
import { GENERATED_VIDEOS_DIR } from './videoEngine.ts';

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
      .filter((s) => s.dialogues.some((d) => !d.visemes || d.visemes.length === 0))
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

    const missingVideoFile = (episode.renderedVideos ?? []).some((vid) => {
      const full = path.join(GENERATED_VIDEOS_DIR, path.basename(vid.videoUrl));
      return !fs.existsSync(full);
    });

    const outOfOrderScenes = scenes
      .filter((s, idx) => s.sceneNumber !== idx + 1 || s.shots.length === 0)
      .map((s) => s.id);

    const continuityErrorScenes = continuityIssues
      .filter((i) => i.severity === 'error' && i.sceneId)
      .map((i) => i.sceneId as string);

    const historicalFactWarnScenes = continuityIssues
      .filter((i) => i.category === 'historical_fact' && i.sceneId)
      .map((i) => i.sceneId as string);

    const checks: QCCheckItem[] = [
      {
        code: 'QC-01',
        label: 'ثبات هوية الشخصيات والمرجع البصري',
        passed: missingIdentityScenes.length === 0 && scenes.length > 0,
        score: missingIdentityScenes.length === 0 && scenes.length > 0 ? 100 : 50,
        details:
          missingIdentityScenes.length === 0
            ? 'جميع الشخصيات في المشاهد تمتلك ملف هوية ومرجعاً بصرياً.'
            : `${missingIdentityScenes.length} مشهد يحتاج استكمال مرجع الشخصية.`,
        affectedSceneIds: missingIdentityScenes,
      },
      {
        code: 'QC-02',
        label: 'ثبات الملابس والوجوه والتعبيرات',
        passed: missingOutfitOrFaceScenes.length === 0 && scenes.length > 0,
        score: missingOutfitOrFaceScenes.length === 0 && scenes.length > 0 ? 100 : 60,
        details:
          missingOutfitOrFaceScenes.length === 0
            ? 'جميع اللقطات محددة التعبيرات والحركات.'
            : `${missingOutfitOrFaceScenes.length} مشهد تنقصه تفاصيل التعبير أو الحركة.`,
        affectedSceneIds: missingOutfitOrFaceScenes,
      },
      {
        code: 'QC-03',
        label: 'جاهزية أوامر التصميم البصري والإطارات',
        passed: missingVisualPromptScenes.length === 0 && scenes.length > 0,
        score: missingVisualPromptScenes.length === 0 && scenes.length > 0 ? 100 : 40,
        details:
          missingVisualPromptScenes.length === 0
            ? 'جميع اللقطات تحتوي أوامر وصفية ومشاهد مرسومة.'
            : `${missingVisualPromptScenes.length} مشهد بدون لقطات مكتملة.`,
        affectedSceneIds: missingVisualPromptScenes,
      },
      {
        code: 'QC-04',
        label: 'حركة الكاميرا وتوقيت اللقطات',
        passed: missingMotionScenes.length === 0 && scenes.length > 0,
        score: missingMotionScenes.length === 0 && scenes.length > 0 ? 100 : 50,
        details:
          missingMotionScenes.length === 0
            ? 'حركات الكاميرا والمدد الزمنية مضبوطة لكل لقطة.'
            : `${missingMotionScenes.length} مشهد به لقطات بدون حركة كاميرا أو مدة.`,
        affectedSceneIds: missingMotionScenes,
      },
      {
        code: 'QC-05',
        label: 'جودة التمثيل الصوتي (TTS Audio)',
        passed: missingDialogueAudioScenes.length === 0 && scenes.length > 0,
        score: missingDialogueAudioScenes.length === 0 ? 100 : 75,
        details:
          missingDialogueAudioScenes.length === 0
            ? 'تم توليد مقاطع الصوت لجميع الحوارات.'
            : `${missingDialogueAudioScenes.length} مشهد بانتظار توليد الصوت من استوديو الصوت.`,
        affectedSceneIds: missingDialogueAudioScenes,
      },
      {
        code: 'QC-06',
        label: 'تزامن حركة الشفاه (Lip-Sync Visemes)',
        passed: missingLipSyncScenes.length === 0 && scenes.length > 0,
        score: missingLipSyncScenes.length === 0 && scenes.length > 0 ? 100 : 50,
        details:
          missingLipSyncScenes.length === 0
            ? 'تم حساب مخطط الشفاه لكل سطر حوار.'
            : `${missingLipSyncScenes.length} مشهد يفتقر لمخطط حركة الشفاه.`,
        affectedSceneIds: missingLipSyncScenes,
      },
      {
        code: 'QC-07',
        label: 'اكتمال الترجمة العربية واليابانية',
        passed: missingSubtitleScenes.length === 0 && scenes.length > 0,
        score: missingSubtitleScenes.length === 0 && scenes.length > 0 ? 100 : 40,
        details:
          missingSubtitleScenes.length === 0
            ? 'الترجمة العربية والحوار الياباني مكتملان لكل المشاهد.'
            : `${missingSubtitleScenes.length} مشهد تنقصه الترجمة العربية أو اليابانية.`,
        affectedSceneIds: missingSubtitleScenes,
      },
      {
        code: 'QC-08',
        label: 'تناسق الانتقالات والإضاءة بين المشاهد',
        passed: missingTransitionsScenes.length === 0 && scenes.length > 0,
        score: missingTransitionsScenes.length === 0 && scenes.length > 0 ? 100 : 65,
        details:
          missingTransitionsScenes.length === 0
            ? 'الانتقالات والإضاءة محددة بوضوح.'
            : `${missingTransitionsScenes.length} مشهد يحتاج تحديد الإضاءة أو الانتقال.`,
        affectedSceneIds: missingTransitionsScenes,
      },
      {
        code: 'QC-09',
        label: 'استمرارية الأحداث ومعرفة الشخصيات',
        passed: continuityErrorScenes.length === 0,
        score: continuityErrorScenes.length === 0 ? 100 : 30,
        details:
          continuityErrorScenes.length === 0
            ? 'لم تُكتشف تناقضات زمنية أو تسرب معرفي في الحوار.'
            : `تم رصد ${continuityIssues.filter((i) => i.severity === 'error').length} خطأ استمرارية.`,
        affectedSceneIds: Array.from(new Set(continuityErrorScenes)),
      },
      {
        code: 'QC-10',
        label: 'تدقيق الحقائق التاريخية/الجغرافية عبر HIKAYA',
        passed: historicalFactWarnScenes.length === 0,
        score: historicalFactWarnScenes.length === 0 ? 100 : 85,
        details:
          historicalFactWarnScenes.length === 0
            ? 'لا توجد تعارضات مع السجلات الموثقة في قاعدة حكاية.'
            : 'توجد مشاهد تلامس حقائق في قاعدة المعرفة بانتظار المراجعة النهائية.',
        affectedSceneIds: Array.from(new Set(historicalFactWarnScenes)),
      },
      {
        code: 'QC-11',
        label: 'جاهزية حزمة التصدير (ZIP + SRT + MP4/WebM)',
        passed: scenes.length > 0 && continuityErrorScenes.length === 0,
        score: scenes.length > 0 && continuityErrorScenes.length === 0 ? 100 : 50,
        details:
          scenes.length > 0 && continuityErrorScenes.length === 0
            ? 'الحلقة جاهزة لتصدير حزمة المشروع والترجمة ومقاطع الفيديو.'
            : 'يرجى حل أخطاء الاستمرارية أولاً.',
        affectedSceneIds: Array.from(new Set(continuityErrorScenes)),
      },
      {
        code: 'QC-12',
        label: 'سلامة ملفات الصور والفيديو المرتبطة على الخادم',
        passed: missingAssetScenes.length === 0 && !missingVideoFile,
        score: missingAssetScenes.length === 0 && !missingVideoFile ? 100 : 35,
        details:
          missingAssetScenes.length === 0 && !missingVideoFile
            ? 'جميع روابط الصور المولدة وملفات الفيديو MP4 موجودة فعلياً على القرص.'
            : 'تم رصد رابط صورة أو ملف MP4 مفقود من مجلد data/generated.',
        affectedSceneIds: missingAssetScenes,
      },
      {
        code: 'QC-13',
        label: 'تسلسل المشاهد وتماسك ترتيب اللقطات',
        passed: outOfOrderScenes.length === 0 && scenes.length > 0,
        score: outOfOrderScenes.length === 0 && scenes.length > 0 ? 100 : 65,
        details:
          outOfOrderScenes.length === 0
            ? 'ترقيم المشاهد وتسلسل اللقطات متسقان دون فجوات.'
            : `${outOfOrderScenes.length} مشهد به خلل في الترقيم أو خلو من اللقطات.`,
        affectedSceneIds: outOfOrderScenes,
      },
    ];

    const overallScore = Math.round(
      checks.reduce((acc, item) => acc + item.score, 0) / checks.length,
    );

    const repairSet = new Set<string>();
    for (const check of checks) {
      if (!check.passed && check.code !== 'QC-05' && check.code !== 'QC-10') {
        for (const sid of check.affectedSceneIds) {
          repairSet.add(sid);
        }
      }
    }

    return {
      episodeId: episode.id,
      generatedAt: new Date().toISOString(),
      overallScore,
      approved: checks.every((c) => c.passed || c.code === 'QC-05' || c.code === 'QC-10'),
      checks,
      scenesNeedingRepair: Array.from(repairSet),
    };
  }
}
