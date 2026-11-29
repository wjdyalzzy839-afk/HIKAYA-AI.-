import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { getEnvConfig } from './envConfig.ts';
import { GENERATED_IMAGES_DIR } from './imageEngine.ts';
import type {
  AnimeProject,
  EncryptedProjectBackupEnvelope,
  ExportManifestEntry,
  ExportManifestReport,
  ProjectBackupEnvelope,
} from './types.ts';
import { GENERATED_VIDEOS_DIR } from './videoEngine.ts';
import { buildEpisodeSubtitlesSRT } from './voiceEngine.ts';

function stripSecretsDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSecretsDeep);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/api[_-]?key|vault|passcode|bearer|secret|password|auth[_-]?token/i.test(k)) {
        continue;
      }
      out[k] = stripSecretsDeep(v);
    }
    return out;
  }
  return value;
}

export function buildVerifiedBackupEnvelope(project: AnimeProject): ProjectBackupEnvelope {
  const sanitized = stripSecretsDeep(project) as AnimeProject;
  const sha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify(sanitized))
    .digest('hex');
  return {
    format: 'HIKAYA-PROJECT-BACKUP-V1',
    exportedAt: new Date().toISOString(),
    secretsExcluded: true,
    sha256,
    project: sanitized,
  };
}

function resolveBackupCipherSecret(passphrase?: string): string {
  const cleanPass = passphrase?.trim();
  if (cleanPass && cleanPass.length >= 8) {
    return cleanPass;
  }
  if (cleanPass && cleanPass.length < 8) {
    throw new Error('يجب أن تتكون كلمة مرور تشفير النسخة الاحتياطية من 8 أحرف على الأقل.');
  }
  const { appSessionSecret } = getEnvConfig();
  return appSessionSecret;
}

export function buildEncryptedBackupEnvelope(
  project: AnimeProject,
  passphrase?: string,
): EncryptedProjectBackupEnvelope {
  const sanitized = stripSecretsDeep(project) as AnimeProject;
  const plaintext = JSON.stringify(sanitized);
  const sha256 = crypto.createHash('sha256').update(plaintext).digest('hex');

  const secretMaterial = resolveBackupCipherSecret(passphrase);
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(secretMaterial, salt, 32);
  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`HIKAYA-V2:${sanitized.id}:${sha256}`, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    format: 'HIKAYA-ENCRYPTED-BACKUP-V2',
    cipher: 'aes-256-gcm',
    kdf: 'scrypt',
    exportedAt: new Date().toISOString(),
    secretsExcluded: true,
    projectId: sanitized.id,
    sha256,
    salt: salt.toString('hex'),
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext: encrypted.toString('base64'),
  };
}

