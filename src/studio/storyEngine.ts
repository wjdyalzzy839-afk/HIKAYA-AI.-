import { Type } from '@google/genai';
import { resolveProviderChoice } from './aiRouter.ts';
import { getEnvConfig } from './envConfig.ts';
import { getGeminiClient, withRetry } from './geminiClient.ts';
import { generateVisemeTimeline } from './lipSyncEngine.ts';
import { runOpenAIChat } from './openaiClient.ts';
import type {
  AnimeProject,
  CharacterIdentityProfile,
  Episode,
  Scene,
} from './types.ts';

function normalizeVoiceName(
  gender: string,
  index: number,
): 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr' {
  if (gender === 'female') {
    return index % 2 === 0 ? 'Kore' : 'Zephyr';
  }
  const maleVoices: ('Puck' | 'Charon' | 'Fenrir')[] = ['Charon', 'Fenrir', 'Puck'];
  return maleVoices[index % maleVoices.length];
}

function hydrateScenes(rawScenes: any[], projectCharacters: CharacterIdentityProfile[]): Scene[] {
  const charById = new Map(projectCharacters.map((c) => [c.id, c]));
  const charByName = new Map(projectCharacters.map((c) => [c.name, c]));

  return (rawScenes ?? []).map((rawScene, sIdx) => {
    const sceneNumber = Number(rawScene.sceneNumber ?? sIdx + 1);
    const sceneId = rawScene.id || `scene-${Date.now()}-${sceneNumber}`;

    const dialogues = (rawScene.dialogues ?? []).map((d: any, dIdx: number) => {
      const matchedChar =
        charById.get(d.characterId) ??
        charByName.get(d.characterName) ??
        projectCharacters[0];
      const durationSec = Math.max(1.5, Number(d.durationSec ?? 3));
      const jpText = String(d.japaneseText || '行くぞ。');
      const romaji = String(d.romaji || jpText);

      return {
        id: d.id || `dlg-${sceneNumber}-${dIdx + 1}`,
        characterId: matchedChar ? matchedChar.id : String(d.characterId || 'char-1'),
        characterName: matchedChar ? matchedChar.name : String(d.characterName || 'شخصية'),
        japaneseText: jpText,
        romaji,
        arabicSubtitle: String(d.arabicSubtitle || ''),
        englishSubtitle: String(d.englishSubtitle || ''),
        emotion: d.emotion || 'neutral',
        durationSec,
        visemes: generateVisemeTimeline(romaji || jpText, durationSec, d.emotion || 'neutral'),
      };
    });

    const presentIds: string[] = Array.isArray(rawScene.presentCharacterIds)
      ? rawScene.presentCharacterIds
      : [];
    for (const d of dialogues) {
      if (!presentIds.includes(d.characterId)) {
        presentIds.push(d.characterId);
      }
    }

    const shots = (rawScene.shots ?? []).map((sh: any, shIdx: number) => ({
      id: sh.id || `shot-${sceneNumber}-${shIdx + 1}`,
      shotNumber: Number(sh.shotNumber ?? shIdx + 1),
      shotType: sh.shotType || 'medium',
      cameraMovement: sh.cameraMovement || 'static',
      lighting: String(sh.lighting || 'إضاءة سينمائية دافئة مع تباين ظلال حاد'),
      backgroundDesc: String(sh.backgroundDesc || rawScene.locationName || 'خلفية أنمي تفصيلية'),
      characterActions: String(sh.characterActions || 'وقفة درامية مع حركة ملابس خفيفة'),
      facialExpression: String(sh.facialExpression || 'تركيز حاد'),
      sfx: String(sh.sfx || 'رياح خفيفة'),
      bgmMood: String(sh.bgmMood || 'غموض وتوتر'),
      durationSec: Math.max(2, Number(sh.durationSec ?? 4)),
      transition: sh.transition || 'cut',
      imagePrompt: String(
        sh.imagePrompt ||
          `Anime key frame, ${rawScene.locationName}, ${sh.lighting}, ${sh.characterActions}`,
      ),
    }));

    return {
      id: sceneId,
      sceneNumber,
      title: String(rawScene.title || `المشهد ${sceneNumber}`),
      locationId: String(rawScene.locationId || 'loc-1'),
      locationName: String(rawScene.locationName || 'موقع رئيسي'),
      timeOfDay: rawScene.timeOfDay || 'dusk',
      summary: String(rawScene.summary || ''),
      presentCharacterIds: presentIds,
      requiredKnowledgeFacts: Array.isArray(rawScene.requiredKnowledgeFacts)
        ? rawScene.requiredKnowledgeFacts
        : [],
      revealedFacts: Array.isArray(rawScene.revealedFacts) ? rawScene.revealedFacts : [],
      sfx: Array.isArray(rawScene.sfx) ? rawScene.sfx : ['ambient_wind'],
      bgmTrack: rawScene.bgmTrack || 'mystery_ambience',
      shots,
      dialogues,
      status: 'ready',
    };
  });
}

