import { runMultiProviderWithFailover, type ProviderExecutorFn } from './aiRouter.ts';
import { providerVault, ProviderVaultManager } from './providerVault.ts';
import type {
  AnimeProject,
  ArtDirectorFinding,
  ArtDirectorReview,
  Episode,
  ManagedProviderId,
} from './types.ts';

function isHexColor(value: string): boolean {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test((value || '').trim());
}

export async function reviewProjectArtDirection(
  project: AnimeProject,
  options?: {
    episodeId?: string;
    includeAiCritique?: boolean;
    vault?: ProviderVaultManager;
    executor?: ProviderExecutorFn;
  },
): Promise<ArtDirectorReview> {
  const vault = options?.vault ?? providerVault;
  const episode: Episode | undefined = options?.episodeId
    ? project.episodes.find((ep) => ep.id === options.episodeId)
    : project.episodes[0];

  const findings: ArtDirectorFinding[] = [];
  const colorHarmonyNotes: string[] = [];
  const recommendations: string[] = [];

  if (project.characters.length === 0) {
    findings.push({
      severity: 'critical',
      targetType: 'character',
      targetId: project.id,
      message: 'لا توجد شخصيات معرّفة داخل المشروع لمراجعة التناسق البصري.',
      recommendation: 'أضف الشخصيات الرئيسية وحدد أزياءها ولوحة ألوانها من استوديو الشخصيات.',
    });
  }

  for (const ch of project.characters) {
    const palette = ch.referenceSheet?.palette;
    const validColors = palette
      ? [palette.primary, palette.secondary, palette.hair, palette.eyes, palette.skin].filter(
          isHexColor,
        ).length
      : 0;

    if (validColors < 4) {
      findings.push({
        severity: 'warning',
        targetType: 'palette',
        targetId: ch.id,
        message: `لوحة ألوان الشخصية "${ch.name}" غير مكتملة بقيم HEX قياسية.`,
        recommendation: 'حدّث ألوان الملابس والشعر والعينين والبشرة بصيغة HEX لتوحيد الإخراج البصري.',
      });
    } else if (palette) {
      colorHarmonyNotes.push(
        `${ch.name}: أساسي ${palette.primary} / ثانوي ${palette.secondary} / شعر ${palette.hair} / عيون ${palette.eyes}.`,
      );
    }

    if (!ch.referenceImageUrl && !(project.visualAssets ?? []).some((a) => a.targetId === ch.id)) {
      findings.push({
        severity: 'info',
        targetType: 'character',
        targetId: ch.id,
        message: `الشخصية "${ch.name}" لا تملك صورة مرجعية مولدة أو معتمدة بعد.`,
        recommendation: 'ولّد صورة مرجعية من استوديو الصور ثم اعتمدها كمرجع ثابت للقطات.',
      });
    }
  }

  for (const loc of project.world.locations) {
    if (!loc.lightingMood?.trim() || !loc.atmosphereColor?.trim()) {
      findings.push({
        severity: 'warning',
        targetType: 'location',
        targetId: loc.id,
        message: `الموقع "${loc.name}" يفتقر إلى ملاحظات الإضاءة أو اللون الجوي.`,
        recommendation: 'أضف إضاءة ومزاجاً بصرياً واضحاً للموقع لضبط تماسك الخلفيات.',
      });
    }
  }

  if (episode) {
    const allShots = episode.scenes.flatMap((s) =>
      s.shots.map((sh) => ({ sceneNumber: s.sceneNumber, shot: sh })),
    );
    const shotTypes = new Set(allShots.map((item) => item.shot.shotType));
    if (allShots.length >= 4 && shotTypes.size < 2) {
      findings.push({
        severity: 'warning',
        targetType: 'shot',
        targetId: episode.id,
        message: 'تنوّع اللقطات محدود جداً (نوع لقطة واحد فقط عبر عدة مشاهد).',
        recommendation: 'نوّع بين اللقطات الواسعة واللقطات المقربة واللقطات فوق الكتف لرفع الإيقاع البصري.',
      });
    }

    for (const { sceneNumber, shot } of allShots) {
      if ((shot.imagePrompt || '').trim().length < 25) {
        findings.push({
          severity: 'warning',
          targetType: 'shot',
          targetId: shot.id,
          message: `موجّه الصورة في المشهد ${sceneNumber} لقطة ${shot.shotNumber} قصير وقد يفقد التفاصيل البصرية.`,
          recommendation: 'وسّع imagePrompt بذكر زاوية الكاميرا والإضاءة وتفاصيل الخلفية والزي.',
        });
      }
    }
  }

  const assets = project.visualAssets ?? [];
  const unapprovedAssets = assets.filter((a) => !a.approved);
  if (unapprovedAssets.length > 0) {
    findings.push({
      severity: 'info',
      targetType: 'shot',
      targetId: unapprovedAssets[0].id,
      message: `توجد ${unapprovedAssets.length} صورة مولدة بانتظار اعتماد المخرج الفني في مكتبة الأصول.`,
      recommendation: 'راجع الأصول البصرية واعتمد النسخ المطابقة لهوية الأنمي.',
    });
  }

  if (findings.length === 0) {
    recommendations.push('الهوية البصرية للشخصيات والمواقع ولوحة الألوان متماسكة وجاهزة للتوليد.');
  } else {
    for (const f of findings) {
      if (!recommendations.includes(f.recommendation)) {
        recommendations.push(f.recommendation);
      }
    }
  }

  const penalty = findings.reduce(
    (acc, f) => acc + (f.severity === 'critical' ? 22 : f.severity === 'warning' ? 9 : 3),
    0,
  );
  const visualScore = Math.max(20, Math.min(100, 100 - penalty));

  let aiCritique: string | undefined;
  let mode: ArtDirectorReview['mode'] = 'local_deterministic';
  let usedProvider: ManagedProviderId | 'local' = 'local';

  if (options?.includeAiCritique) {
    const gemini = vault.getProviderSummary('gemini');
    const openai = vault.getProviderSummary('openai');
    if ((gemini.enabled && gemini.configured) || (openai.enabled && openai.configured) || options.executor) {
      const prompt = [
        `أنت المخرج الفني للأنمي "${project.title}" (${project.genre}).`,
        `عالم المشروع: ${project.world.worldName} | الحقبة: ${project.world.era}.`,
        `لوحات الألوان المسجلة:\n${colorHarmonyNotes.join('\n') || 'غير مكتملة'}`,
        `أبرز الملاحظات المحلية: ${findings.slice(0, 6).map((f) => f.message).join('؛ ') || 'لا توجد ملاحظات حرجة'}`,
        'قدّم نقداً بصرياً مهنياً غير تدميري من 4 نقاط عملية لتعزيز الإضاءة وتماسك الألوان وتكوين الكادر بالعربية.',
      ].join('\n');

      const aiRes = await runMultiProviderWithFailover(
        {
          provider: 'auto',
          task: 'analyze',
          stage: 'Art Director Review',
          projectId: project.id,
          episodeId: episode?.id,
          budgetConfig: project.budgetConfig,
          prompt,
          idempotencyKey: `art-director:${project.id}:${episode?.id ?? 'all'}:${Date.now()}`,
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
    episodeId: episode?.id,
    reviewedAt: new Date().toISOString(),
    visualScore,
    nonDestructive: true,
    mode,
    usedProvider,
    findings,
    colorHarmonyNotes,
    recommendations,
    aiCritique,
  };
}
