import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { GENERATED_IMAGES_DIR } from './imageEngine.ts';
import type { AnimeProject, ProjectBackupEnvelope } from './types.ts';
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

export async function createProjectBundleZip(project: AnimeProject): Promise<Buffer> {
  const zip = new JSZip();
  const backupEnvelope = buildVerifiedBackupEnvelope(project);

  zip.file('project.json', JSON.stringify(backupEnvelope.project, null, 2));
  zip.file('project_backup_verified.json', JSON.stringify(backupEnvelope, null, 2));
  zip.file('world_bible.json', JSON.stringify(project.world, null, 2));
  zip.file('characters.json', JSON.stringify(project.characters, null, 2));
  zip.file('continuity.json', JSON.stringify(project.continuity, null, 2));

  const imagesFolder = zip.folder('images');
  if (imagesFolder) {
    for (const ch of project.characters) {
      if (ch.referenceImageUrl) {
        const file = path.join(GENERATED_IMAGES_DIR, path.basename(ch.referenceImageUrl));
        if (fs.existsSync(file)) {
          imagesFolder.file(`char_${ch.id}.png`, fs.readFileSync(file));
        }
      }
    }
    for (const loc of project.world.locations) {
      if (loc.referenceImageUrl) {
        const file = path.join(GENERATED_IMAGES_DIR, path.basename(loc.referenceImageUrl));
        if (fs.existsSync(file)) {
          imagesFolder.file(`loc_${loc.id}.png`, fs.readFileSync(file));
        }
      }
    }
  }

  const episodesFolder = zip.folder('episodes');
  if (episodesFolder) {
    for (const ep of project.episodes) {
      const epFolder = episodesFolder.folder(`S${ep.seasonNumber}E${ep.episodeNumber}`);
      if (!epFolder) continue;

      epFolder.file('episode_screenplay.json', JSON.stringify(ep, null, 2));
      epFolder.file('subtitles_ar.srt', buildEpisodeSubtitlesSRT(ep, 'ar', undefined, { rtlArabic: true }));
      epFolder.file('subtitles_en.srt', buildEpisodeSubtitlesSRT(ep, 'en'));
      epFolder.file('subtitles_ja.srt', buildEpisodeSubtitlesSRT(ep, 'ja'));

      if (ep.qcReport) {
        epFolder.file('qc_report.json', JSON.stringify(ep.qcReport, null, 2));
      }

      const audioFolder = epFolder.folder('audio');
      const dubbedFolder = epFolder.folder('audio_dubbed');
      if (audioFolder) {
        for (const scene of ep.scenes) {
          for (const d of scene.dialogues) {
            if (d.audioBase64) {
              const ext =
                d.audioMimeType?.includes('mp3') || d.audioMimeType?.includes('mpeg')
                  ? 'mp3'
                  : 'wav';
              audioFolder.file(
                `scene_${scene.sceneNumber}_${d.id}.${ext}`,
                Buffer.from(d.audioBase64, 'base64'),
              );
            }
            if (dubbedFolder && d.dubbedTracks) {
              for (const dub of d.dubbedTracks) {
                const ext =
                  dub.mimeType?.includes('mp3') || dub.mimeType?.includes('mpeg') ? 'mp3' : 'wav';
                dubbedFolder.file(
                  `scene_${scene.sceneNumber}_${d.id}_${dub.language}.${ext}`,
                  Buffer.from(dub.audioBase64, 'base64'),
                );
              }
            }
          }
        }
      }

      if (imagesFolder) {
        for (const scene of ep.scenes) {
          for (const shot of scene.shots) {
            if (shot.generatedImageUrl) {
              const file = path.join(GENERATED_IMAGES_DIR, path.basename(shot.generatedImageUrl));
              if (fs.existsSync(file)) {
                imagesFolder.file(
                  `S${ep.episodeNumber}_scene${scene.sceneNumber}_shot${shot.shotNumber}.png`,
                  fs.readFileSync(file),
                );
              }
            }
          }
        }
      }

      const videosFolder = epFolder.folder('videos');
      if (videosFolder && ep.renderedVideos) {
        for (const vid of ep.renderedVideos) {
          const full = path.join(GENERATED_VIDEOS_DIR, path.basename(vid.videoUrl));
          if (fs.existsSync(full)) {
            videosFolder.file(path.basename(full), fs.readFileSync(full));
          }
        }
      }
    }
  }

  zip.file(
    'README_EXPORT.md',
    `# ${project.title} (${project.japaneseTitle})\n\n` +
      `Exported by HIKAYA AI STUDIO (${project.version})\n` +
      `Episodes: ${project.episodes.length}\n` +
      `Characters: ${project.characters.length}\n` +
      `Backup SHA-256: ${backupEnvelope.sha256}\n` +
      `Export Timestamp: ${new Date().toISOString()}\n`,
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