export async function generateSeriesFromPremise(
  premise: string,
  genre: string,
  titleHint?: string,
  aiProvider: 'auto' | 'gemini' | 'openai' = 'auto',
): Promise<AnimeProject> {
  const chosen = resolveProviderChoice(aiProvider)[0];

  const prompt = `أنت المخرج وكاتب السيناريو الرئيسي في استوديو HIKAYA AI STUDIO لإنتاج الأنمي.
أنشئ ملف مشروع أنمي متكامل بناءً على الفكرة التالية:
- الفكرة الأصلية: ${premise}
- التصنيف: ${genre}
- تلميح العنوان: ${titleHint || 'غير محدد'}

المتطلبات الدقيقة:
1. اكتب القصة، تاريخ العالم، القوانين الداخلية، المواقع، الفصائل، والشخصيات باللغة العربية الفصحى الدقيقة.
2. أنشئ 3 شخصيات مكتملة الهوية (Character Identity Profile) بألوان HEX متناسقة للملابس والشعر والعيون والبشرة (مهم جداً للرسم الثابت).
3. أنشئ الحلقة الأولى بـ 3 مشاهد متسلسلة زمنياً، كل مشهد يحتوي على لقطتين Storyboard على الأقل وسطري حوار على الأقل.
4. يجب أن يكون نص الحوار الأصلي باللغة اليابانية الطبيعية للأنمي (japaneseText) مع الرومادجي (romaji) والترجمة العربية (arabicSubtitle) والإنجليزية (englishSubtitle).
5. حافظ على الاستمرارية: لا تسمح لأي شخصية في requiredKnowledgeFacts بمعرفة حقيقة لم تُكشف لها بعد.`;

  let rawJsonText = '{}';

  if (chosen === 'openai') {
    const oaiRes = await runOpenAIChat({
      prompt: `${prompt}\n\nأعد JSON فقط يطابق المفاتيح: title, japaneseTitle, mainPlot, subPlots, themes, world (worldName, era, geography, history, internalRules, factions, locations), characters (id, name, japaneseName, role, narrativeAge, appearance, face, eyeColor, hair, outfit, relativeHeight, gender, voiceTone, personality, backstory, skills, knownFacts, primaryColorHex, secondaryColorHex, hairColorHex, eyeColorHex), episodeOne (title, synopsis, scenes مع shots و dialogues).`,
      systemInstruction:
        'Return strictly valid JSON object only. Keep Arabic prose cinematic and clear, and Japanese dialogue authentic to anime.',
      jsonMode: true,
    });
    rawJsonText = oaiRes.text || '{}';
  } else {
    const ai = getGeminiClient();
    const cfg = getEnvConfig();
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: cfg.geminiTextModel,
        contents: prompt,
        config: {
          systemInstruction:
            'Return strictly valid JSON matching the requested schema. Keep Arabic prose cinematic and clear, and Japanese dialogue authentic to anime.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              japaneseTitle: { type: Type.STRING },
              mainPlot: { type: Type.STRING },
              subPlots: { type: Type.ARRAY, items: { type: Type.STRING } },
              themes: { type: Type.ARRAY, items: { type: Type.STRING } },
              world: {
                type: Type.OBJECT,
                properties: {
                  worldName: { type: Type.STRING },
                  era: { type: Type.STRING },
                  geography: { type: Type.STRING },
                  history: { type: Type.STRING },
                  internalRules: { type: Type.ARRAY, items: { type: Type.STRING } },
                  factions: { type: Type.ARRAY, items: { type: Type.STRING } },
                  locations: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        name: { type: Type.STRING },
                        type: { type: Type.STRING },
                        description: { type: Type.STRING },
                        lightingMood: { type: Type.STRING },
                        atmosphereColor: { type: Type.STRING },
                      },
                    },
                  },
                },
              },
              characters: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    name: { type: Type.STRING },
                    japaneseName: { type: Type.STRING },
                    role: { type: Type.STRING },
                    narrativeAge: { type: Type.STRING },
                    appearance: { type: Type.STRING },
                    face: { type: Type.STRING },
                    eyeColor: { type: Type.STRING },
                    hair: { type: Type.STRING },
                    outfit: { type: Type.STRING },
                    relativeHeight: { type: Type.STRING },
                    gender: { type: Type.STRING },
                    voiceTone: { type: Type.STRING },
                    personality: { type: Type.STRING },
                    backstory: { type: Type.STRING },
                    skills: { type: Type.ARRAY, items: { type: Type.STRING } },
                    knownFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
                    primaryColorHex: { type: Type.STRING },
                    secondaryColorHex: { type: Type.STRING },
                    hairColorHex: { type: Type.STRING },
                    eyeColorHex: { type: Type.STRING },
                  },
                },
              },
              episodeOne: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  synopsis: { type: Type.STRING },
                  scenes: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        sceneNumber: { type: Type.INTEGER },
                        title: { type: Type.STRING },
                        locationId: { type: Type.STRING },
                        locationName: { type: Type.STRING },
                        timeOfDay: { type: Type.STRING },
                        summary: { type: Type.STRING },
                        presentCharacterIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                        requiredKnowledgeFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
                        revealedFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
                        bgmTrack: { type: Type.STRING },
                        shots: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              shotNumber: { type: Type.INTEGER },
                              shotType: { type: Type.STRING },
                              cameraMovement: { type: Type.STRING },
                              lighting: { type: Type.STRING },
                              backgroundDesc: { type: Type.STRING },
                              characterActions: { type: Type.STRING },
                              facialExpression: { type: Type.STRING },
                              sfx: { type: Type.STRING },
                              bgmMood: { type: Type.STRING },
                              durationSec: { type: Type.NUMBER },
                              transition: { type: Type.STRING },
                              imagePrompt: { type: Type.STRING },
                            },
                          },
                        },
                        dialogues: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              characterId: { type: Type.STRING },
                              characterName: { type: Type.STRING },
                              japaneseText: { type: Type.STRING },
                              romaji: { type: Type.STRING },
                              arabicSubtitle: { type: Type.STRING },
                              englishSubtitle: { type: Type.STRING },
                              emotion: { type: Type.STRING },
                              durationSec: { type: Type.NUMBER },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    );
    rawJsonText = (response.text ?? '{}').trim();
  }

  const parsed = JSON.parse(rawJsonText);
  const now = new Date().toISOString();
  const projectId = `proj-${Date.now()}`;

  const characters: CharacterIdentityProfile[] = (parsed.characters ?? []).map(
    (c: any, idx: number) => {
      const gender = c.gender === 'female' ? 'female' : 'male';
      return {
        id: c.id || `char-${idx + 1}`,
        name: String(c.name || `شخصية ${idx + 1}`),
        japaneseName: String(c.japaneseName || 'レン'),
        role:
          c.role === 'antagonist' || c.role === 'mentor' || c.role === 'supporting'
            ? c.role
            : 'protagonist',
        narrativeAge: String(c.narrativeAge || '19'),
        appearance: String(c.appearance || 'قوام رشيق وملامح أنمي حادة'),
        face: String(c.face || 'ملامح حادة وعينان معبرتان'),
        eyeColor: String(c.eyeColor || 'أزرق كهربائي'),
        hair: String(c.hair || 'شعر داكن قصير مائل'),
        outfit: String(c.outfit || 'معطف قتالي داكن بتفاصيل ذهبية'),
        relativeHeight: String(c.relativeHeight || '175 سم'),
        voiceProfile: {
          gender,
          geminiVoiceName: normalizeVoiceName(gender, idx),
          tone: String(c.voiceTone || 'حازمة وواضحة'),
          pitchStyle: gender === 'female' ? 'صوت أنمي متوسط النبرة' : 'صوت أنمي درامي عميق',
        },
        personality: String(c.personality || 'شجاع ومنضبط'),
        backstory: String(c.backstory || ''),
        skills: Array.isArray(c.skills) ? c.skills : [],
        knownFacts: Array.isArray(c.knownFacts) ? c.knownFacts : [],
        participatedEvents: ['الحلقة 1'],
        evolutionNotes: [],
        relationships: [],
        referenceSheet: {
          frontPoseDesc: `وقفة أمامية كاملة بزي ${c.outfit || 'العمل الأساسي'}`,
          sidePoseDesc: `منظور جانبي يُظهر تفاصيل الشعر (${c.hair || ''}) والزي`,
          backPoseDesc: 'منظور خلفي يوضح الرداء وتصميم الكتفين',
          expressions: ['محايد', 'غضب', 'حزن', 'دهشة', 'تركيز'],
          palette: {
            primary: /^#[0-9A-Fa-f]{6}$/.test(c.primaryColorHex) ? c.primaryColorHex : '#0EA5E9',
            secondary: /^#[0-9A-Fa-f]{6}$/.test(c.secondaryColorHex)
              ? c.secondaryColorHex
              : '#1E293B',
            hair: /^#[0-9A-Fa-f]{6}$/.test(c.hairColorHex) ? c.hairColorHex : '#0F172A',
            eyes: /^#[0-9A-Fa-f]{6}$/.test(c.eyeColorHex) ? c.eyeColorHex : '#38BDF8',
            skin: '#F2D3B9',
            accent: '#D4AF37',
          },
        },
      };
    },
  );

  const scenes = hydrateScenes(parsed.episodeOne?.scenes ?? [], characters);
  const episode: Episode = {
    id: `ep-${Date.now()}-1`,
    seasonNumber: 1,
    episodeNumber: 1,
    title: String(parsed.episodeOne?.title || 'الحلقة الأولى: الشرارة الأولى'),
    synopsis: String(parsed.episodeOne?.synopsis || premise),
    scenes,
    status: 'scripted',
  };

  return {
    id: projectId,
    version: 'HIKAYA-STUDIO-GOOGLE-V5',
    title: String(parsed.title || titleHint || 'مشروع أنمي جديد'),
    japaneseTitle: String(parsed.japaneseTitle || 'ヒカヤ・クロニクル'),
    genre,
    premise,
    mainPlot: String(parsed.mainPlot || premise),
    subPlots: Array.isArray(parsed.subPlots) ? parsed.subPlots : [],
    themes: Array.isArray(parsed.themes) ? parsed.themes : [],
    world: {
      worldName: String(parsed.world?.worldName || 'عالم حكاية'),
      era: String(parsed.world?.era || 'عصر تاريخي خيالي'),
      geography: String(parsed.world?.geography || ''),
      history: String(parsed.world?.history || ''),
      internalRules: Array.isArray(parsed.world?.internalRules) ? parsed.world.internalRules : [],
      factions: Array.isArray(parsed.world?.factions) ? parsed.world.factions : [],
      locations: Array.isArray(parsed.world?.locations) ? parsed.world.locations : [],
    },
    characters,
    continuity: {
      timeline: scenes.map((s, idx) => ({
        id: `tl-${s.id}`,
        order: idx + 1,
        episodeNumber: 1,
        sceneNumber: s.sceneNumber,
        title: s.title,
        description: s.summary,
        involvedCharacterIds: s.presentCharacterIds,
        locationName: s.locationName,
        factsEstablished: s.revealedFacts,
        dependencies: idx > 0 ? [`tl-${scenes[idx - 1].id}`] : [],
      })),
      characterKnowledge: Object.fromEntries(characters.map((c) => [c.id, [...c.knownFacts]])),
      sceneHistory: scenes.map((s) => ({
        sceneId: s.id,
        episodeNumber: 1,
        summary: s.summary,
      })),
      locationHistory: scenes.map((s) => ({
        locationName: s.locationName,
        episodeNumber: 1,
        sceneNumber: s.sceneNumber,
      })),
      eventDependencies: [],
      relationshipChanges: [],
      storyFacts: scenes.flatMap((s) =>
        s.revealedFacts.map((fact, idx) => ({
          id: `fact-${s.id}-${idx}`,
          fact,
          verifiedByHikaya: false,
        })),
      ),
    },
    episodes: [episode],
    createdAt: now,
    updatedAt: now,
  };
}

