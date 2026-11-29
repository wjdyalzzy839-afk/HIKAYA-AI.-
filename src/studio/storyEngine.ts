import { runMultiProviderWithFailover, type AIProviderChoice } from './aiRouter.ts';
import { generateVisemeTimeline } from './lipSyncEngine.ts';
import { generateLocalGroundedDraft } from './localModelBridge.ts';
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

function parseJsonOrThrow(rawText: string): any {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned || '{}');
}

export function generateSeriesWithLocalModel(
  premise: string,
  genre: string,
  titleHint?: string,
): AnimeProject {
  const draft = generateLocalGroundedDraft(premise, genre, titleHint);
  const now = new Date().toISOString();
  const projectId = `proj-local-${Date.now()}`;
  const characters: CharacterIdentityProfile[] = [
    {
      id: 'char-local-1',
      name: 'رائد المأربي',
      japaneseName: 'ライド',
      role: 'protagonist',
      narrativeAge: '19 سنة',
      speechDialect: 'فصحى سردية متزنة',
      introducedInEpisode: 1,
      introducedInScene: 1,
      appearance: 'شاب بملامح حادة ومعطف رحّالة داكن',
      face: 'عينان يقظتان',
      eyeColor: 'أزرق كهربائي',
      hair: 'أسود قصير',
      outfit: 'معطف أرشيف كحلي بحزام نحاسي',
      relativeHeight: '175 سم',
      voiceProfile: {
        gender: 'male',
        geminiVoiceName: 'Charon',
        tone: 'واضحة وهادئة',
        pitchStyle: 'متوسط العمق',
      },
      personality: 'باحث ميداني دقيق يرفض الادعاءات غير الموثقة.',
      backstory: 'ترعرع بين المخطوطات التاريخية.',
      skills: ['تحليل المصادر', 'رسم الخرائط'],
      knownFacts: draft.factsUsed,
      participatedEvents: ['الحلقة 1'],
      evolutionNotes: ['التحول من الحذر إلى قيادة التحقيق.'],
      relationships: [
        {
          targetCharacterId: 'char-local-2',
          targetName: 'سلمى الحميرية',
          relation: 'شريكة التحقيق',
          trustLevel: 85,
          notes: 'ثقة علمية متبادلة.',
        },
      ],
      referenceSheet: {
        frontPoseDesc: 'وقفة أمامية يحمل مخطوطة بحثية',
        sidePoseDesc: 'منظور جانبي يُظهر المعطف الكحلي',
        backPoseDesc: 'منظور خلفي متوازن',
        expressions: ['محايد', 'تركيز', 'دهشة', 'حسم'],
        palette: {
          primary: '#0EA5E9',
          secondary: '#1E293B',
          hair: '#0F172A',
          eyes: '#38BDF8',
          skin: '#ECC4A3',
          accent: '#D4AF37',
        },
      },
    },
    {
      id: 'char-local-2',
      name: 'سلمى الحميرية',
      japaneseName: 'サルマ',
      role: 'supporting',
      narrativeAge: '20 سنة',
      speechDialect: 'أكاديمية دقيقة',
      introducedInEpisode: 1,
      introducedInScene: 1,
      appearance: 'باحثة آثار برداء داكن ومشبك ذهبي',
      face: 'ملامح هادئة ونظرة تحليلية',
      eyeColor: 'عنبر ذهبي',
      hair: 'بني داكن بضفيرة جانبية',
      outfit: 'عباءة باحثين كحلية بتفاصيل ذهبية',
      relativeHeight: '166 سم',
      voiceProfile: {
        gender: 'female',
        geminiVoiceName: 'Kore',
        tone: 'رصينة ومعبرة',
        pitchStyle: 'نبرة أنثوية واضحة',
      },
      personality: 'منهجية وحريصة على صحة الروايات.',
      backstory: 'مختصة في النقوش والمصادر.',
      skills: ['نقد المصادر', 'فك الرموز'],
      knownFacts: draft.factsUsed,
      participatedEvents: ['الحلقة 1'],
      evolutionNotes: ['تعميق الثقة بشريكها عند مواجهة الغموض.'],
      relationships: [
        {
          targetCharacterId: 'char-local-1',
          targetName: 'رائد المأربي',
          relation: 'زميل البحث',
          trustLevel: 85,
          notes: 'تعاون ميداني.',
        },
      ],
      referenceSheet: {
        frontPoseDesc: 'وقفة أمامية تحمل دفتر تحقيق',
        sidePoseDesc: 'منظور جانبي للضفيرة والمشبك',
        backPoseDesc: 'منظور خلفي للرداء الكحلي',
        expressions: ['محايد', 'حذر', 'تركيز', 'فرح'],
        palette: {
          primary: '#1E293B',
          secondary: '#0F172A',
          hair: '#3E2723',
          eyes: '#F59E0B',
          skin: '#F3D2B8',
          accent: '#D4AF37',
        },
      },
    },
  ];

  const scenes: Scene[] = draft.scenes.map((sc, idx) => ({
    id: `scene-local-${Date.now()}-${idx + 1}`,
    sceneNumber: sc.sceneNumber,
    title: sc.title,
    locationId: `loc-local-${idx + 1}`,
    locationName: sc.locationName,
    timeOfDay: sc.timeOfDay,
    summary: sc.summary,
    presentCharacterIds: ['char-local-1', 'char-local-2'],
    requiredKnowledgeFacts: idx === 0 ? draft.factsUsed.slice(0, 1) : [],
    revealedFacts: idx === 1 ? draft.factsUsed.slice(0, 1) : [],
    sfx: ['ambient_wind'],
    bgmTrack: idx === 1 ? 'tension_taiko' : 'mystery_ambience',
    status: 'ready',
    shots: [
      {
        id: `shot-local-${idx + 1}-1`,
        shotNumber: 1,
        shotType: 'wide',
        cameraMovement: 'pan-right',
        lighting: 'إضاءة درامية متدرجة مع ظلال زرقاء',
        backgroundDesc: sc.locationName,
        characterActions: 'وقفة استكشافية وحوار تفاعلي',
        facialExpression: 'تركيز وفضول',
        sfx: 'رياح هادئة',
        bgmMood: 'غموض متصاعد',
        durationSec: 4,
        transition: 'fade',
        imagePrompt: `Anime wide shot of ${sc.locationName}, dramatic cel shading, golden & deep blue lighting`,
      },
      {
        id: `shot-local-${idx + 1}-2`,
        shotNumber: 2,
        shotType: 'close-up',
        cameraMovement: 'zoom-in',
        lighting: 'تركيز ضوئي على تعابير الوجه',
        backgroundDesc: `تفاصيل من ${sc.locationName}`,
        characterActions: 'حوار حاسم وتفاعل مع الدليل',
        facialExpression: 'إصرار',
        sfx: 'رنين خفيف',
        bgmMood: 'توتر درامي',
        durationSec: 4,
        transition: 'cut',
        imagePrompt: `Anime close-up portrait in ${sc.locationName}, high contrast shading`,
      },
    ],
    dialogues: [
      {
        id: `dlg-local-${idx + 1}-1`,
        characterId: idx % 2 === 0 ? 'char-local-1' : 'char-local-2',
        characterName: idx % 2 === 0 ? 'رائد المأربي' : 'سلمى الحميرية',
        japaneseText: sc.japaneseLine,
        romaji: sc.romajiLine,
        arabicSubtitle: sc.arabicLine,
        englishSubtitle: sc.summary,
        emotion: idx === 1 ? 'fear' : 'neutral',
        durationSec: 4,
        visemes: generateVisemeTimeline(sc.romajiLine, 4, idx === 1 ? 'fear' : 'neutral'),
      },
    ],
  }));

  return {
    id: projectId,
    version: 'HIKAYA-STUDIO-GOOGLE-V5',
    title: draft.title,
    japaneseTitle: 'ヒカヤ・ローカル草案',
    genre,
    premise,
    mainPlot: draft.summaryText,
    subPlots: ['التحقق من صحة المصادر التاريخية قبل البناء الدرامي.'],
    themes: ['الأمانة المعرفية', 'الدراما المتماسكة'],
    world: {
      worldName: 'عالم حكاية الموثق',
      era: 'تاريخي موازٍ',
      geography: draft.factsUsed[0] || 'إقليم تاريخي موثق',
      history: draft.factsUsed.join(' '),
      internalRules: ['عدم تمرير أي معلومة غير متاحة للشخصيات في المشهد.'],
      factions: ['حراس الأرشيف'],
      locations: scenes.map((s) => ({
        id: s.locationId,
        name: s.locationName,
        type: 'موقع درامي',
        description: s.summary,
        lightingMood: 'تباين ذهبي وأزرق ليلي',
        atmosphereColor: '#0F172A',
      })),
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
      eventDependencies: scenes
        .slice(1)
        .map((s, idx) => ({ eventId: `tl-${s.id}`, dependsOnEventId: `tl-${scenes[idx].id}` })),
      relationshipChanges: [],
      storyFacts: draft.factsUsed.map((fact, idx) => ({
        id: `fact-local-${idx}`,
        fact,
        verifiedByHikaya: true,
      })),
    },
    episodes: [
      {
        id: `ep-local-${Date.now()}-1`,
        seasonNumber: 1,
        episodeNumber: 1,
        title: 'الحلقة الأولى: مسودة حكاية المحلية',
        synopsis: draft.summaryText,
        scenes,
        status: 'scripted',
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

export function generateEpisodeWithLocalModel(
  project: AnimeProject,
  episodeNumber: number,
  episodePrompt: string,
): Episode {
  const draft = generateLocalGroundedDraft(episodePrompt, project.genre, project.title);
  const baseChar = project.characters[0];
  const scenes: Scene[] = draft.scenes.map((sc, idx) => ({
    id: `scene-local-ep-${Date.now()}-${idx + 1}`,
    sceneNumber: sc.sceneNumber,
    title: sc.title,
    locationId: project.world.locations[idx % Math.max(1, project.world.locations.length)]?.id || 'loc-1',
    locationName:
      project.world.locations[idx % Math.max(1, project.world.locations.length)]?.name ||
      sc.locationName,
    timeOfDay: sc.timeOfDay,
    summary: sc.summary,
    presentCharacterIds: baseChar ? [baseChar.id] : [],
    requiredKnowledgeFacts: [],
    revealedFacts: idx === 1 && draft.factsUsed[0] ? [draft.factsUsed[0]] : [],
    sfx: ['ambient_wind'],
    bgmTrack: idx === 1 ? 'tension_taiko' : 'mystery_ambience',
    status: 'ready',
    shots: [
      {
        id: `shot-local-ep-${idx + 1}-1`,
        shotNumber: 1,
        shotType: 'wide',
        cameraMovement: 'pan-right',
        lighting: 'إضاءة درامية متوازنة',
        backgroundDesc: sc.locationName,
        characterActions: 'حركة استكشافية للشخصية',
        facialExpression: 'تركيز',
        sfx: 'نسيم',
        bgmMood: 'غموض',
        durationSec: 4,
        transition: 'fade',
        imagePrompt: `Anime wide shot, ${sc.locationName}, dramatic lighting`,
      },
      {
        id: `shot-local-ep-${idx + 1}-2`,
        shotNumber: 2,
        shotType: 'close-up',
        cameraMovement: 'zoom-in',
        lighting: 'تباين درامي',
        backgroundDesc: sc.locationName,
        characterActions: 'حوار حاسم',
        facialExpression: 'تصميم',
        sfx: 'صدى خفيف',
        bgmMood: 'تشويق',
        durationSec: 4,
        transition: 'cut',
        imagePrompt: `Anime close-up shot, dramatic expression`,
      },
    ],
    dialogues: baseChar
      ? [
          {
            id: `dlg-local-ep-${idx + 1}-1`,
            characterId: baseChar.id,
            characterName: baseChar.name,
            japaneseText: sc.japaneseLine,
            romaji: sc.romajiLine,
            arabicSubtitle: sc.arabicLine,
            englishSubtitle: sc.summary,
            emotion: 'neutral',
            durationSec: 4,
            visemes: generateVisemeTimeline(sc.romajiLine, 4, 'neutral'),
          },
        ]
      : [],
  }));

  return {
    id: `ep-local-${Date.now()}-${episodeNumber}`,
    seasonNumber: project.episodes[project.episodes.length - 1]?.seasonNumber ?? 1,
    episodeNumber,
    title: `الحلقة ${episodeNumber}: مسودة حكاية المحلية`,
    synopsis: draft.summaryText,
    scenes,
    status: 'scripted',
  };
}

export async function generateSeriesFromPremise(
  premise: string,
  genre: string,
  titleHint?: string,
  aiProvider: AIProviderChoice = 'auto',
): Promise<AnimeProject> {
  const prompt = `أنت المخرج وكاتب السيناريو الرئيسي في استوديو HIKAYA AI STUDIO لإنتاج الأنمي.
أنشئ ملف مشروع أنمي متكامل بناءً على الفكرة التالية:
- الفكرة الأصلية: ${premise}
- التصنيف: ${genre}
- تلميح العنوان: ${titleHint || 'غير محدد'}

المتطلبات الدقيقة لجودة القصة والسيناريو:
1. اكتب القصة، الحبكات الفرعية، تاريخ العالم، القوانين الداخلية، المواقع، الفصائل، والشخصيات باللغة العربية الفصحى الدقيقة دون تكرار.
2. أنشئ 3 شخصيات مكتملة الهوية (Character Identity Profile) مع تحديد أسلوب كلام مميز لكل شخصية (speechDialect) وعلاقاتها وتطورها النفسي وألوان HEX متناسقة للملابس والشعر والعيون والبشرة.
3. أنشئ الحلقة الأولى بـ 3 مشاهد متصاعدة درامياً (تمهيد ثم تصاعد ثم ذروة/تشويق) دون تكرار، وكل مشهد يحتوي على لقطتين Storyboard على الأقل وسطري حوار مرتبطين بشخصية المتحدث ومشاعره.
4. اجعل نص الحوار الأصلي باللغة اليابانية الطبيعية للأنمي (japaneseText) مع الرومادجي (romaji) والترجمة العربية (arabicSubtitle) والإنجليزية (englishSubtitle).
5. حافظ على الاستمرارية: لا تسمح لأي شخصية في requiredKnowledgeFacts بمعرفة حقيقة لم تُكشف لها بعد.

أعد JSON فقط يطابق المفاتيح: title, japaneseTitle, mainPlot, subPlots, themes, world (worldName, era, geography, history, internalRules, factions, locations), characters (id, name, japaneseName, role, narrativeAge, speechDialect, appearance, face, eyeColor, hair, outfit, relativeHeight, gender, voiceTone, personality, backstory, skills, knownFacts, evolutionNotes, primaryColorHex, secondaryColorHex, hairColorHex, eyeColorHex), episodeOne (title, synopsis, scenes مع shots و dialogues).`;

  const aiResult = await runMultiProviderWithFailover({
    provider: aiProvider,
    task: 'write',
    stage: 'Story & Series Blueprint',
    prompt,
    systemInstruction:
      'Return strictly valid raw JSON object only. Keep Arabic prose cinematic and distinct per character, avoid repetitive dialogue, and keep Japanese dialogue natural to anime.',
    jsonMode: true,
  });

  const winning = aiResult.results.find((r) => r.ok && r.text);
  if (!winning?.text) {
    throw new Error(
      aiResult.pausedTask?.pauseReason ||
        aiResult.results[aiResult.results.length - 1]?.error ||
        'تعذر توليد المسلسل عبر جميع مزودي الذكاء الاصطناعي.',
    );
  }
  const rawJsonText = winning.text;
  const parsed = parseJsonOrThrow(rawJsonText);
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
        speechDialect: String(c.speechDialect || 'فصحى درامية مميزة'),
        introducedInEpisode: 1,
        introducedInScene: 1,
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
        evolutionNotes: Array.isArray(c.evolutionNotes) ? c.evolutionNotes : [],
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
  aiProvider: AIProviderChoice = 'auto',
): Promise<Episode> {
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
أنشئ 3 مشاهد كاملة مع لقطات Storyboard وحوارات يابانية + روماجي + ترجمة عربية وإنجليزية.
أعد كائن JSON فقط يحتوي title و synopsis و scenes (مع shots و dialogues).`;

  const aiRes = await runMultiProviderWithFailover({
    provider: aiProvider,
    task: 'write',
    stage: `Episode ${episodeNumber} Screenplay`,
    prompt: basePrompt,
    systemInstruction: 'Return strictly valid raw JSON object only.',
    jsonMode: true,
  });

  const winner = aiRes.results.find((r) => r.ok && r.text);
  if (!winner?.text) {
    throw new Error(
      aiRes.pausedTask?.pauseReason ||
        aiRes.results[aiRes.results.length - 1]?.error ||
        'تعذر توليد الحلقة عبر مزودي الذكاء الاصطناعي.',
    );
  }

  const parsed = parseJsonOrThrow(winner.text);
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
  aiProvider: AIProviderChoice = 'auto',
): Promise<Scene> {
  const prompt = `أعد بناء وإصلاح المشهد التالي فقط في الحلقة ${episode.episodeNumber} من أنمي "${project.title}":
المشهد الحالي: ${JSON.stringify(scene)}
سبب الإصلاح المطلوب: ${repairInstruction}
الشخصيات المتاحة: ${JSON.stringify(project.characters.map((c) => ({ id: c.id, name: c.name, outfit: c.outfit })))}
المواقع المتاحة: ${JSON.stringify(project.world.locations.map((l) => ({ id: l.id, name: l.name })))}
أعد JSON لكائن المشهد فقط.`;

  const aiRes = await runMultiProviderWithFailover({
    provider: aiProvider,
    task: 'review',
    stage: `Selective Scene Repair (S${scene.sceneNumber})`,
    prompt,
    systemInstruction: 'Return strictly valid raw JSON object only.',
    jsonMode: true,
  });

  const winner = aiRes.results.find((r) => r.ok && r.text);
  if (!winner?.text) {
    throw new Error(
      aiRes.pausedTask?.pauseReason ||
        aiRes.results[aiRes.results.length - 1]?.error ||
        'تعذر إصلاح المشهد عبر مزودي الذكاء الاصطناعي.',
    );
  }

  const parsed = parseJsonOrThrow(winner.text);
  const hydrated = hydrateScenes(
    [{ ...parsed, id: scene.id, sceneNumber: scene.sceneNumber }],
    project.characters,
  );
  return hydrated[0];
}
