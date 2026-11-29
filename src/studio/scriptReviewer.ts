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

function jaccardSimilarity(a: string, b: string): number {
  const wordsA = new Set(a.toLowerCase().split(/\s+/).filter((w) => w.length > 2));
  const wordsB = new Set(b.toLowerCase().split(/\s+/).filter((w) => w.length > 2));
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  let intersection = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) intersection += 1;
  }
  return intersection / (wordsA.size + wordsB.size - intersection);
}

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

  // Dramatic plot holes & event dependencies check
  const timelineIds = new Set(project.continuity.timeline.map((t) => t.id));
  for (const dep of project.continuity.eventDependencies) {
    if (!timelineIds.has(dep.eventId) || !timelineIds.has(dep.dependsOnEventId)) {
      issues.push({
        severity: 'warning',
        category: 'plot_hole',
        message: `رابط سببي في التسلسل (${dep.eventId} -> ${dep.dependsOnEventId}) يشير إلى حدث غير موجود (ثغرة درامية محتملة).`,
        recommendation: 'حدّث جدول الأحداث في Continuity لربط الأسباب بالنتائج بشكل مكتمل.',
      });
    }
  }

  // Weak or repetitive scenes detection + dialogue deduplication
  const seenArabicLines = new Set<string>();
  for (let sIdx = 0; sIdx < episode.scenes.length; sIdx += 1) {
    const sc = episode.scenes[sIdx];
    if (sc.dialogues.length === 0 || sc.shots.length < 1 || sc.summary.trim().length < 15) {
      issues.push({
        severity: 'warning',
        category: 'weak_scene',
        sceneId: sc.id,
        message: `المشهد ${sc.sceneNumber} (${sc.title}) ضعيف البناء درامياً (نقص في الحوارات أو اللقطات أو الوصف).`,
        recommendation: 'أضف صراعاً واضحاً ولقطتين على الأقل وحواراً يعكس هدف الشخصية.',
      });
    }
    if (sIdx > 0) {
      const prev = episode.scenes[sIdx - 1];
      const sim = jaccardSimilarity(prev.summary, sc.summary);
      if (sim >= 0.45 && prev.locationId === sc.locationId) {
        issues.push({
          severity: 'warning',
          category: 'weak_scene',
          sceneId: sc.id,
          message: `المشهد ${sc.sceneNumber} يبدو متكرراً مع المشهد ${prev.sceneNumber} في نفس الموقع (${sc.locationName}) وبمضمون متشابه (${Math.round(sim * 100)}%).`,
          recommendation: 'ادمجهما أو غيّر الموقع أو أضف تحولاً درامياً واضحاً بينهما.',
        });
      }
    }
    for (const d of sc.dialogues) {
      const norm = d.arabicSubtitle.trim();
      if (norm.length > 8 && seenArabicLines.has(norm)) {
        issues.push({
          severity: 'info',
          category: 'dialogue',
          sceneId: sc.id,
          message: `المشهد ${sc.sceneNumber}: تكرار حرفي لسطر حوار ("${norm.slice(0, 40)}...").`,
          recommendation: 'نوّع الصياغة الحوارية بما يتناسب مع أسلوب كل شخصية.',
        });
      } else if (norm) {
        seenArabicLines.add(norm);
      }
    }
  }

  // Character arc & relationship progression check
  const hasProtagonistEvolution = project.characters.some(
    (c) =>
      c.role === 'protagonist' &&
      ((c.evolutionNotes?.length ?? 0) > 0 || (c.relationships?.length ?? 0) > 0),
  );
  if (hasProtagonistEvolution) {
    strengths.push('توفر ملاحظات تطور نفسي وعلاقات درامية موثقة للشخصية الرئيسية.');
  } else if (project.characters.length > 0) {
    issues.push({
      severity: 'info',
      category: 'character_arc',
      message: 'تفتقر الشخصيات الرئيسية إلى ملاحظات تطور نفسي (evolutionNotes) أو شبكة علاقات واضحة.',
      recommendation: 'أضف علاقات الشخصيات وملاحظات تحولها الدرامي في استوديو الشخصيات.',
    });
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
