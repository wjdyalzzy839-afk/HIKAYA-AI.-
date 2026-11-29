import path from 'node:path';
import { KnowledgeSearch } from '../hikaya/knowledgeSearch.ts';
import { runMultiProviderWithFailover, type ProviderExecutorFn } from './aiRouter.ts';
import { ContinuityEngine } from './continuityEngine.ts';
import { providerVault, ProviderVaultManager } from './providerVault.ts';
import type {
  AnimeProject,
  Episode,
  ManagedProviderId,
  ScriptReviewFinding,
  ScriptReviewReport,
} from './types.ts';

export async function reviewEpisodeScript(
  project: AnimeProject,
  episode: Episode,
  options?: {
    includeAiCritique?: boolean;
    vault?: ProviderVaultManager;
    continuityEngine?: ContinuityEngine;
    executor?: ProviderExecutorFn;
  },
): Promise<ScriptReviewReport> {
  const vault = options?.vault ?? providerVault;
  const continuity =
    options?.continuityEngine ??
    new ContinuityEngine(new KnowledgeSearch(path.resolve('data/knowledge.json')));

  const strengths: string[] = [];
  const issues: ScriptReviewFinding[] = [];
  const recommendations: string[] = [];

  const continuityIssues = continuity.auditEpisode(project, episode);
  for (const ci of continuityIssues) {
    issues.push({
      severity: ci.severity === 'error' ? 'critical' : 'warning',
      category: 'continuity',
      sceneId: ci.sceneId,
      message: ci.message,
      recommendation: 'راجع استمرارية الحدث أو استخدم الإصلاح التلقائي غير التدميري.',
    });
  }

  if (episode.scenes.length >= 2) {
    strengths.push(`الحلقة مبنية على ${episode.scenes.length} مشاهد متسلسلة مع انتقالات واضحة.`);
  } else {
    issues.push({
      severity: 'warning',
      category: 'pacing',
      message: 'عدد المشاهد في الحلقة قليل جداً لتشكيل قوس درامي متكامل.',
      recommendation: 'قسّم الأحداث إلى 3 مشاهد على الأقل (تمهيد، تصاعد، ذروة).',
    });
  }

  let totalShotSec = 0;
  let totalDialogueSec = 0;
  let totalLines = 0;
  const emotionsUsed = new Set<string>();
  const charMap = new Map(project.characters.map((c) => [c.id, c]));

  for (const scene of episode.scenes) {
    const sceneShotSec = scene.shots.reduce((acc, s) => acc + Math.max(0, s.durationSec), 0);
    const sceneDlgSec = scene.dialogues.reduce((acc, d) => acc + Math.max(0, d.durationSec), 0);
    totalShotSec += sceneShotSec;
    totalDialogueSec += sceneDlgSec;

    if (sceneDlgSec > sceneShotSec + 3) {
      issues.push({
        severity: 'warning',
        category: 'pacing',
        sceneId: scene.id,
        message: `المشهد ${scene.sceneNumber}: مدة الحوار (${sceneDlgSec.toFixed(1)}ث) تتجاوز مدة اللقطات (${sceneShotSec.toFixed(1)}ث).`,
        recommendation: 'أطل مدة اللقطات في الستوريبورد أو اختصر بعض الجمل لتجنب التزاحم الصوتي.',
      });
    }

    for (const dlg of scene.dialogues) {
      totalLines += 1;
      emotionsUsed.add(dlg.emotion);

      if (!scene.presentCharacterIds.includes(dlg.characterId)) {
        issues.push({
          severity: 'critical',
          category: 'character_arc',
          sceneId: scene.id,
          message: `المشهد ${scene.sceneNumber}: المتحدث (${dlg.characterName}) غير مدرج ضمن الشخصيات الحاضرة في المشهد.`,
          recommendation: 'أضف الشخصية إلى presentCharacterIds أو صحح إسناد الحوار.',
        });
      }

      if (!dlg.arabicSubtitle?.trim() || !dlg.japaneseText?.trim()) {
        issues.push({
          severity: 'warning',
          category: 'subtitles',
          sceneId: scene.id,
          message: `المشهد ${scene.sceneNumber}: سطر حوار لـ ${dlg.characterName} يفتقر للترجمة العربية أو النص الياباني.`,
          recommendation: 'أكمل الترجمة من استوديو الترجمة والدبلجة (Subtitles & Dubbing).',
        });
      }

      const ch = charMap.get(dlg.characterId);
      if (ch?.speechDialect && ch.speechDialect.includes('فصحى') && /[إيش|ليش|عشان]/.test(dlg.arabicSubtitle)) {
        issues.push({
          severity: 'info',
          category: 'dialogue',
          sceneId: scene.id,
          message: `المشهد ${scene.sceneNumber}: استخدام مفردة عامية في حوار "${ch.name}" رغم تحديد أسلوبه بالفصحى.`,
          recommendation: 'وحّد أسلوب الحوار مع نبرة الشخصية المحددة في ملفها.',
        });
      }
    }
  }

  if (emotionsUsed.size >= 2) {
    strengths.push(`تنوع انفعالي جيد في الحوارات (${Array.from(emotionsUsed).join('، ')}).`);
  } else if (totalLines > 2) {
    issues.push({
      severity: 'info',
      category: 'dialogue',
      message: 'النبرة الانفعالية لجميع الحوارات متشابهة.',
      recommendation: 'نوّع نبرات الأداء الصوتي (تساؤل، تصميم، همس، غضب) لإبراز التوتر الدرامي.',
    });
  }

  if (continuityIssues.length === 0) {
    strengths.push('خلو الحلقة من أخطاء التسرب المعرفي أو التناقض الزمني.');
  }

  const pacingRatio = totalShotSec > 0 ? Number((totalDialogueSec / totalShotSec).toFixed(2)) : 0;
  const pacingSummary = `إجمالي مدة اللقطات ${totalShotSec.toFixed(1)}ث مقابل ${totalDialogueSec.toFixed(1)}ث حوار (${totalLines} سطور — نسبة الكثافة الحوارية ${pacingRatio}).`;

  for (const issue of issues) {
    if (!recommendations.includes(issue.recommendation)) {
      recommendations.push(issue.recommendation);
    }
  }
  if (recommendations.length === 0) {
    recommendations.push('السيناريو متماسك وجاهز للانتقال إلى التحريك والتسجيل الصوتي.');
  }

  const penalty = issues.reduce(
    (acc, item) => acc + (item.severity === 'critical' ? 20 : item.severity === 'warning' ? 8 : 3),
    0,
  );
  const scriptScore = Math.max(25, Math.min(100, 100 - penalty));

  let aiCritique: string | undefined;
  let mode: ScriptReviewReport['mode'] = 'local_deterministic';
  let usedProvider: ManagedProviderId | 'local' = 'local';

  if (options?.includeAiCritique) {
    const gemini = vault.getProviderSummary('gemini');
    const openai = vault.getProviderSummary('openai');
    if ((gemini.enabled && gemini.configured) || (openai.enabled && openai.configured) || options.executor) {
      const sampleScript = episode.scenes
        .slice(0, 3)
        .map(
          (sc) =>
            `مشهد ${sc.sceneNumber} (${sc.locationName}): ${sc.summary}\n` +
            sc.dialogues
              .slice(0, 3)
              .map((d) => `- ${d.characterName} [${d.emotion}]: ${d.arabicSubtitle}`)
              .join('\n'),
        )
        .join('\n\n');

      const aiRes = await runMultiProviderWithFailover(
        {
          provider: 'auto',
          task: 'analyze',
          stage: 'Script Reviewer',
          projectId: project.id,
          episodeId: episode.id,
          budgetConfig: project.budgetConfig,
          prompt: `راجع السيناريو التالي للأنمي "${project.title}" (الحلقة ${episode.episodeNumber}: ${episode.title}) بشكل غير تدميري وقدّم ملاحظات تحريرية في الإيقاع والحوار والدراما:\n${sampleScript}`,
          idempotencyKey: `script-review:${project.id}:${episode.id}:${Date.now()}`,
        },
        { vault, executor: options.executor },
      );

      const winner = aiRes.results.find((r) => r.ok && r.text);
      if (winner?.text) {
        aiCritique = winner.text.trim();
        mode = 'hybrid_ai';
        usedProvider = winner.provider;
      }
    }
  }

  return {
    projectId: project.id,
    episodeId: episode.id,
    reviewedAt: new Date().toISOString(),
    scriptScore,
    nonDestructive: true,
    mode,
    usedProvider,
    strengths,
    issues,
    pacingSummary,
    recommendations,
    aiCritique,
  };
}
