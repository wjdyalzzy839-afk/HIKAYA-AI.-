import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyGeminiError,
  getGeminiClient,
  isGeminiConfigured,
  withRetry,
} from './geminiClient.ts';
import { classifyOpenAIError, getOpenAIClient, isOpenAIConfigured } from './openaiClient.ts';
import { providerVault } from './providerVault.ts';
import type { AnimeProject, ManagedProviderId, VisualAssetRecord } from './types.ts';

export const GENERATED_IMAGES_DIR = path.resolve('data/generated/images');

export interface GeneratedImageResult {
  assetId: string;
  fileName: string;
  imageUrl: string;
  localPath: string;
  mimeType: string;
  sha256: string;
  fileSizeBytes: number;
  providerUsed: ManagedProviderId;
  modelUsed: string;
  failoverUsed: boolean;
  deduplicated: boolean;
}

export function validateGeneratedImageBuffer(buf: Buffer): {
  valid: boolean;
  mimeType: string | null;
  ext: string | null;
  reason?: string;
} {
  if (!Buffer.isBuffer(buf) || buf.length < 256) {
    return {
      valid: false,
      mimeType: null,
      ext: null,
      reason: 'حجم الصورة المولّدة صغير جداً أو فارغ (أقل من 256 بايت) ولا يمثل صورة حقيقية.',
    };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { valid: true, mimeType: 'image/png', ext: 'png' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { valid: true, mimeType: 'image/jpeg', ext: 'jpg' };
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { valid: true, mimeType: 'image/webp', ext: 'webp' };
  }
  return {
    valid: false,
    mimeType: null,
    ext: null,
    reason: 'صيغة البيانات المرجعة ليست PNG/JPEG/WEBP صالحة (تم رفض ملف وهمي أو نصي).',
  };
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
    const refBuf = fs.readFileSync(referenceImagePath);
    const refCheck = validateGeneratedImageBuffer(refBuf);
    parts.push({
      inlineData: {
        data: refBuf.toString('base64'),
        mimeType: refCheck.mimeType || 'image/png',
      },
    });
  }
  parts.push({ text: prompt });

  const response = await withRetry(
    () =>
      ai.models.generateContent({
        model,
        contents: { parts: parts as any },
        config: {
          imageConfig: {
            aspectRatio: '16:9',
          },
        },
      }),
    2,
  );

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
  const res = await withRetry(
    () =>
      client.images.generate({
        model,
        prompt,
        size: '1536x1024',
      }),
    2,
  );
  const b64 = res.data?.[0]?.b64_json;
  if (!b64) {
    throw new Error('لم يُرجع OpenAI Image أي بيانات صورة صالحة.');
  }
  return {
    buffer: Buffer.from(b64, 'base64'),
    modelUsed: model,
  };
}

export function registerVisualAssetInProject(
  project: AnimeProject,
  record: VisualAssetRecord,
): void {
  if (!Array.isArray(project.visualAssets)) {
    project.visualAssets = [];
  }
  // Mark older versions of the same target as unapproved while keeping history intact
  for (const existing of project.visualAssets) {
    if (existing.targetType === record.targetType && existing.targetId === record.targetId) {
      existing.approved = false;
    }
  }
  project.visualAssets.unshift(record);
}

export function approveVisualAsset(
  project: AnimeProject,
  assetId: string,
): VisualAssetRecord | null {
  const list = project.visualAssets ?? [];
  const chosen = list.find((a) => a.id === assetId);
  if (!chosen) return null;

  for (const item of list) {
    if (item.targetType === chosen.targetType && item.targetId === chosen.targetId) {
      item.approved = item.id === chosen.id;
    }
  }

  if (chosen.targetType === 'character') {
    const ch = project.characters.find((c) => c.id === chosen.targetId);
    if (ch) ch.referenceImageUrl = chosen.imageUrl;
  } else if (chosen.targetType === 'location') {
    const loc = project.world.locations.find((l) => l.id === chosen.targetId);
    if (loc) loc.referenceImageUrl = chosen.imageUrl;
  } else if (chosen.targetType === 'shot') {
    for (const ep of project.episodes) {
      for (const sc of ep.scenes) {
        const shot = sc.shots.find((sh) => sh.id === chosen.targetId);
        if (shot) shot.generatedImageUrl = chosen.imageUrl;
      }
    }
  }
  return chosen;
}

export async function generateStudioImageAsset(options: {
  project: AnimeProject;
  targetType: 'character' | 'location' | 'shot';
  targetId: string;
  episodeId?: string;
  sceneId?: string;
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
      const magicCheck = validateGeneratedImageBuffer(out.buffer);
      if (!magicCheck.valid || !magicCheck.ext || !magicCheck.mimeType) {
        throw new Error(magicCheck.reason || 'الصورة المولدة غير صالحة.');
      }

      const sha256 = crypto.createHash('sha256').update(out.buffer).digest('hex');
      const existingDup = (options.project.visualAssets ?? []).find((a) => a.sha256 === sha256);
      const safeTargetId = options.targetId.replace(/[^a-zA-Z0-9_-]/g, '');
      const fileName = existingDup
        ? existingDup.fileName
        : `${options.project.id}_${options.targetType}_${safeTargetId}_${Date.now()}.${magicCheck.ext}`;
      const localPath = path.join(GENERATED_IMAGES_DIR, fileName);

      if (!fs.existsSync(localPath)) {
        const tmpPath = `${localPath}.${process.pid}.tmp`;
        fs.writeFileSync(tmpPath, out.buffer);
        fs.renameSync(tmpPath, localPath);
      }

      const assetId = `img-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const imageUrl = `/api/media/images/${fileName}`;
      registerVisualAssetInProject(options.project, {
        id: assetId,
        targetType: options.targetType,
        targetId: options.targetId,
        episodeId: options.episodeId,
        sceneId: options.sceneId,
        fileName,
        imageUrl,
        mimeType: magicCheck.mimeType,
        sha256,
        fileSizeBytes: out.buffer.length,
        providerUsed: pid,
        modelUsed: out.modelUsed,
        prompt: options.prompt,
        approved: true,
        createdAt: new Date().toISOString(),
      });

      providerVault.recordAttemptOutcome(pid, { ok: true });
      providerVault.recordUsageEvent({
        provider: pid,
        operation: 'image',
        model: out.modelUsed,
        projectId: options.project.id,
        episodeId: options.episodeId,
        success: true,
      });

      return {
        assetId,
        fileName,
        imageUrl,
        localPath,
        mimeType: magicCheck.mimeType,
        sha256,
        fileSizeBytes: out.buffer.length,
        providerUsed: pid,
        modelUsed: out.modelUsed,
        failoverUsed: i > 0,
        deduplicated: Boolean(existingDup),
      };
    } catch (err) {
      const classified = pid === 'gemini' ? classifyGeminiError(err) : classifyOpenAIError(err);
      providerVault.recordAttemptOutcome(pid, {
        ok: false,
        errorCategory: classified.category,
        errorMessage: classified.message,
      });
      providerVault.recordUsageEvent({
        provider: pid,
        operation: 'image',
        model: pid === 'gemini' ? 'gemini-3.1-flash-lite-image' : 'gpt-image-1',
        projectId: options.project.id,
        episodeId: options.episodeId,
        success: false,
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