export function decryptAndVerifyBackupEnvelope(
  rawEnvelope: ProjectBackupEnvelope | EncryptedProjectBackupEnvelope,
  passphrase?: string,
): { project: AnimeProject; sha256: string; encrypted: boolean } {
  if (!rawEnvelope || typeof rawEnvelope !== 'object') {
    throw new Error('محتوى النسخة الاحتياطية غير صالح.');
  }

  if (rawEnvelope.format === 'HIKAYA-ENCRYPTED-BACKUP-V2') {
    if (
      rawEnvelope.cipher !== 'aes-256-gcm' ||
      !rawEnvelope.salt ||
      !rawEnvelope.iv ||
      !rawEnvelope.tag ||
      !rawEnvelope.ciphertext ||
      !rawEnvelope.sha256
    ) {
      throw new Error('بيانات النسخة الاحتياطية المشفرة ناقصة أو تالفة.');
    }
    const secretMaterial = resolveBackupCipherSecret(passphrase);
    try {
      const salt = Buffer.from(rawEnvelope.salt, 'hex');
      const iv = Buffer.from(rawEnvelope.iv, 'hex');
      const tag = Buffer.from(rawEnvelope.tag, 'hex');
      const key = crypto.scryptSync(secretMaterial, salt, 32);

      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(
        Buffer.from(`HIKAYA-V2:${rawEnvelope.projectId}:${rawEnvelope.sha256}`, 'utf8'),
      );
      decipher.setAuthTag(tag);
      const plaintextBuf = Buffer.concat([
        decipher.update(Buffer.from(rawEnvelope.ciphertext, 'base64')),
        decipher.final(),
      ]);
      const plaintext = plaintextBuf.toString('utf8');
      const recomputed = crypto.createHash('sha256').update(plaintext).digest('hex');
      if (recomputed !== rawEnvelope.sha256) {
        throw new Error('فشل التحقق من بصمة التكامل SHA-256 للبيانات المفكوكة.');
      }
      const parsed = JSON.parse(plaintext) as AnimeProject;
      const sanitized = stripSecretsDeep(parsed) as AnimeProject;
      return { project: sanitized, sha256: recomputed, encrypted: true };
    } catch (err: any) {
      throw new Error(
        err?.message?.includes('SHA-256')
          ? err.message
          : 'تعذر فك تشفير النسخة الاحتياطية AES-256-GCM: كلمة المرور غير صحيحة أو الملف معدّل.',
      );
    }
  }

  if (rawEnvelope.format === 'HIKAYA-PROJECT-BACKUP-V1' && rawEnvelope.project) {
    const recomputed = crypto
      .createHash('sha256')
      .update(JSON.stringify(rawEnvelope.project))
      .digest('hex');
    if (recomputed !== rawEnvelope.sha256) {
      throw new Error(
        'تعذر استعادة النسخة الاحتياطية: فشل التحقق من بصمة التكامل SHA-256 (الملف معدّل أو تالف).',
      );
    }
    const sanitized = stripSecretsDeep(rawEnvelope.project) as AnimeProject;
    return { project: sanitized, sha256: recomputed, encrypted: false };
  }

  throw new Error(
    'صيغة النسخة الاحتياطية غير صالحة (يجب أن تطابق HIKAYA-PROJECT-BACKUP-V1 أو HIKAYA-ENCRYPTED-BACKUP-V2).',
  );
}