export async function generateEpisodeWithGemini(
  project: AnimeProject,
  episodeNumber: number,
  episodePrompt: string,
  aiProvider: 'auto' | 'gemini' | 'openai' = 'auto',
): Promise<Episode> {
  const chosen = resolveProviderChoice(aiProvider)[0];

  const contextSummary = {
    title: project.title,
    world: project.world.worldName,
    rules: project.world.internalRules,
    locations: project.world.locations.map((l) => ({ id: l.id, name: l.name })),
    characters: project.characters.map((c) => ({
      id: c.id,
      name: c.name,
      outfit: c.outfit,
      knownFacts: c.knownFacts,
    })),
    previousFacts: project.continuity.storyFacts.map((f) => f.fact),
  };

  const basePrompt = `أنشئ سيناريو وStoryboard الحلقة رقم ${episodeNumber} للمسلسل التالي مع الالتزام التام باستمرارية الشخصيات والمعرفة السابقة:
السياق: ${JSON.stringify(contextSummary)}
ملخص الحلقة المطلوب: ${episodePrompt}
أنشئ 3 مشاهد كاملة مع لقطات Storyboard وحوارات يابانية + روماجي + ترجمة عربية وإنجليزية.`;

  let rawJson = '{}';
  if (chosen === 'openai') {
    const oai = await runOpenAIChat({
      prompt: `${basePrompt}\nأعد كائن JSON فقط يحتوي title و synopsis و scenes.`,
      systemInstruction: 'Return strictly valid JSON object only.',
      jsonMode: true,
    });
    rawJson = oai.text || '{}';
  } else {
    const ai = getGeminiClient();
    const cfg = getEnvConfig();
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: cfg.geminiTextModel,
        contents: basePrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              synopsis: { type: Type.STRING },
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sceneNumber: { type: Type.INTEGER },
                    title: { type: Type.STRING },
                    locationId: { type: Type.STRING },
                    locationName: { type: Type.STRING },
                    timeOfDay: { type: Type.STRING },
                    summary: { type: Type.STRING },
                    presentCharacterIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                    requiredKnowledgeFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
                    revealedFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
                    bgmTrack: { type: Type.STRING },
                    shots: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          shotNumber: { type: Type.INTEGER },
                          shotType: { type: Type.STRING },
                          cameraMovement: { type: Type.STRING },
                          lighting: { type: Type.STRING },
                          backgroundDesc: { type: Type.STRING },
                          characterActions: { type: Type.STRING },
                          facialExpression: { type: Type.STRING },
                          sfx: { type: Type.STRING },
                          bgmMood: { type: Type.STRING },
                          durationSec: { type: Type.NUMBER },
                          transition: { type: Type.STRING },
                          imagePrompt: { type: Type.STRING },
                        },
                      },
                    },
                    dialogues: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          characterId: { type: Type.STRING },
                          characterName: { type: Type.STRING },
                          japaneseText: { type: Type.STRING },
                          romaji: { type: Type.STRING },
                          arabicSubtitle: { type: Type.STRING },
                          englishSubtitle: { type: Type.STRING },
                          emotion: { type: Type.STRING },
                          durationSec: { type: Type.NUMBER },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    );
    rawJson = (response.text ?? '{}').trim();
  }

  const parsed = JSON.parse(rawJson);
  const scenes = hydrateScenes(parsed.scenes ?? [], project.characters);

  return {
    id: `ep-${Date.now()}-${episodeNumber}`,
    seasonNumber: 1,
    episodeNumber,
    title: String(parsed.title || `الحلقة ${episodeNumber}`),
    synopsis: String(parsed.synopsis || episodePrompt),
    scenes,
    status: 'scripted',
  };
}

