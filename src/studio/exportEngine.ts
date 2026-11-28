import JSZip from 'jszip';
import { buildEpisodeSubtitlesSRT } from './voiceEngine.ts';
import type { AnimeProject } from './types.ts';

export async function createProjectBundleZip(project: AnimeProject): Promise<Buffer> {
  const zip = new JSZip();

  zip.file('project.json', JSON.stringify(project, null, 2));
  zip.file('world_bible.json', JSON.stringify(project.world, null, 2));
  zip.file('characters.json', JSON.stringify(project.characters, null, 2));
  zip.file('continuity.json', JSON.stringify(project.continuity, null, 2));

  const episodesFolder = zip.folder('episodes');
  if (episodesFolder) {
    for (const ep of project.episodes) {
      const epFolder = episodesFolder.folder(`S${ep.seasonNumber}E${ep.episodeNumber}`);
      if (!epFolder) continue;

      epFolder.file('episode_screenplay.json', JSON.stringify(ep, null, 2));
      epFolder.file('subtitles_ar.srt', buildEpisodeSubtitlesSRT(ep, 'ar'));
      epFolder.file('subtitles_en.srt', buildEpisodeSubtitlesSRT(ep, 'en'));
      epFolder.file('subtitles_ja.srt', buildEpisodeSubtitlesSRT(ep, 'ja'));

      if (ep.qcReport) {
        epFolder.file('qc_report.json', JSON.stringify(ep.qcReport, null, 2));
      }

      const audioFolder = epFolder.folder('audio_wav');
      if (audioFolder) {
        for (const scene of ep.scenes) {
          for (const d of scene.dialogues) {
            if (d.audioBase64) {
              audioFolder.file(
                `scene_${scene.sceneNumber}_${d.id}.wav`,
                Buffer.from(d.audioBase64, 'base64'),
              );
            }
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
      `Export Timestamp: ${new Date().toISOString()}\n`,
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