function collectBundleFiles(
  project: AnimeProject,
  options?: { encryptPassphrase?: string },
): {
  path: string;
  kind: ExportManifestEntry['kind'];
  data: Buffer;
}[] {
  const backupEnvelope = buildVerifiedBackupEnvelope(project);
  const encryptProjectFiles = Boolean(options?.encryptPassphrase?.trim());
  const files: { path: string; kind: ExportManifestEntry['kind']; data: Buffer }[] = encryptProjectFiles
    ? [
        {
          path: 'encrypted_project_bundle_v2.enc.json',
          kind: 'json',
          data: Buffer.from(
            JSON.stringify(buildEncryptedBackupEnvelope(project, options?.encryptPassphrase), null, 2),
            'utf-8',
          ),
        },
      ]
    : [
        { path: 'project.json', kind: 'json', data: Buffer.from(JSON.stringify(backupEnvelope.project, null, 2), 'utf-8') },
        { path: 'project_backup_verified.json', kind: 'json', data: Buffer.from(JSON.stringify(backupEnvelope, null, 2), 'utf-8') },
        { path: 'world_bible.json', kind: 'json', data: Buffer.from(JSON.stringify(project.world, null, 2), 'utf-8') },
        { path: 'characters.json', kind: 'json', data: Buffer.from(JSON.stringify(project.characters, null, 2), 'utf-8') },
        { path: 'continuity.json', kind: 'json', data: Buffer.from(JSON.stringify(project.continuity, null, 2), 'utf-8') },
      ];

  for (const ch of project.characters) {
    if (ch.referenceImageUrl) {
      const file = path.join(GENERATED_IMAGES_DIR, path.basename(ch.referenceImageUrl));
      if (fs.existsSync(file)) {
        files.push({ path: `images/char_${ch.id}.png`, kind: 'image', data: fs.readFileSync(file) });
      }
    }
  }
  for (const loc of project.world.locations) {
    if (loc.referenceImageUrl) {
      const file = path.join(GENERATED_IMAGES_DIR, path.basename(loc.referenceImageUrl));
      if (fs.existsSync(file)) {
        files.push({ path: `images/loc_${loc.id}.png`, kind: 'image', data: fs.readFileSync(file) });
      }
    }
  }

  for (const ep of project.episodes) {
    const epDir = `episodes/S${ep.seasonNumber}E${ep.episodeNumber}`;
    if (!encryptProjectFiles) {
      files.push({
        path: `${epDir}/episode_screenplay.json`,
        kind: 'json',
        data: Buffer.from(JSON.stringify(ep, null, 2), 'utf-8'),
      });
    }
    files.push({
      path: `${epDir}/subtitles_ar.srt`,
      kind: 'subtitle',
      data: Buffer.from(buildEpisodeSubtitlesSRT(ep, 'ar', undefined, { rtlArabic: true }), 'utf-8'),
    });
    files.push({
      path: `${epDir}/subtitles_en.srt`,
      kind: 'subtitle',
      data: Buffer.from(buildEpisodeSubtitlesSRT(ep, 'en'), 'utf-8'),
    });
    files.push({
      path: `${epDir}/subtitles_ja.srt`,
      kind: 'subtitle',
      data: Buffer.from(buildEpisodeSubtitlesSRT(ep, 'ja'), 'utf-8'),
    });

    if (ep.qcReport) {
      files.push({
        path: `${epDir}/qc_report.json`,
        kind: 'report',
        data: Buffer.from(JSON.stringify(ep.qcReport, null, 2), 'utf-8'),
      });
    }

    for (const scene of ep.scenes) {
      for (const d of scene.dialogues) {
        if (d.audioBase64) {
          const ext =
            d.audioMimeType?.includes('mp3') || d.audioMimeType?.includes('mpeg') ? 'mp3' : 'wav';
          files.push({
            path: `${epDir}/audio/scene_${scene.sceneNumber}_${d.id}.${ext}`,
            kind: 'audio',
            data: Buffer.from(d.audioBase64, 'base64'),
          });
        }
        if (d.dubbedTracks) {
          for (const dub of d.dubbedTracks) {
            const ext =
              dub.mimeType?.includes('mp3') || dub.mimeType?.includes('mpeg') ? 'mp3' : 'wav';
            files.push({
              path: `${epDir}/audio_dubbed/scene_${scene.sceneNumber}_${d.id}_${dub.language}.${ext}`,
              kind: 'audio',
              data: Buffer.from(dub.audioBase64, 'base64'),
            });
          }
        }
      }
      for (const shot of scene.shots) {
        if (shot.generatedImageUrl) {
          const file = path.join(GENERATED_IMAGES_DIR, path.basename(shot.generatedImageUrl));
          if (fs.existsSync(file)) {
            files.push({
              path: `images/S${ep.episodeNumber}_scene${scene.sceneNumber}_shot${shot.shotNumber}.png`,
              kind: 'image',
              data: fs.readFileSync(file),
            });
          }
        }
      }
    }

    if (ep.renderedVideos) {
      for (const vid of ep.renderedVideos) {
        const full = path.join(GENERATED_VIDEOS_DIR, path.basename(vid.videoUrl));
        if (fs.existsSync(full)) {
          files.push({
            path: `${epDir}/videos/${path.basename(full)}`,
            kind: 'video',
            data: fs.readFileSync(full),
          });
        }
      }
    }
  }

  files.push({
    path: 'README_EXPORT.md',
    kind: 'report',
    data: Buffer.from(
      `# ${project.title} (${project.japaneseTitle})\n\n` +
        `Exported by HIKAYA AI STUDIO (${project.version})\n` +
        `Episodes: ${project.episodes.length}\n` +
        `Characters: ${project.characters.length}\n` +
        `Backup SHA-256: ${backupEnvelope.sha256}\n` +
        `Export Timestamp: ${new Date().toISOString()}\n`,
      'utf-8',
    ),
  });

  return files;
}

export function buildExportManifest(
  project: AnimeProject,
  blockingFailures: string[] = [],
): ExportManifestReport {
  const files = collectBundleFiles(project);
  const entries: ExportManifestEntry[] = files.map((f) => ({
    path: f.path,
    kind: f.kind,
    sizeBytes: f.data.length,
    sha256: crypto.createHash('sha256').update(f.data).digest('hex'),
  }));
  const totalBytes = entries.reduce((acc, e) => acc + e.sizeBytes, 0);
  return {
    projectId: project.id,
    generatedAt: new Date().toISOString(),
    totalFiles: entries.length,
    totalBytes,
    qcBlocked: blockingFailures.length > 0,
    blockingFailures,
    entries,
  };
}

export async function createProjectBundleZip(
  project: AnimeProject,
  options?: { encryptPassphrase?: string },
): Promise<Buffer> {
  const zip = new JSZip();
  const files = collectBundleFiles(project, options);
  for (const f of files) {
    zip.file(f.path, f.data);
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
