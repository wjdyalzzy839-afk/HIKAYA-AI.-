import { KnowledgeSearch } from '../hikaya/knowledgeSearch.ts';
import type { AnimeProject, ContinuityIssue, Episode } from './types.ts';

export class ContinuityEngine {
  private readonly knowledgeSearch: KnowledgeSearch;

  constructor(knowledgeSearch: KnowledgeSearch) {
    this.knowledgeSearch = knowledgeSearch;
  }

  auditEpisode(project: AnimeProject, episode: Episode): ContinuityIssue[] {
    const issues: ContinuityIssue[] = [];
    const charMap = new Map(project.characters.map((c) => [c.id, c]));
    const locationMap = new Map(project.world.locations.map((l) => [l.id, l]));

    const knownSoFar = new Map<string, Set<string>>();
    for (const char of project.characters) {
      knownSoFar.set(
        char.id,
        new Set([
          ...char.knownFacts,
          ...(project.continuity.characterKnowledge[char.id] ?? []),
        ]),
      );
    }

    const seenSceneNumbers = new Set<number>();
    const seenSceneTitles = new Set<string>();

    for (const scene of episode.scenes) {
      if (seenSceneNumbers.has(scene.sceneNumber)) {
        issues.push({
          id: `tl-dup-${scene.id}`,
          severity: 'error',
          category: 'timeline_conflict',
          sceneId: scene.id,
          message: `تعارض في الترتيب الزمني: رقم المشهد ${scene.sceneNumber} مكرر في الحلقة ${episode.episodeNumber}.`,
        });
      }
      seenSceneNumbers.add(scene.sceneNumber);

      const normalizedTitle = scene.title.trim().toLowerCase();
      if (normalizedTitle && seenSceneTitles.has(normalizedTitle)) {
        issues.push({
          id: `dup-scene-${scene.id}`,
          severity: 'warning',
          category: 'duplicate_scene',
          sceneId: scene.id,
          message: `تشابه أو تكرار عنوان المشهد "${scene.title}" داخل الحلقة ${episode.episodeNumber}.`,
        });
      }
      if (normalizedTitle) seenSceneTitles.add(normalizedTitle);

      if (scene.locationId && !locationMap.has(scene.locationId)) {
        issues.push({
          id: `loc-${scene.id}`,
          severity: 'warning',
          category: 'location_mismatch',
          sceneId: scene.id,
          message: `الموقع "${scene.locationName}" غير مسجل في قاعدة العالم القصصي (World Bible).`,
        });
      }

      const authorizedChanges = new Set(scene.authorizedOutfitChanges ?? []);

      for (const charId of scene.presentCharacterIds) {
        const profile = charMap.get(charId);
        if (!profile) {
          issues.push({
            id: `char-missing-${scene.id}-${charId}`,
            severity: 'error',
            category: 'character_identity',
            sceneId: scene.id,
            characterId: charId,
            message: `الشخصية (${charId}) ظهرت في المشهد ${scene.sceneNumber} دون ملف هوية (Character Identity Profile).`,
          });
          continue;
        }

        // Premature appearance before planned narrative introduction
        const introEp = profile.introducedInEpisode ?? 1;
        const introSc = profile.introducedInScene ?? 1;
        if (
          episode.episodeNumber < introEp ||
          (episode.episodeNumber === introEp && scene.sceneNumber < introSc)
        ) {
          issues.push({
            id: `premature-${scene.id}-${charId}`,
            severity: 'error',
            category: 'premature_appearance',
            sceneId: scene.id,
            characterId: charId,
            message: `ظهور مبكر للشخصية "${profile.name}" في الحلقة ${episode.episodeNumber} المشهد ${scene.sceneNumber} قبل موعد ظهورها المحدد (ح${introEp}/م${introSc}).`,
          });
        }

        if (!profile.outfit?.trim() || !profile.eyeColor?.trim() || !profile.hair?.trim()) {
          issues.push({
            id: `char-incomplete-${scene.id}-${charId}`,
            severity: 'warning',
            category: 'character_identity',
            sceneId: scene.id,
            characterId: charId,
            message: `ملف الهوية البصرية للشخصية "${profile.name}" يفتقد تفاصيل المظهر/الملابس/العيون.`,
          });
        }

        // Outfit drift detection unless authorized explicitly in scene.authorizedOutfitChanges
        if (!authorizedChanges.has(charId)) {
          const sceneCorpus = [
            scene.summary,
            ...scene.shots.map((sh) => `${sh.characterActions} ${sh.imagePrompt}`),
          ]
            .join(' ')
            .toLowerCase();
          const driftSignals = ['ملابس مختلفة', 'زي مختلف', 'غيرت ملابس', 'بدلت ملابس', 'different outfit', 'outfit change'];
          const mentionsChar =
            sceneCorpus.includes(profile.name.toLowerCase()) ||
            sceneCorpus.includes(profile.japaneseName.toLowerCase()) ||
            scene.presentCharacterIds.length === 1;
          if (mentionsChar && driftSignals.some((sig) => sceneCorpus.includes(sig))) {
            issues.push({
              id: `outfit-drift-${scene.id}-${charId}`,
              severity: 'warning',
              category: 'outfit_drift',
              sceneId: scene.id,
              characterId: charId,
              message: `انحراف محتمل في ملابس الشخصية "${profile.name}" بالمشهد ${scene.sceneNumber} دون تسجيل إذن تغيير ملابس في المشهد.`,
            });
          }
        }
      }

      const presentSet = new Set(scene.presentCharacterIds);
      for (const line of scene.dialogues) {
        if (!presentSet.has(line.characterId)) {
          issues.push({
            id: `speaker-absent-${scene.id}-${line.id}`,
            severity: 'error',
            category: 'character_identity',
            sceneId: scene.id,
            characterId: line.characterId,
            message: `الشخصية "${line.characterName}" تتحدث في المشهد ${scene.sceneNumber} رغم عدم وجودها في قائمة حضور المشهد.`,
          });
        }
      }

      for (const reqFact of scene.requiredKnowledgeFacts) {
        const anyPresentKnows = scene.presentCharacterIds.some((cid) =>
          knownSoFar.get(cid)?.has(reqFact),
        );
        if (!anyPresentKnows) {
          issues.push({
            id: `leak-${scene.id}-${reqFact.slice(0, 12)}`,
            severity: 'error',
            category: 'knowledge_leak',
            sceneId: scene.id,
            message: `تسرب معرفي في المشهد ${scene.sceneNumber}: تتطلب الأحداث معرفة "${reqFact}" قبل أن تكتسبها أي شخصية حاضرة.`,
          });
        }
      }

      for (const fact of scene.revealedFacts) {
        for (const cid of scene.presentCharacterIds) {
          knownSoFar.get(cid)?.add(fact);
        }
      }

      const hits = this.knowledgeSearch.search(scene.summary, 2);
      for (const hit of hits) {
        if (!hit.verified) {
          issues.push({
            id: `hikaya-fact-${scene.id}-${hit.id}`,
            severity: 'warning',
            category: 'historical_fact',
            sceneId: scene.id,
            message: `المشهد ${scene.sceneNumber} يلامس معلومة في قاعدة حكاية (${hit.id}: "${hit.fact}") وحالتها الحالية "${hit.status}" (غير معتمدة نهائياً بعد).`,
          });
        }
      }
    }

    return issues;
  }

  syncContinuityFromEpisode(project: AnimeProject, episode: Episode): void {
    const existingSceneIds = new Set(project.continuity.sceneHistory.map((s) => s.sceneId));
    for (const scene of episode.scenes) {
      if (!existingSceneIds.has(scene.id)) {
        project.continuity.sceneHistory.push({
          sceneId: scene.id,
          episodeNumber: episode.episodeNumber,
          summary: scene.summary,
        });
        project.continuity.locationHistory.push({
          locationName: scene.locationName,
          episodeNumber: episode.episodeNumber,
          sceneNumber: scene.sceneNumber,
        });
      }

      for (const fact of scene.revealedFacts) {
        for (const charId of scene.presentCharacterIds) {
          if (!project.continuity.characterKnowledge[charId]) {
            project.continuity.characterKnowledge[charId] = [];
          }
          if (!project.continuity.characterKnowledge[charId].includes(fact)) {
            project.continuity.characterKnowledge[charId].push(fact);
          }
          const char = project.characters.find((c) => c.id === charId);
          if (char && !char.knownFacts.includes(fact)) {
            char.knownFacts.push(fact);
          }
        }
      }
    }
  }
}
