import fs from 'node:fs';
import path from 'node:path';
import { classifyGeminiError, getGeminiClient, isGeminiConfigured } from './geminiClient.ts';
import { classifyOpenAIError, getOpenAIClient, isOpenAIConfigured } from './openaiClient.ts';
import { providerVault } from './providerVault.ts';
import type { AnimeProject, ManagedProviderId } from './types.ts';

export const GENERATED_IMAGES_DIR = path.resolve('data/generated/images');

export interface GeneratedImageResult {
  fileName: string;
  imageUrl: string;
  localPath: string;
  providerUsed: ManagedProviderId;
  modelUsed: string;
  failoverUsed: boolean;
}

function buildConsistencyContext(project: AnimeProject, presentCharacterIds: string[]): string {
  const chars = project.characters.filter((c) => presentCharacterIds.includes(c.id));
  if (chars.length === 0) return '';
  return chars
    .map(
      (c) =>
        `Character ${c.name} (${c.japaneseName}): ${c.appearance}, hair: ${c.hair}, eyes: ${c.eyeColor}, outfit: ${c.outfit}, palette hair ${c.referenceSheet.palette.hair} / primary ${c.referenceSheet.palette.primary} / accent ${c.referenceSheet.palette.accent}`,
    )
    .join('; ');
}

function findReferenceImageFile(project: AnimeProject, presentCharacterIds: string[]): string | null {
  for (const cid of presentCharacterIds) {
    const ch = project.characters.find((c) => c.id === cid);
    if (ch?.referenceImageUrl) {
      const base = path.basename(ch.referenceImageUrl);
      const full = path.join(GENERATED_IMAGES_DIR, base);
      if (fs.existsSync(full)) return full;
    }
  }
  return null;
}

async function generateViaGeminiImage(
  prompt: string,
  referenceImagePath: string | null,
): Promise<{ buffer: Buffer; modelUsed: string }> {
  const ai = getGeminiClient();
  const model = 'gemini-3.1-flash-lite-image';
  const parts: Array<Record<string, unknown>> = [];

  if (referenceImagePath && fs.existsSync(referenceImagePath)) {
    parts.push({
      inlineData: {
        data: fs.readFileSync(referenceImagePath).toString('base64'),
        mimeType: 'image/png',
      },
    });
  }
  parts.push({ text: prompt });

  const response = await ai.models.generateContent({
    model,
    contents: { parts: parts as any },
    config: {
      imageConfig: {
        aspectRatio: '16:9',
      },
    },
  });

  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if (part.inlineData?.data) {
      return {
        buffer: Buffer.from(part.inlineData.data, 'base64'),
        modelUsed: model,
      };
    }
  }
  throw new Error('لم يُرجع Gemini Image أي بيانات صورة صالحة.');
}

async function generateViaOpenAIImage(prompt: string): Promise<{ buffer: Buffer; modelUsed: string }> {
  const client = getOpenAIClient();
  const model = 'gpt-image-1';
  const res = await client.images.generate({
    model,
    prompt,
    size: '1536x1024',
  });
  const b64 = res.data?.[0]?.b64_json;
  if (!b64) {
    throw new Error('لم يُرجع OpenAI Image أي بيانات صورة صالحة.');
  }
  return {
    buffer: Buffer.from(b64, 'base64'),
    modelUsed: model,
  };
}

export async function generateStudioImageAsset(options: {
  project: AnimeProject;
  targetType: 'character' | 'location' | 'shot';
  targetId: string;
  prompt: string;
  presentCharacterIds?: string[];
  preferredProvider?: 'auto' | ManagedProviderId;
}): Promise<GeneratedImageResult> {
  fs.mkdirSync(GENERATED_IMAGES_DIR, { recursive: true });
  const consistencyHint = buildConsistencyContext(
    options.project,
    options.presentCharacterIds ?? [],
  );
  const fullPrompt = [
    'High-production Japanese anime frame, crisp cel shading, cinematic lighting, no watermark, no text overlay.',
    `World: ${options.project.world.worldName} (${options.project.world.era}).`,
    consistencyHint ? `Character Consistency Lock: ${consistencyHint}.` : '',
    options.prompt,
  ]
    .filter(Boolean)
    .join('\n');

  const refPath = findReferenceImageFile(options.project, options.presentCharacterIds ?? []);
  const priority = providerVault.getPrioritySettings();
  const primary =
    options.preferredProvider && options.preferredProvider !== 'auto'
      ? options.preferredProvider
      : priority.primaryProvider;
  const fallback: ManagedProviderId = primary === 'gemini' ? 'openai' : 'gemini';
  const order: ManagedProviderId[] = priority.autoFailoverEnabled ? [primary, fallback] : [primary];

  const errors: string[] = [];
  for (let i = 0; i < order.length; i += 1) {
    const pid = order[i];
    const summary = providerVault.getProviderSummary(pid);
    if (!summary.enabled) continue;
    if (pid === 'gemini' && !isGeminiConfigured()) {
      errors.push('Gemini: مفتاح غير مضبوط');
      continue;
    }
    if (pid === 'openai' && !isOpenAIConfigured()) {
      errors.push('OpenAI: مفتاح غير مضبوط');
      continue;
    }

    try {
      const out =
        pid === 'gemini'
          ? await generateViaGeminiImage(fullPrompt, refPath)
          : await generateViaOpenAIImage(fullPrompt);
      const safeTargetId = options.targetId.replace(/[^a-zA-Z0-9_-]/g, '');
      const fileName = `${options.project.id}_${options.targetType}_${safeTargetId}_${Date.now()}.png`;
      const localPath = path.join(GENERATED_IMAGES_DIR, fileName);
      fs.writeFileSync(localPath, out.buffer);

      providerVault.recordAttemptOutcome(pid, { ok: true });
      return {
        fileName,
        imageUrl: `/api/media/images/${fileName}`,
        localPath,
        providerUsed: pid,
        modelUsed: out.modelUsed,
        failoverUsed: i > 0,
      };
    } catch (err) {
      const classified = pid === 'gemini' ? classifyGeminiError(err) : classifyOpenAIError(err);
      providerVault.recordAttemptOutcome(pid, {
        ok: false,
        errorCategory: classified.category,
        errorMessage: classified.message,
      });
      errors.push(`${pid}: ${classified.message}`);
    }
  }

  throw new Error(
    errors.length > 0
      ? `تعذر توليد الصورة عبر المزودات المتاحة: ${errors.join(' | ')}`
      : 'يرجى تفعيل مفتاح Google Gemini أو OpenAI ChatGPT في AI Providers Management لتوليد الصور الحقيقية.',
  );
}