export async function repairSceneWithGemini(
  project: AnimeProject,
  episode: Episode,
  scene: Scene,
  repairInstruction: string,
  aiProvider: 'auto' | 'gemini' | 'openai' = 'auto',
): Promise<Scene> {
  const chosen = resolveProviderChoice(aiProvider)[0];

  const prompt = `أعد بناء وإصلاح المشهد التالي فقط في الحلقة ${episode.episodeNumber} من أنمي "${project.title}":
المشهد الحالي: ${JSON.stringify(scene)}
سبب الإصلاح المطلوب: ${repairInstruction}
الشخصيات المتاحة: ${JSON.stringify(project.characters.map((c) => ({ id: c.id, name: c.name, outfit: c.outfit })))}
المواقع المتاحة: ${JSON.stringify(project.world.locations.map((l) => ({ id: l.id, name: l.name })))}`;

  let rawJson = '{}';
  if (chosen === 'openai') {
    const oai = await runOpenAIChat({
      prompt: `${prompt}\nأعد JSON لكائن المشهد فقط.`,
      systemInstruction: 'Return strictly valid JSON object only.',
      jsonMode: true,
    });
    rawJson = oai.text || '{}';
  } else {
    const ai = getGeminiClient();
    const cfg = getEnvConfig();
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: cfg.geminiTextModel,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sceneNumber: { type: Type.INTEGER },
              title: { type: Type.STRING },
              locationId: { type: Type.STRING },
              locationName: { type: Type.STRING },
              timeOfDay: { type: Type.STRING },
              summary: { type: Type.STRING },
              presentCharacterIds: { type: Type.ARRAY, items: { type: Type.STRING } },
              requiredKnowledgeFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
              revealedFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
              bgmTrack: { type: Type.STRING },
              shots: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    shotNumber: { type: Type.INTEGER },
                    shotType: { type: Type.STRING },
                    cameraMovement: { type: Type.STRING },
                    lighting: { type: Type.STRING },
                    backgroundDesc: { type: Type.STRING },
                    characterActions: { type: Type.STRING },
                    facialExpression: { type: Type.STRING },
                    sfx: { type: Type.STRING },
                    bgmMood: { type: Type.STRING },
                    durationSec: { type: Type.NUMBER },
                    transition: { type: Type.STRING },
                    imagePrompt: { type: Type.STRING },
                  },
                },
              },
              dialogues: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    characterId: { type: Type.STRING },
                    characterName: { type: Type.STRING },
                    japaneseText: { type: Type.STRING },
                    romaji: { type: Type.STRING },
                    arabicSubtitle: { type: Type.STRING },
                    englishSubtitle: { type: Type.STRING },
                    emotion: { type: Type.STRING },
                    durationSec: { type: Type.NUMBER },
                  },
                },
              },
            },
          },
        },
      }),
    );
    rawJson = (response.text ?? '{}').trim();
  }

  const parsed = JSON.parse(rawJson);
  const hydrated = hydrateScenes(
    [{ ...parsed, id: scene.id, sceneNumber: scene.sceneNumber }],
    project.characters,
  );
  return hydrated[0];
}
