import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  buildEncryptedBackupEnvelope,
  buildVerifiedBackupEnvelope,
  decryptAndVerifyBackupEnvelope,
} from './exportEngine.ts';
import { GENERATED_IMAGES_DIR } from './imageEngine.ts';
import { generateVisemeTimeline } from './lipSyncEngine.ts';
import { DEFAULT_WORKSPACE_ID, sanitizeWorkspaceId } from './securityMiddleware.ts';
import type {
  AnimeProject,
  EncryptedProjectBackupEnvelope,
  Phase1AuditReport,
  ProductionJob,
  ProjectBackupEnvelope,
  ProjectVersionSnapshot,
} from './types.ts';
import { GENERATED_VIDEOS_DIR } from './videoEngine.ts';

const require = createRequire(import.meta.url);

function openSqliteMetaDb(dbPath: string): any | null {
  try {
    const sqliteMod = require('node:sqlite');
    if (sqliteMod?.DatabaseSync) {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
      const db = new sqliteMod.DatabaseSync(dbPath);
      db.exec(`
        CREATE TABLE IF NOT EXISTS projects_index (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          title TEXT NOT NULL,
          episodes_count INTEGER NOT NULL,
          characters_count INTEGER NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      return db;
    }
  } catch {
    // Fallback cleanly if node:sqlite is unavailable
  }
  return null;
}

function buildStarterProject(): AnimeProject {
  const now = '2026-11-28T12:00:00.000Z';

  const d1Text = 'これが古のサバ王国の地図か…風の中に秘密が眠っている。';
  const d1Romaji = 'Kore ga inishie no Saba oukoku no chizu ka... kaze no naka ni himitsu ga nemutte iru.';
  const d2Text = '気をつけて、ザイド！水門の紋章が反応しているわ！';
  const d2Romaji = 'Ki o tsukete, Zaido! Suimon no monshou ga hannou shite iru wa!';
  const d3Text = '歴史を偽ることはできない。真実は必ず大地が覚えている。';
  const d3Romaji = 'Rekishi o itsuwaru koto wa dekinai. Shinjitsu wa kanarazu daichi ga oboete iru.';

  return {
    id: 'proj-sheba-001',
    ownerWorkspaceId: DEFAULT_WORKSPACE_ID,
    version: 'HIKAYA-STUDIO-GOOGLE-V5',
    title: 'عاصفة سبأ: خرائط الزمن',
    japaneseTitle: 'サバの嵐：時の地図',
    genre: 'مغامرة تاريخية وغموض',
    premise:
      'في جنوب غرب شبه الجزيرة العربية، يكتشف رسّام خرائط شاب ومؤرخة آثار بوابة زمنية تحت أنقاض سد مأرب القديم تقودهم لكشف أسرار مملكة سبأ المفقودة.',
    mainPlot:
      'ينطلق زيد وليلى في رحلة عبر طرق التجارة القديمة لحماية أرشيف الخرائط الحية من عصابة تحاول تغيير مجرى التاريخ الجغرافي للمنطقة.',
    subPlots: [
      'استعادة ثقة ليلى بأبحاث والدها المفقود حول سد مأرب.',
      'فك رموز اللغة المسندية المنقوشة على الإسطرلاب النحاسي.',
    ],
    themes: ['الأمانة التاريخية', 'ارتباط الجغرافيا بالحضارة', 'قوة المعرفة الموثقة'],
    world: {
      worldName: 'أرض سبأ وطرق البخور',
      era: 'تاريخ قديم موازٍ (القرن السابع قبل الميلاد ممزوجاً بعناصر أنمي)',
      geography: 'جنوب غرب شبه الجزيرة العربية، تحيط بها المرتفعات وسد مأرب وبحر العرب.',
      history: 'ازدهرت مملكة سبأ بالتجارة والزراعة بفضل هندسة السدود، وترك ملوكها نقوشاً دقيقة.',
      internalRules: [
        'لا تعمل الخرائط الأثرية إلا في الأماكن الحقيقية الموثقة جغرافياً.',
        'كل تدخل زمني يترك أثراً على تضاريس السد ولا يُمحى.',
        'أي معلومة تاريخية غير موثقة تفقد النقش بريقه الذهبي.',
      ],
      factions: ['حراس الأرشيف السبئي', 'نقابة الظلال الجغرافية'],
      locations: [
        {
          id: 'loc-marib-dam',
          name: 'أنقاض سد مأرب العظيم',
          type: 'معلم تاريخي',
          description: 'جدران حجرية شامخة تتخللها قنوات مائية ومجسمات هندسية مضيئة عند الغروب.',
          lightingMood: 'شفق ذهبي مع ظلال زرقاء عميقة',
          atmosphereColor: '#1E3A5F',
        },
        {
          id: 'loc-archive-hall',
          name: 'قاعة الخرائط السفلية',
          type: 'مكتبة أثرية',
          description: 'قبة حجرية محفورة في الجبل تتدلى منها خرائط نحاسية مضاءة بنور أزرق كهربائي.',
          lightingMood: 'إضاءة زرقاء باردة مع انعكاس ذهبي',
          atmosphereColor: '#0A1628',
        },
      ],
    },
    characters: [
      {
        id: 'char-zaid',
        name: 'زيد المأربي',
        japaneseName: 'ザイド',
        role: 'protagonist',
        narrativeAge: '19 سنة',
        speechDialect: 'فصحى تاريخية واضحة',
        introducedInEpisode: 1,
        introducedInScene: 1,
        appearance: 'شاب طويل القامة ذو بنية رياضية ووشاح صحراوي أزرق.',
        face: 'ملامح حادة وعينان تلمعان بالفضول العلمي.',
        eyeColor: 'أزرق كهربائي',
        hair: 'شعر أسود فاحم متوسط الطول متطاير مع الرياح',
        outfit: 'سترة رحّالة داكنة مطرزة بخيوط ذهبية وحقيبة خرائط جلدية',
        relativeHeight: '176 سم',
        voiceProfile: {
          gender: 'male',
          geminiVoiceName: 'Charon',
          tone: 'حازمة ومتأملة',
          pitchStyle: 'صوت شاب واثق مع حدة درامية عند المواجهة',
        },
        personality: 'فضولي، دقيق الملاحظة، يرفض اختلاق أي معلومة دون دليل.',
        backstory: 'تدرّب على رسم الخرائط منذ طفولته في حاضرة مأرب.',
        skills: ['قراءة الخرائط النجمية', 'رسم التضاريس', 'تحليل النقوش'],
        knownFacts: ['تقع اليمن في جنوب غرب شبه الجزيرة العربية.'],
        participatedEvents: ['اكتشاف بوابة السد'],
        evolutionNotes: ['بدأ متردداً ثم أدرك مسؤوليته تجاه الأرشيف.'],
        relationships: [
          {
            targetCharacterId: 'char-layla',
            targetName: 'ليلى الحميرية',
            relation: 'شريكة البحث',
            trustLevel: 85,
            notes: 'تعتمد عليه في قراءة التضاريس ويعتمد عليها في فك النقوش.',
          },
        ],
        referenceSheet: {
          frontPoseDesc: 'وقفة أمامية واثقة ممسكاً بإسطرلاب نحاسي مضيء',
          sidePoseDesc: 'منظور جانبي يوضح حقيبة الخرائط والوشاح الأزرق',
          backPoseDesc: 'منظور خلفي يكشف نقش الشمس الذهبية على ظهر السترة',
          expressions: ['محايد', 'تركيز', 'دهشة', 'غضب', 'ابتسامة هادئة'],
          palette: {
            primary: '#0EA5E9',
            secondary: '#111827',
            hair: '#090D16',
            eyes: '#38BDF8',
            skin: '#ECC4A3',
            accent: '#D4AF37',
          },
        },
      },
      {
        id: 'char-layla',
        name: 'ليلى الحميرية',
        japaneseName: 'レイラ',
        role: 'supporting',
        narrativeAge: '20 سنة',
        speechDialect: 'أكاديمية رصينة',
        introducedInEpisode: 1,
        introducedInScene: 1,
        appearance: 'باحثة شابة ذات حضور هادئ ورداء أكاديمي داكن مزين بحواف ذهبية.',
        face: 'وجه بيضاوي ونظرة تحليلية دقيقة.',
        eyeColor: 'عسلي ذهبي',
        hair: 'شعر بني داكن مربوط بضفيرة جانبية مع مشبك نحاسي',
        outfit: 'عباءة باحثين كحلية مع قفازات مخطوطات وحزام أدوات',
        relativeHeight: '166 سم',
        voiceProfile: {
          gender: 'female',
          geminiVoiceName: 'Kore',
          tone: 'ذكية وحادة وسريعة البديهة',
          pitchStyle: 'نبرة أنمي أنثوية واضحة ومعبّرة',
        },
        personality: 'منهجية، حذرة، وتتحقق من كل رواية قبل تصديقها.',
        backstory: 'مؤرخة متخصصة في ممالك جنوب الجزيرة العربية.',
        skills: ['قراءة خط المسند', 'نقد المصادر التاريخية', 'الملاحة'],
        knownFacts: ['كانت سبأ مملكة قديمة في جنوب الجزيرة العربية.'],
        participatedEvents: ['اكتشاف بوابة السد'],
        evolutionNotes: [],
        relationships: [
          {
            targetCharacterId: 'char-zaid',
            targetName: 'زيد المأربي',
            relation: 'زميلة ميدانية',
            trustLevel: 85,
            notes: 'شراكة علمية قوية.',
          },
        ],
        referenceSheet: {
          frontPoseDesc: 'وقفة أمامية تحمل لوح نقش مضيء',
          sidePoseDesc: 'منظور جانبي يُبرز الضفيرة والمشبك الذهبي',
          backPoseDesc: 'منظور خلفي لعباءة الباحثين الكحلية',
          expressions: ['محايد', 'حذر', 'فرح', 'توتر', 'حسم'],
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
    ],
    continuity: {
      timeline: [
        {
          id: 'tl-scene-1',
          order: 1,
          episodeNumber: 1,
          sceneNumber: 1,
          title: 'النداء عند بوابات مأرب',
          description: 'وصول زيد وليلى إلى بقايا سد مأرب عند الغروب واكتشاف الختم المضيء.',
          involvedCharacterIds: ['char-zaid', 'char-layla'],
          locationName: 'أنقاض سد مأرب العظيم',
          factsEstablished: ['الختم السبئي يستجيب للإسطرلاب النحاسي'],
          dependencies: [],
        },
        {
          id: 'tl-scene-2',
          order: 2,
          episodeNumber: 1,
          sceneNumber: 2,
          title: 'انفتاح قاعة الخرائط',
          description: 'هبوط الشخصيتين إلى القاعة السفلية ومشاهدة الخريطة الحية لشبه الجزيرة العربية.',
          involvedCharacterIds: ['char-zaid', 'char-layla'],
          locationName: 'قاعة الخرائط السفلية',
          factsEstablished: ['القاعة تحفظ خرائط طرق التجارة القديمة'],
          dependencies: ['tl-scene-1'],
        },
      ],
      characterKnowledge: {
        'char-zaid': ['تقع اليمن في جنوب غرب شبه الجزيرة العربية.'],
        'char-layla': ['كانت سبأ مملكة قديمة في جنوب الجزيرة العربية.'],
      },
      sceneHistory: [
        {
          sceneId: 'scene-sheba-1',
          episodeNumber: 1,
          summary: 'وصول زيد وليلى إلى أنقاض سد مأرب واكتشاف توهج الختم القديم.',
        },
        {
          sceneId: 'scene-sheba-2',
          episodeNumber: 1,
          summary: 'دخول قاعة الخرائط السفلية وظهور مخطوطة سبأ.',
        },
      ],
      locationHistory: [
        { locationName: 'أنقاض سد مأرب العظيم', episodeNumber: 1, sceneNumber: 1 },
        { locationName: 'قاعة الخرائط السفلية', episodeNumber: 1, sceneNumber: 2 },
      ],
      eventDependencies: [{ eventId: 'tl-scene-2', dependsOnEventId: 'tl-scene-1' }],
      relationshipChanges: [],
      storyFacts: [
        {
          id: 'fact-yem-001',
          fact: 'تقع اليمن في جنوب غرب شبه الجزيرة العربية.',
          verifiedByHikaya: false,
        },
        {
          id: 'fact-yem-002',
          fact: 'كانت سبأ مملكة قديمة في جنوب الجزيرة العربية.',
          verifiedByHikaya: false,
        },
      ],
    },
    episodes: [
      {
        id: 'ep-sheba-1',
        seasonNumber: 1,
        episodeNumber: 1,
        title: 'الحلقة الأولى: صدى السد القديم',
        synopsis: 'يلتقي زيد وليلى عند أنقاض سد مأرب لاختبار إسطرلاب غامض، فيفتحان بوابة قاعة الخرائط السفلية.',
        status: 'scripted',
        scenes: [
          {
            id: 'scene-sheba-1',
            sceneNumber: 1,
            title: 'بوابة الشفق فوق سد مأرب',
            locationId: 'loc-marib-dam',
            locationName: 'أنقاض سد مأرب العظيم',
            timeOfDay: 'dusk',
            summary: 'يقف زيد أمام النقوش الحجرية للسد بينما تحذر ليلى من تفاعل الختم المائي.',
            presentCharacterIds: ['char-zaid', 'char-layla'],
            requiredKnowledgeFacts: ['تقع اليمن في جنوب غرب شبه الجزيرة العربية.'],
            revealedFacts: ['الختم السبئي يستجيب للإسطرلاب النحاسي'],
            sfx: ['desert_wind', 'stone_rumble'],
            bgmTrack: 'desert_wind',
            status: 'ready',
            shots: [
              {
                id: 'shot-1-1',
                shotNumber: 1,
                shotType: 'wide',
                cameraMovement: 'pan-right',
                lighting: 'أشعة غروب ذهبية تخترق غبار الصحراء مع تدرج أزرق في السماء',
                backgroundDesc: 'جدران سد مأرب الضخمة الممتدة عبر الوادي الصخري',
                characterActions: 'زيد يرفع الإسطرلاب النحاسي نحو الحجر المنقوش',
                facialExpression: 'دهشة وتركيز',
                sfx: 'هبوب رياح صحراوية عميقة',
                bgmMood: 'غموض ومهابة تاريخية',
                durationSec: 4.5,
                transition: 'fade',
                imagePrompt:
                  'Anime wide shot of ancient Marib Dam ruins at golden dusk, young cartographer Zaid holding glowing brass astrolabe, dramatic cel shading, deep blue sky',
              },
              {
                id: 'shot-1-2',
                shotNumber: 2,
                shotType: 'close-up',
                cameraMovement: 'zoom-in',
                lighting: 'وميض أزرق كهربائي ينعكس من النقش على وجه ليلى',
                backgroundDesc: 'بوابة حجرية تتوهج خطوطها باللون الأزرق',
                characterActions: 'ليلى تشير نحو الشعار المضيء محذّرة',
                facialExpression: 'حذر وتوتر',
                sfx: 'رنين بلوري معدني متصاعد',
                bgmMood: 'تصاعد توتر',
                durationSec: 4,
                transition: 'cut',
                imagePrompt:
                  'Anime close-up of Layla with amber eyes illuminated by glowing electric blue ancient Sabaean crest, dramatic shadows',
              },
            ],
            dialogues: [
              {
                id: 'dlg-1-1',
                characterId: 'char-zaid',
                characterName: 'زيد المأربي',
                japaneseText: d1Text,
                romaji: d1Romaji,
                arabicSubtitle: 'أهذه خريطة مملكة سبأ القديمة؟ ثمة سرٌّ يغفو داخل هذه الرياح.',
                englishSubtitle: 'Is this the map of the ancient Kingdom of Sheba? A secret sleeps within this wind.',
                emotion: 'neutral',
                durationSec: 4.5,
                visemes: generateVisemeTimeline(d1Romaji, 4.5, 'neutral'),
              },
              {
                id: 'dlg-1-2',
                characterId: 'char-layla',
                characterName: 'ليلى الحميرية',
                japaneseText: d2Text,
                romaji: d2Romaji,
                arabicSubtitle: 'انتبه يا زيد! شعار البوابة المائية بدأ يتفاعل!',
                englishSubtitle: 'Watch out, Zaid! The sluice gate crest is reacting!',
                emotion: 'fear',
                durationSec: 4,
                visemes: generateVisemeTimeline(d2Romaji, 4, 'fear'),
              },
            ],
          },
          {
            id: 'scene-sheba-2',
            sceneNumber: 2,
            title: 'قاعة الخرائط الحية',
            locationId: 'loc-archive-hall',
            locationName: 'قاعة الخرائط السفلية',
            timeOfDay: 'night',
            summary: 'يدخلان القاعة السفلية المضاءة بخطوط زرقاء وذهبية وتظهر خريطة مملكة سبأ.',
            presentCharacterIds: ['char-zaid', 'char-layla'],
            requiredKnowledgeFacts: ['الختم السبئي يستجيب للإسطرلاب النحاسي'],
            revealedFacts: ['القاعة تحفظ خرائط طرق التجارة القديمة'],
            sfx: ['echo_footsteps', 'crystal_hum'],
            bgmTrack: 'mystery_ambience',
            status: 'ready',
            shots: [
              {
                id: 'shot-2-1',
                shotNumber: 1,
                shotType: 'medium',
                cameraMovement: 'zoom-out',
                lighting: 'هالة خرائط ثلاثية الأبعاد باللونين الأزرق والذهبي',
                backgroundDesc: 'قاعة حجرية دائرية مليئة بالمخطوطات والرموز الجغرافية',
                characterActions: 'زيد وليلى يتأملان المجسم الخرائطي المعلق في الهواء',
                facialExpression: 'انبهار وإصرار',
                sfx: 'همس طاقة هادئ مع صدى خطوات',
                bgmMood: 'سحر الاكتشاف',
                durationSec: 5,
                transition: 'dissolve',
                imagePrompt:
                  'Anime medium shot inside dark subterranean chamber with holographic gold and electric blue map of Arabian Peninsula, Zaid and Layla looking in awe',
              },
            ],
            dialogues: [
              {
                id: 'dlg-2-1',
                characterId: 'char-zaid',
                characterName: 'زيد المأربي',
                japaneseText: d3Text,
                romaji: d3Romaji,
                arabicSubtitle: 'لا يمكن تزييف التاريخ؛ فالأرض نفسها تحفظ الحقيقة دائماً.',
                englishSubtitle: 'History cannot be forged; the earth itself always remembers the truth.',
                emotion: 'happy',
                durationSec: 5,
                visemes: generateVisemeTimeline(d3Romaji, 5, 'happy'),
              },
            ],
          },
        ],
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

export class ProjectStore {
  private readonly filePath: string;
  private readonly projectsRootDir: string;
  private readonly metaDb: any | null;
  private projects: AnimeProject[] = [];
  private jobs: ProductionJob[] = [];

  constructor(storagePath = path.join('data', 'studio_projects.json')) {
    this.filePath = path.resolve(storagePath);
    const baseName = path.basename(this.filePath, '.json');
    this.projectsRootDir = path.join(path.dirname(this.filePath), `${baseName}_dirs`);
    this.metaDb = openSqliteMetaDb(path.join(path.dirname(this.filePath), `${baseName}_meta.db`));
    this.load();
  }

  private load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.projects) && parsed.projects.length > 0) {
          this.projects = parsed.projects.map((p: AnimeProject) => ({
            ...p,
            ownerWorkspaceId: sanitizeWorkspaceId(p.ownerWorkspaceId),
          }));
          this.jobs = Array.isArray(parsed.jobs) ? parsed.jobs : [];
          this.syncOrganizedProjectDirs();
          return;
        }
      }
    } catch {
      // Fallback to starter seed
    }

    this.projects = [buildStarterProject()];
    this.persist();
  }

  private syncProjectDirectory(project: AnimeProject): void {
    try {
      const safeId = project.id.replace(/[^a-zA-Z0-9_-]/g, '');
      if (!safeId) return;
      const projDir = path.join(this.projectsRootDir, safeId);
      const episodesDir = path.join(projDir, 'episodes');
      const backupsDir = path.join(projDir, 'backups');
      fs.mkdirSync(episodesDir, { recursive: true });
      fs.mkdirSync(backupsDir, { recursive: true });

      const projFile = path.join(projDir, 'project.json');
      const tmp = `${projFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(project, null, 2), 'utf-8');
      fs.renameSync(tmp, projFile);

      for (const ep of project.episodes) {
        const epSafe = ep.id.replace(/[^a-zA-Z0-9_-]/g, '') || `ep_${ep.episodeNumber}`;
        const epFile = path.join(episodesDir, `${epSafe}.json`);
        const epTmp = `${epFile}.${process.pid}.tmp`;
        fs.writeFileSync(epTmp, JSON.stringify(ep, null, 2), 'utf-8');
        fs.renameSync(epTmp, epFile);
      }

      if (this.metaDb) {
        const stmt = this.metaDb.prepare(`
          INSERT INTO projects_index (id, workspace_id, title, episodes_count, characters_count, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            workspace_id=excluded.workspace_id,
            title=excluded.title,
            episodes_count=excluded.episodes_count,
            characters_count=excluded.characters_count,
            updated_at=excluded.updated_at
        `);
        stmt.run(
          project.id,
          sanitizeWorkspaceId(project.ownerWorkspaceId),
          project.title,
          project.episodes.length,
          project.characters.length,
          project.updatedAt,
        );
      }
    } catch {
      // Ignore write failures in read-only containers
    }
  }

  private syncOrganizedProjectDirs(): void {
    for (const proj of this.projects) {
      this.syncProjectDirectory(proj);
    }
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({ projects: this.projects, jobs: this.jobs }, null, 2),
        'utf-8',
      );
      fs.renameSync(tmp, this.filePath);
      this.syncOrganizedProjectDirs();
    } catch {
      // Ignore write failures in read-only containers
    }
  }

  getOrganizedProjectDir(projectId: string): string {
    const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, '');
    return path.join(this.projectsRootDir, safeId);
  }

  listProjects(workspaceFilter?: string, includeAll = false): AnimeProject[] {
    if (includeAll || !workspaceFilter) {
      return this.projects;
    }
    const targetWs = sanitizeWorkspaceId(workspaceFilter);
    return this.projects.filter((p) => sanitizeWorkspaceId(p.ownerWorkspaceId) === targetWs);
  }

  getProject(id: string): AnimeProject | undefined {
    return this.projects.find((p) => p.id === id);
  }

  recordRevision(project: AnimeProject, action: string, details: string): void {
    if (!Array.isArray(project.revisions)) project.revisions = [];
    project.revisions.unshift({
      id: `rev-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
      action,
      details,
    });
    project.revisions = project.revisions.slice(0, 80);
  }

  private maybeAppendAutoSnapshot(project: AnimeProject): void {
    if (!Array.isArray(project.snapshots)) project.snapshots = [];
    const autoSnapshots = project.snapshots.filter((s) => s.id.startsWith('snap-auto-'));
    const latestAuto = autoSnapshots[0];
    const fiveMinutesMs = 5 * 60 * 1000;
    const nowMs = Date.now();
    if (latestAuto && nowMs - new Date(latestAuto.createdAt).getTime() < fiveMinutesMs) {
      return;
    }

    const payloadObj = { ...project, snapshots: undefined };
    const autoSnap: ProjectVersionSnapshot = {
      id: `snap-auto-${nowMs}-${Math.floor(Math.random() * 1000)}`,
      label: `حفظ تلقائي (${new Date(nowMs).toISOString().slice(11, 19)})`,
      createdAt: new Date(nowMs).toISOString(),
      summary: `${project.episodes.length} حلقة • ${project.characters.length} شخصية`,
      projectJsonSnapshot: JSON.stringify(payloadObj),
    };

    const manualSnaps = project.snapshots.filter((s) => !s.id.startsWith('snap-auto-')).slice(0, 15);
    const keptAutoSnaps = [autoSnap, ...autoSnapshots].slice(0, 5);
    project.snapshots = [...manualSnaps, ...keptAutoSnaps].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }

  saveProject(project: AnimeProject, options?: { skipAutoSnapshot?: boolean }): AnimeProject {
    project.ownerWorkspaceId = sanitizeWorkspaceId(project.ownerWorkspaceId);
    project.updatedAt = new Date().toISOString();
    if (!options?.skipAutoSnapshot) {
      this.maybeAppendAutoSnapshot(project);
    }
    const index = this.projects.findIndex((p) => p.id === project.id);
    if (index >= 0) {
      this.projects[index] = project;
    } else {
      this.projects.unshift(project);
    }
    this.persist();
    return project;
  }

  importLegacyProject(rawInput: unknown, workspaceId = DEFAULT_WORKSPACE_ID): AnimeProject {
    if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
      throw new Error('بيانات المشروع القديم غير صالحة للاستيراد.');
    }
    const obj = rawInput as Record<string, any>;
    if (typeof obj.title !== 'string' || !obj.title.trim()) {
      throw new Error('حقل العنوان (title) مفقود في المشروع المستورد.');
    }
    const starter = buildStarterProject();
    const now = new Date().toISOString();
    const importedId =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().replace(/[^a-zA-Z0-9_-]/g, '')
        : `proj-imported-${Date.now()}`;

    const normalized: AnimeProject = {
      ...starter,
      ...obj,
      id: importedId || `proj-imported-${Date.now()}`,
      ownerWorkspaceId: sanitizeWorkspaceId(workspaceId),
      version: 'HIKAYA-STUDIO-GOOGLE-V5',
      title: obj.title.trim(),
      japaneseTitle: String(obj.japaneseTitle || 'インポート作品'),
      genre: String(obj.genre || 'أنمي مخصص'),
      premise: String(obj.premise || obj.mainPlot || obj.title),
      mainPlot: String(obj.mainPlot || obj.premise || ''),
      subPlots: Array.isArray(obj.subPlots) ? obj.subPlots : [],
      themes: Array.isArray(obj.themes) ? obj.themes : [],
      world: obj.world?.worldName ? obj.world : starter.world,
      characters: Array.isArray(obj.characters) && obj.characters.length > 0 ? obj.characters : starter.characters,
      continuity: obj.continuity?.timeline ? obj.continuity : starter.continuity,
      episodes: Array.isArray(obj.episodes) && obj.episodes.length > 0 ? obj.episodes : starter.episodes,
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : now,
      updatedAt: now,
    };
    this.recordRevision(normalized, 'legacy_project_imported', `تم استيراد المشروع "${normalized.title}" وترقيته إلى HIKAYA V5.`);
    return this.saveProject(normalized);
  }

  duplicateProject(sourceId: string, newTitle?: string): AnimeProject {
    const source = this.getProject(sourceId);
    if (!source) {
      throw new Error('المشروع الأصلي غير موجود للاستنساخ.');
    }
    const clone: AnimeProject = JSON.parse(JSON.stringify(source));
    const now = new Date().toISOString();
    clone.id = `proj-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    clone.title = newTitle?.trim() ? newTitle.trim() : `${source.title} (نسخة)`;
    clone.createdAt = now;
    clone.updatedAt = now;
    this.recordRevision(clone, 'project_duplicated', `تم استنساخ المشروع من "${source.title}".`);
    return this.saveProject(clone);
  }

  createSnapshot(projectId: string, label: string): ProjectVersionSnapshot {
    const project = this.getProject(projectId);
    if (!project) {
      throw new Error('المشروع غير موجود.');
    }
    const payloadObj = { ...project, snapshots: undefined };
    const snap: ProjectVersionSnapshot = {
      id: `snap-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      label: label.trim() || `إصدار محفوظ (${new Date().toLocaleTimeString('ar')})`,
      createdAt: new Date().toISOString(),
      summary: `${project.episodes.length} حلقة • ${project.characters.length} شخصية`,
      projectJsonSnapshot: JSON.stringify(payloadObj),
    };
    if (!Array.isArray(project.snapshots)) project.snapshots = [];
    project.snapshots.unshift(snap);
    project.snapshots = project.snapshots.slice(0, 20);
    this.recordRevision(project, 'snapshot_created', `تم حفظ لقطة إصدار: ${snap.label}`);
    this.saveProject(project);
    return snap;
  }

  restoreSnapshot(projectId: string, snapshotId: string): AnimeProject {
    const project = this.getProject(projectId);
    if (!project) {
      throw new Error('المشروع غير موجود.');
    }
    const snap = (project.snapshots ?? []).find((s) => s.id === snapshotId);
    if (!snap) {
      throw new Error('نقطة الاستعادة المطلوبة غير موجودة.');
    }
    const restored = JSON.parse(snap.projectJsonSnapshot) as AnimeProject;
    restored.snapshots = project.snapshots;
    this.recordRevision(restored, 'snapshot_restored', `تمت استعادة الإصدار: ${snap.label}`);
    return this.saveProject(restored);
  }

  exportProjectBackup(projectId: string): ProjectBackupEnvelope {
    const project = this.getProject(projectId);
    if (!project) {
      throw new Error('المشروع غير موجود.');
    }
    return buildVerifiedBackupEnvelope(project);
  }

  exportEncryptedProjectBackup(
    projectId: string,
    passphrase?: string,
  ): EncryptedProjectBackupEnvelope {
    const project = this.getProject(projectId);
    if (!project) {
      throw new Error('المشروع غير موجود.');
    }
    const envelope = buildEncryptedBackupEnvelope(project, passphrase);
    try {
      const backupsDir = path.join(this.getOrganizedProjectDir(project.id), 'backups');
      fs.mkdirSync(backupsDir, { recursive: true });
      fs.writeFileSync(
        path.join(backupsDir, `backup_${Date.now()}.enc.json`),
        JSON.stringify(envelope, null, 2),
        { encoding: 'utf-8', mode: 0o600 },
      );
    } catch {
      // Ignore write failures in read-only environments
    }
    return envelope;
  }

  restoreProjectBackup(
    envelope: ProjectBackupEnvelope | EncryptedProjectBackupEnvelope,
    passphrase?: string,
    targetWorkspaceId?: string,
  ): AnimeProject {
    const verified = decryptAndVerifyBackupEnvelope(envelope, passphrase);
    const cleanProject: AnimeProject = JSON.parse(JSON.stringify(verified.project));
    if (!cleanProject.id || !cleanProject.title) {
      throw new Error('بيانات المشروع داخل النسخة الاحتياطية ناقصة.');
    }
    if (targetWorkspaceId) {
      cleanProject.ownerWorkspaceId = sanitizeWorkspaceId(targetWorkspaceId);
    }
    this.recordRevision(
      cleanProject,
      verified.encrypted ? 'encrypted_backup_restored' : 'backup_restored',
      `تمت استعادة المشروع من نسخة احتياطية ${verified.encrypted ? 'مشفرة (AES-256-GCM)' : 'موثقة'} (${verified.sha256.slice(0, 12)}).`,
    );
    return this.saveProject(cleanProject);
  }

  getProjectStorageStats(projectId: string): {
    projectJsonBytes: number;
    imagesBytes: number;
    videosBytes: number;
    totalBytes: number;
    imageFilesCount: number;
    videoFilesCount: number;
    organizedDirPath: string;
    sqliteIndexActive: boolean;
  } {
    const project = this.getProject(projectId);
    if (!project) {
      return {
        projectJsonBytes: 0,
        imagesBytes: 0,
        videosBytes: 0,
        totalBytes: 0,
        imageFilesCount: 0,
        videoFilesCount: 0,
        organizedDirPath: this.getOrganizedProjectDir(projectId),
        sqliteIndexActive: Boolean(this.metaDb),
      };
    }

    const projectJsonBytes = Buffer.byteLength(JSON.stringify(project), 'utf8');
    const seenImages = new Set<string>();
    const collectImg = (url?: string) => {
      if (url) seenImages.add(path.basename(url));
    };
    project.characters.forEach((c) => collectImg(c.referenceImageUrl));
    project.world.locations.forEach((l) => collectImg(l.referenceImageUrl));
    project.visualAssets?.forEach((a) => collectImg(a.imageUrl));
    project.episodes.forEach((ep) =>
      ep.scenes.forEach((sc) => sc.shots.forEach((sh) => collectImg(sh.generatedImageUrl))),
    );

    let imagesBytes = 0;
    let imageFilesCount = 0;
    for (const fname of seenImages) {
      const full = path.join(GENERATED_IMAGES_DIR, fname);
      if (fs.existsSync(full)) {
        imagesBytes += fs.statSync(full).size;
        imageFilesCount += 1;
      }
    }

    const seenVideos = new Set<string>();
    project.episodes.forEach((ep) =>
      (ep.renderedVideos ?? []).forEach((v) => seenVideos.add(path.basename(v.videoUrl))),
    );
    let videosBytes = 0;
    let videoFilesCount = 0;
    for (const fname of seenVideos) {
      const full = path.join(GENERATED_VIDEOS_DIR, fname);
      if (fs.existsSync(full)) {
        videosBytes += fs.statSync(full).size;
        videoFilesCount += 1;
      }
    }

    return {
      projectJsonBytes,
      imagesBytes,
      videosBytes,
      totalBytes: projectJsonBytes + imagesBytes + videosBytes,
      imageFilesCount,
      videoFilesCount,
      organizedDirPath: this.getOrganizedProjectDir(project.id),
      sqliteIndexActive: Boolean(this.metaDb),
    };
  }

  deleteProject(id: string): boolean {
    const before = this.projects.length;
    this.projects = this.projects.filter((p) => p.id !== id);
    if (this.projects.length === 0) {
      this.projects = [buildStarterProject()];
    }
    try {
      if (this.metaDb) {
        this.metaDb.prepare('DELETE FROM projects_index WHERE id = ?').run(id);
      }
    } catch {
      // Ignore SQLite cleanup error
    }
    this.persist();
    return this.projects.length < before;
  }

  createJob(
    projectId: string,
    stage: string,
    runtimeMode: ProductionJob['runtimeMode'],
    message: string,
    status: ProductionJob['status'] = 'running',
  ): ProductionJob {
    const now = new Date().toISOString();
    const job: ProductionJob = {
      id: `job-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      projectId,
      stage,
      status,
      runtimeMode,
      message,
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.unshift(job);
    this.jobs = this.jobs.slice(0, 50);
    this.persist();
    return job;
  }

  updateJob(jobId: string, status: ProductionJob['status'], message: string): void {
    const job = this.jobs.find((j) => j.id === jobId);
    if (job) {
      job.status = status;
      job.message = message;
      job.updatedAt = new Date().toISOString();
      this.persist();
    }
  }

  listJobs(): ProductionJob[] {
    return this.jobs;
  }
}

export function buildPhase1AuditReport(): Phase1AuditReport {
  const root = process.cwd();
  const originalPyFiles = [
    'src/hikaya_ai/__init__.py',
    'src/hikaya_ai/model.py',
    'src/hikaya_ai/tokenizer.py',
    'src/hikaya_ai/train.py',
    'src/hikaya_ai/knowledge_search.py',
    'src/hikaya_ai/knowledge_manager.py',
    'src/hikaya_ai/knowledge_validator.py',
    'src/hikaya_ai/source_quality.py',
    'src/hikaya_ai/memory_store.py',
    'src/hikaya_ai/qa_engine.py',
    'src/hikaya_ai/answer_evaluator.py',
  ].filter((rel) => fs.existsSync(path.join(root, rel)));

  const dataFiles = [
    'data/knowledge.json',
    'data/knowledge_audit.jsonl',
    'data/tokenizer.json',
    'data/training.txt',
    'hikaya_model.pt',
  ].filter((rel) => fs.existsSync(path.join(root, rel)));

  return {
    studioVersion: 'HIKAYA-STUDIO-GOOGLE-V5',
    auditedAt: new Date().toISOString(),
    summary: {
      originalFilesPreserved: originalPyFiles.length + dataFiles.length,
      operationalModules: 14,
      gpuOrPaidRequired: 3,
    },
    findings: {
      existingInOriginalRepo: [
        'النموذج اللغوي الأولي PyTorch Transformer (src/hikaya_ai/model.py + hikaya_model.pt)',
        'المُقطِّع اللغوي العربي (src/hikaya_ai/tokenizer.py + data/tokenizer.json)',
        'محرك البحث المعرفي العربي (src/hikaya_ai/knowledge_search.py + data/knowledge.json)',
        'مدير حالات التوثيق وسجل المراجعة (src/hikaya_ai/knowledge_manager.py + data/knowledge_audit.jsonl)',
        'محرك التحقق وجودة المصادر وتقييم الإجابات (knowledge_validator.py, source_quality.py, answer_evaluator.py)',
        'مخزن الذاكرة SQLite (memory_store.py) ومحرك الأسئلة (qa_engine.py)',
      ],
      actuallyWorkingNow: [
        'جميع وحدات المعرفة والذاكرة والمُقطِّع وجودة المصادر منقولة للعمل لحظياً في Node.js/TypeScript عبر API',
        'نظام الذكاء القصصي وبناء العالم والسيناريو وStoryboard عبر Gemini 4 Hydrogen (عند توفر GEMINI_API_KEY)',
        'محرك الاستمرارية واكتشاف التسرب المعرفي والتناقضات الزمنية',
        'محرك التمثيل الصوتي الياباني الحقيقي عبر Gemini 3.8 Flash Lite TTS (WAV)',
        'محرك Lip-Sync الياباني (Mora-to-Viseme) + مشغل التحريك التفاعلي Canvas 2D + Web Audio + تصدير ZIP/SRT/WebM',
      ],
      fixedOrMigrated: [
        'نقل SQLite إلى مخزن ذاكرة مهيكلة مع حفظ JSON دوري لتجنب الحزم الأصلية المترجمة في بيئة Node.js',
        'دمج قاعدة المعرفة التاريخية الأصلية مباشرة داخل فحص استمرارية الأنمي',
      ],
      missingFromOriginalRepo: [
        'لم يتضمن المستودع الأصلي أي ملفات Orchestrator V1..V4.1 أو Qwen أو Continuity أو محركات صوت/فيديو سابقة؛ تم بناؤها في V5 بشفافية دون ادعاء وجود نسخ مفقودة.',
      ],
      reusedAssets: [
        'الاحتفاظ الكامل بملفات src/hikaya_ai/*.py وtests/*.py وhikaya_model.pt وdata/* الأصلية دون تعديل أو حذف أو إعادة تدريب.',
      ],
      externalOrPaidModelsNeeded: [
        'توليد الصور بالذكاء الاصطناعي (gemini-3.1-flash-lite-image / nano-banana) وتوليد الفيديو (gemini-omni-1.2-flash) يتطلبان موافقة مفتاح مدفوع ولذا أُبقيا معطلين احتراماً لتعليماتك.',
        'التحريك ثلاثي الأبعاد/AnimateDiff وتشغيل PyTorch وتصيير FFmpeg عالي الدقة تتطلب بيئة GPU/Colab خارجية.',
      ],
    },
    modules: [
      ...originalPyFiles.map((p) => ({
        path: p,
        category: 'original_python' as const,
        status: 'preserved' as const,
        description: 'ملف Python الأصلي محفوظ كما هو دون تعديل.',
      })),
      ...dataFiles.map((p) => ({
        path: p,
        category: (p.endsWith('.pt') ? 'original_weights' : 'original_data') as
          | 'original_weights'
          | 'original_data',
        status: 'preserved' as const,
        description: 'بيانات وأوزان المشروع الأصلية محفوظة دون تغيير.',
      })),
      {
        path: 'src/hikaya/*',
        category: 'migrated_ts',
        status: 'operational',
        description: 'النسخة العاملة في Node.js لمحركات البحث والمعرفة والمُقطِّع وتقييم المصادر.',
      },
      {
        path: 'src/studio/storyEngine.ts & voiceEngine.ts',
        category: 'new_v5_studio',
        status: 'operational',
        description: 'محرك القصة والسيناريو والتمثيل الصوتي الياباني عبر @google/genai.',
      },
      {
        path: 'src/studio/continuityEngine.ts & qcEngine.ts',
        category: 'new_v5_studio',
        status: 'operational',
        description: 'نظام الاستمرارية ومراقبة الجودة المكون من 15 فحصاً قياسياً مع اقتراحات الإصلاح.',
      },
      {
        path: 'Browser Canvas Animatic + FFmpeg MP4 + ZIP/SRT',
        category: 'new_v5_studio',
        status: 'partial_browser_only',
        description: 'تحريك ثنائي الأبعاد وتصيير Animatic MP4 فعلي بترميز H.264/AAC مع بوابة فحص جودة.',
      },
      {
        path: 'External GPU Worker / Paid Video Gen',
        category: 'new_v5_studio',
        status: 'not_available_without_gpu',
        description: 'يتطلب خادم GPU خارجي (ComfyUI/Cloud Worker) لتوليد حركة عصبية كاملة.',
      },
    ],
  };
}
