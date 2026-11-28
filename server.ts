import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { AnswerEvaluator } from './src/hikaya/answerEvaluator.ts';
import { KnowledgeManager } from './src/hikaya/knowledgeManager.ts';
import { KnowledgeSearch } from './src/hikaya/knowledgeSearch.ts';
import { validateKnowledge } from './src/hikaya/knowledgeValidator.ts';
import { HikayaMemory } from './src/hikaya/memoryStore.ts';
import { KnowledgeQA } from './src/hikaya/qaEngine.ts';
import { sourceQualityReport } from './src/hikaya/sourceQuality.ts';
import { HikayaTokenizer } from './src/hikaya/tokenizer.ts';
import {
  runUnifiedAI,
  testProvidersConnection,
  type AIProviderChoice,
  type AITaskType,
} from './src/studio/aiRouter.ts';
import { ContinuityEngine } from './src/studio/continuityEngine.ts';
import { getEnvConfig, getSafeEnvStatus } from './src/studio/envConfig.ts';
import { createProjectBundleZip } from './src/studio/exportEngine.ts';
import { isGeminiConfigured } from './src/studio/geminiClient.ts';
import { generateVisemeTimeline } from './src/studio/lipSyncEngine.ts';
import { isOpenAIConfigured } from './src/studio/openaiClient.ts';
import { buildPhase1AuditReport, ProjectStore } from './src/studio/projectStore.ts';
import { AIProviderManager } from './src/studio/providerManager.ts';
import { QualityControlEngine } from './src/studio/qcEngine.ts';
import {
  generateEpisodeWithGemini,
  generateSeriesFromPremise,
  repairSceneWithGemini,
} from './src/studio/storyEngine.ts';
import type { AnimeProject } from './src/studio/types.ts';
import { buildEpisodeSubtitlesSRT, synthesizeJapaneseDialogue } from './src/studio/voiceEngine.ts';

const envConfig = getEnvConfig();
const PORT = envConfig.port;
const HOST = envConfig.host;

const DATA_DIR = path.resolve('data');
const KNOWLEDGE_PATH = path.join(DATA_DIR, 'knowledge.json');
const AUDIT_PATH = path.join(DATA_DIR, 'knowledge_audit.jsonl');
const TOKENIZER_PATH = path.join(DATA_DIR, 'tokenizer.json');
const TRAINING_PATH = path.join(DATA_DIR, 'training.txt');

const knowledgeManager = new KnowledgeManager(KNOWLEDGE_PATH, AUDIT_PATH);
const knowledgeSearch = new KnowledgeSearch(knowledgeManager.getAllRecordsRef());
const hikayaMemory = new HikayaMemory();
const qaEngine = new KnowledgeQA(knowledgeSearch, hikayaMemory);
const answerEvaluator = new AnswerEvaluator();
const tokenizer = new HikayaTokenizer();
if (fs.existsSync(TOKENIZER_PATH)) {
  tokenizer.load(TOKENIZER_PATH);
}

const providerManager = new AIProviderManager();
const continuityEngine = new ContinuityEngine(knowledgeSearch);
const qcEngine = new QualityControlEngine(continuityEngine);
const projectStore = new ProjectStore(path.join(DATA_DIR, 'studio_projects.json'));

function getTrainingCorpusLines(): string[] {
  if (!fs.existsSync(TRAINING_PATH)) return [];
  return fs
    .readFileSync(TRAINING_PATH, 'utf-8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Health, Environment Status & Audit (never exposes secret values)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      studioVersion: 'HIKAYA-STUDIO-GOOGLE-V5',
      geminiConfigured: isGeminiConfigured(),
      openaiConfigured: isOpenAIConfigured(),
      env: getSafeEnvStatus(),
      memoryCount: hikayaMemory.count(),
      projectCount: projectStore.listProjects().length,
    });
  });

  app.get('/api/ai/status', (_req, res) => {
    res.json({
      env: getSafeEnvStatus(),
      providers: providerManager.listProviders(),
    });
  });

  app.post('/api/ai/run', async (req, res) => {
    const { provider, task, prompt, data, systemInstruction } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'يرجى إدخال النص أو الطلب المطلوب معالجته.' });
      return;
    }

    const allowedTasks = new Set(['analyze', 'write', 'rewrite', 'summarize', 'generate', 'chat']);
    const validTask: AITaskType = allowedTasks.has(task) ? task : 'chat';
    const validProvider: AIProviderChoice =
      provider === 'openai' || provider === 'gemini' || provider === 'both' ? provider : 'auto';

    const result = await runUnifiedAI({
      provider: validProvider,
      task: validTask,
      prompt: prompt.trim(),
      data,
      systemInstruction: typeof systemInstruction === 'string' ? systemInstruction : undefined,
    });

    const anyOk = result.results.some((r) => r.ok);
    const statusCode = anyOk ? 200 : result.results[0]?.statusCode ?? 503;
    res.status(statusCode).json(result);
  });

  app.post('/api/ai/openai', async (req, res) => {
    const { task, prompt, data, systemInstruction } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'يرجى إدخال النص المطلوب إرساله إلى OpenAI.' });
      return;
    }
    const allowedTasks = new Set(['analyze', 'write', 'rewrite', 'summarize', 'generate', 'chat']);
    const result = await runUnifiedAI({
      provider: 'openai',
      task: allowedTasks.has(task) ? task : 'chat',
      prompt: prompt.trim(),
      data,
      systemInstruction: typeof systemInstruction === 'string' ? systemInstruction : undefined,
    });
    const first = result.results[0];
    res.status(first?.ok ? 200 : first?.statusCode ?? 503).json(first);
  });

  app.post('/api/ai/gemini', async (req, res) => {
    const { task, prompt, data, systemInstruction } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'يرجى إدخال النص المطلوب إرساله إلى Gemini.' });
      return;
    }
    const allowedTasks = new Set(['analyze', 'write', 'rewrite', 'summarize', 'generate', 'chat']);
    const result = await runUnifiedAI({
      provider: 'gemini',
      task: allowedTasks.has(task) ? task : 'chat',
      prompt: prompt.trim(),
      data,
      systemInstruction: typeof systemInstruction === 'string' ? systemInstruction : undefined,
    });
    const first = result.results[0];
    res.status(first?.ok ? 200 : first?.statusCode ?? 503).json(first);
  });

  app.post('/api/ai/test', async (req, res) => {
    const target =
      req.body?.target === 'openai' || req.body?.target === 'gemini' ? req.body.target : 'both';
    const report = await testProvidersConnection(target);
    res.json(report);
  });

  app.get('/api/audit', (_req, res) => {
    res.json(buildPhase1AuditReport());
  });

  app.get('/api/providers', (_req, res) => {
    res.json({
      geminiConfigured: isGeminiConfigured(),
      openaiConfigured: isOpenAIConfigured(),
      env: getSafeEnvStatus(),
      providers: providerManager.listProviders(),
    });
  });

  // Original HIKAYA Knowledge & QA & Tokenizer APIs
  app.get('/api/knowledge', (req, res) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const records = knowledgeManager.listRecords(status);
      const allRecords = knowledgeManager.listRecords();
      res.json({
        records,
        auditLog: knowledgeManager.getAuditLog(),
        validation: validateKnowledge(allRecords),
        sourceQuality: sourceQualityReport(allRecords),
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'خطأ في قراءة قاعدة المعرفة.' });
    }
  });

  app.post('/api/knowledge/:id/status', (req, res) => {
    try {
      const { new_status, reviewer, note, confirm_review } = req.body ?? {};
      const result = knowledgeManager.updateStatus(
        req.params.id,
        String(new_status ?? ''),
        String(reviewer ?? ''),
        String(note ?? ''),
        Boolean(confirm_review),
      );
      knowledgeSearch.setRecords(knowledgeManager.getAllRecordsRef());
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'تعذر تحديث حالة المعلومة.' });
    }
  });

  app.post('/api/qa/ask', (req, res) => {
    const { question, top_k } = req.body ?? {};
    const answer = qaEngine.answer(String(question ?? ''), Number(top_k ?? 5));
    const evaluation = answerEvaluator.evaluate(answer);
    res.json({ answer, evaluation });
  });

  app.post('/api/qa/remember', (req, res) => {
    try {
      const { content, category, source, source_url } = req.body ?? {};
      const result = qaEngine.remember(
        String(content ?? ''),
        String(category ?? 'عام'),
        String(source ?? ''),
        String(source_url ?? ''),
      );
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'تعذر حفظ المعلومة.' });
    }
  });

  app.get('/api/memories', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const limit = Number(req.query.limit ?? 50);
    const items = q.trim() ? hikayaMemory.search(q, limit) : hikayaMemory.listAll(limit);
    res.json({ count: hikayaMemory.count(), items });
  });

  app.get('/api/tokenizer/vocab', (_req, res) => {
    res.json({
      vocabSize: Object.keys(tokenizer.tokenToId).length,
      tokenToId: tokenizer.tokenToId,
      trainingLines: getTrainingCorpusLines(),
      modelConfig: {
        vocab_size: 1000,
        embedding_dim: 128,
        num_heads: 4,
        num_layers: 2,
        max_seq_len: 256,
        weightsPreserved: fs.existsSync(path.resolve('hikaya_model.pt')),
      },
    });
  });

  app.post('/api/tokenizer/encode', (req, res) => {
    const text = String(req.body?.text ?? '');
    const tokens = tokenizer.splitText(text);
    const ids = tokenizer.encode(text);
    res.json({ tokens, ids });
  });

  app.post('/api/tokenizer/decode', (req, res) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = rawIds.map((v: unknown) => Number(v)).filter((n: number) => !Number.isNaN(n));
    res.json({ text: tokenizer.decode(ids) });
  });

  // HIKAYA AI STUDIO V5 Routes
  app.get('/api/studio/projects', (_req, res) => {
    res.json({
      projects: projectStore.listProjects(),
      jobs: projectStore.listJobs(),
    });
  });

  app.get('/api/studio/projects/:id', (req, res) => {
    const project = projectStore.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'المشروع غير موجود.' });
      return;
    }
    res.json(project);
  });

  app.post('/api/studio/projects', async (req, res) => {
    const { mode, premise, genre, title, japaneseTitle, aiProvider } = req.body ?? {};

    if (mode === 'gemini' || mode === 'openai' || mode === 'ai') {
      if (!premise || !String(premise).trim()) {
        res.status(400).json({ error: 'يرجى كتابة الفكرة الأساسية للأنمي.' });
        return;
      }

      const chosenProvider: 'auto' | 'gemini' | 'openai' =
        mode === 'openai' || aiProvider === 'openai'
          ? 'openai'
          : mode === 'gemini' || aiProvider === 'gemini'
            ? 'gemini'
            : 'auto';

      const job = projectStore.createJob(
        'pending',
        `Story Intelligence (${chosenProvider.toUpperCase()})`,
        'gemini_api',
        `توليد مشروع أنمي كامل من الفكرة: ${String(premise).slice(0, 60)}...`,
        'running',
      );

      try {
        const project = await generateSeriesFromPremise(
          String(premise).trim(),
          String(genre || 'خيال تاريخي ومغامرة'),
          title ? String(title).trim() : undefined,
          chosenProvider,
        );
        const firstEp = project.episodes[0];
        if (firstEp) {
          firstEp.qcReport = qcEngine.evaluateEpisode(project, firstEp);
        }
        projectStore.saveProject(project);
        projectStore.updateJob(job.id, 'completed', `تم إنشاء المشروع "${project.title}" بنجاح.`);
        res.status(201).json({ project, job });
      } catch (err: any) {
        projectStore.updateJob(job.id, 'failed', err?.message || 'فشل التوليد.');
        res.status(502).json({ error: err?.message || 'تعذر الاتصال بمزود الذكاء الاصطناعي.' });
      }
      return;
    }

    // Manual local project creation (zero API cost)
    const now = new Date().toISOString();
    const project: AnimeProject = {
      id: `proj-${Date.now()}`,
      version: 'HIKAYA-STUDIO-GOOGLE-V5',
      title: String(title || 'مشروع أنمي جديد').trim(),
      japaneseTitle: String(japaneseTitle || '新しい物語').trim(),
      genre: String(genre || 'دراما وتاريخ'),
      premise: String(premise || 'فكرة أولية لمسلسل أنمي جديد.'),
      mainPlot: String(premise || 'فكرة أولية لمسلسل أنمي جديد.'),
      subPlots: [],
      themes: ['التاريخ', 'الهوية'],
      world: {
        worldName: 'عالم القصة الرئيسي',
        era: 'عصر تاريخي',
        geography: 'إقليم رئيسي قيد البناء',
        history: '',
        internalRules: ['الالتزام بتسلسل الأحداث المنطقي'],
        factions: [],
        locations: [
          {
            id: 'loc-main-1',
            name: 'الساحة الرئيسية',
            type: 'موقع خارجي',
            description: 'موقع افتتاحي للأحداث',
            lightingMood: 'ضوء نهاري واضح',
            atmosphereColor: '#0F172A',
          },
        ],
      },
      characters: [
        {
          id: 'char-hero-1',
          name: 'البطل الرئيسي',
          japaneseName: '主人公',
          role: 'protagonist',
          narrativeAge: '18 سنة',
          appearance: 'ملامح حادة وقوام متوازن',
          face: 'عينان معبرتان',
          eyeColor: 'أزرق',
          hair: 'أسود قصير',
          outfit: 'زي تقليدي عملي',
          relativeHeight: '174 سم',
          voiceProfile: {
            gender: 'male',
            geminiVoiceName: 'Charon',
            tone: 'واضحة وحازمة',
            pitchStyle: 'متوسط العمق',
          },
          personality: 'شجاع ومثابر',
          backstory: '',
          skills: ['الملاحظة'],
          knownFacts: [],
          participatedEvents: [],
          evolutionNotes: [],
          relationships: [],
          referenceSheet: {
            frontPoseDesc: 'وقفة أمامية بالزي الأساسي',
            sidePoseDesc: 'منظور جانبي للرأس والزي',
            backPoseDesc: 'منظور خلفي كامل',
            expressions: ['محايد', 'غضب', 'فرح', 'حزن'],
            palette: {
              primary: '#0EA5E9',
              secondary: '#1E293B',
              hair: '#0F172A',
              eyes: '#38BDF8',
              skin: '#F2D3B9',
              accent: '#D4AF37',
            },
          },
        },
      ],
      continuity: {
        timeline: [],
        characterKnowledge: {},
        sceneHistory: [],
        locationHistory: [],
        eventDependencies: [],
        relationshipChanges: [],
        storyFacts: [],
      },
      episodes: [
        {
          id: `ep-${Date.now()}-1`,
          seasonNumber: 1,
          episodeNumber: 1,
          title: 'الحلقة الأولى: البداية',
          synopsis: String(premise || 'افتتاحية المسلسل.'),
          status: 'planning',
          scenes: [
            {
              id: `scene-${Date.now()}-1`,
              sceneNumber: 1,
              title: 'المشهد الافتتاحي',
              locationId: 'loc-main-1',
              locationName: 'الساحة الرئيسية',
              timeOfDay: 'day',
              summary: 'تقديم البطل والمكان الافتتاحي.',
              presentCharacterIds: ['char-hero-1'],
              requiredKnowledgeFacts: [],
              revealedFacts: [],
              sfx: ['ambient_wind'],
              bgmTrack: 'calm_koto',
              status: 'draft',
              shots: [
                {
                  id: `shot-${Date.now()}-1`,
                  shotNumber: 1,
                  shotType: 'wide',
                  cameraMovement: 'pan-right',
                  lighting: 'إضاءة صباحية صافية',
                  backgroundDesc: 'ساحة تاريخية واسعة',
                  characterActions: 'وقفة تأملية للبطل',
                  facialExpression: 'محايد',
                  sfx: 'نسيم خفيف',
                  bgmMood: 'بداية هادئة',
                  durationSec: 4,
                  transition: 'fade',
                  imagePrompt: 'Anime wide establishing shot, peaceful morning square',
                },
              ],
              dialogues: [
                {
                  id: `dlg-${Date.now()}-1`,
                  characterId: 'char-hero-1',
                  characterName: 'البطل الرئيسي',
                  japaneseText: '今日から新しい旅が始まる。',
                  romaji: 'Kyou kara atarashii tabi ga hajimaru.',
                  arabicSubtitle: 'من اليوم تبدأ رحلتنا الجديدة.',
                  englishSubtitle: 'A new journey begins today.',
                  emotion: 'neutral',
                  durationSec: 3.5,
                  visemes: generateVisemeTimeline(
                    'Kyou kara atarashii tabi ga hajimaru.',
                    3.5,
                    'neutral',
                  ),
                },
              ],
            },
          ],
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    projectStore.saveProject(project);
    projectStore.createJob(
      project.id,
      'Project Creation (Local)',
      'local',
      `تم إنشاء مشروع "${project.title}" محلياً.`,
      'completed',
    );
    res.status(201).json({ project });
  });

  app.put('/api/studio/projects/:id', (req, res) => {
    const existing = projectStore.getProject(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'المشروع غير موجود.' });
      return;
    }

    const updated = req.body as AnimeProject;
    if (!updated || updated.id !== existing.id) {
      res.status(400).json({ error: 'بيانات المشروع غير متطابقة.' });
      return;
    }

    const saved = projectStore.saveProject(updated);
    res.json(saved);
  });

  app.delete('/api/studio/projects/:id', (req, res) => {
    const ok = projectStore.deleteProject(req.params.id);
    res.json({ deleted: ok });
  });

  app.post('/api/studio/projects/:id/episodes/generate', async (req, res) => {
    const project = projectStore.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'المشروع غير موجود.' });
      return;
    }

    const episodePrompt = String(req.body?.prompt ?? '').trim();
    if (!episodePrompt) {
      res.status(400).json({ error: 'يرجى إدخال ملخص الحلقة المطلوب توليدها.' });
      return;
    }

    const aiProvider: 'auto' | 'gemini' | 'openai' =
      req.body?.aiProvider === 'openai'
        ? 'openai'
        : req.body?.aiProvider === 'gemini'
          ? 'gemini'
          : 'auto';

    const nextNumber =
      project.episodes.reduce((max, ep) => Math.max(max, ep.episodeNumber), 0) + 1;

    const job = projectStore.createJob(
      project.id,
      `Episode ${nextNumber} Screenplay (${aiProvider.toUpperCase()})`,
      'gemini_api',
      `توليد سيناريو وStoryboard الحلقة ${nextNumber}`,
      'running',
    );

    try {
      const episode = await generateEpisodeWithGemini(
        project,
        nextNumber,
        episodePrompt,
        aiProvider,
      );
      continuityEngine.syncContinuityFromEpisode(project, episode);
      episode.qcReport = qcEngine.evaluateEpisode(project, episode);
      project.episodes.push(episode);
      projectStore.saveProject(project);
      projectStore.updateJob(job.id, 'completed', `تم توليد الحلقة ${nextNumber}: ${episode.title}`);
      res.status(201).json({ episode, project });
    } catch (err: any) {
      projectStore.updateJob(job.id, 'failed', err?.message || 'فشل توليد الحلقة.');
      res.status(502).json({ error: err?.message || 'تعذر توليد الحلقة عبر مزود الذكاء الاصطناعي.' });
    }
  });

  app.post('/api/studio/projects/:id/episodes/:epId/scenes/:sceneId/repair', async (req, res) => {
    const project = projectStore.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'المشروع غير موجود.' });
      return;
    }
    const episode = project.episodes.find((ep) => ep.id === req.params.epId);
    if (!episode) {
      res.status(404).json({ error: 'الحلقة غير موجودة.' });
      return;
    }
    const sceneIdx = episode.scenes.findIndex((s) => s.id === req.params.sceneId);
    if (sceneIdx < 0) {
      res.status(404).json({ error: 'المشهد غير موجود.' });
      return;
    }

    const aiProvider: 'auto' | 'gemini' | 'openai' =
      req.body?.aiProvider === 'openai'
        ? 'openai'
        : req.body?.aiProvider === 'gemini'
          ? 'gemini'
          : 'auto';
    const instruction = String(req.body?.instruction || 'إصلاح أخطاء الاستمرارية وجودة الإخراج.');
    const job = projectStore.createJob(
      project.id,
      `Selective Scene Repair (${aiProvider.toUpperCase()})`,
      'gemini_api',
      `إعادة إنتاج المشهد ${episode.scenes[sceneIdx].sceneNumber} فقط`,
      'running',
    );

    try {
      const repaired = await repairSceneWithGemini(
        project,
        episode,
        episode.scenes[sceneIdx],
        instruction,
        aiProvider,
      );
      episode.scenes[sceneIdx] = repaired;
      episode.qcReport = qcEngine.evaluateEpisode(project, episode);
      projectStore.saveProject(project);
      projectStore.updateJob(job.id, 'completed', `تم إصلاح المشهد ${repaired.sceneNumber} بنجاح.`);
      res.json({ scene: repaired, episode, project });
    } catch (err: any) {
      projectStore.updateJob(job.id, 'failed', err?.message || 'فشل إصلاح المشهد.');
      res.status(502).json({ error: err?.message || 'تعذر إصلاح المشهد عبر مزود الذكاء الاصطناعي.' });
    }
  });

  app.post('/api/studio/projects/:id/episodes/:epId/continuity', (req, res) => {
    const project = projectStore.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'المشروع غير موجود.' });
      return;
    }
    const episode = project.episodes.find((ep) => ep.id === req.params.epId);
    if (!episode) {
      res.status(404).json({ error: 'الحلقة غير موجودة.' });
      return;
    }

    continuityEngine.syncContinuityFromEpisode(project, episode);
    const issues = continuityEngine.auditEpisode(project, episode);
    projectStore.saveProject(project);
    res.json({ issues, continuity: project.continuity });
  });

  app.post('/api/studio/projects/:id/episodes/:epId/qc', (req, res) => {
    const project = projectStore.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'المشروع غير موجود.' });
      return;
    }
    const episode = project.episodes.find((ep) => ep.id === req.params.epId);
    if (!episode) {
      res.status(404).json({ error: 'الحلقة غير موجودة.' });
      return;
    }

    const report = qcEngine.evaluateEpisode(project, episode);
    episode.qcReport = report;
    if (report.approved) {
      episode.status = 'qc_passed';
    }
    projectStore.saveProject(project);
    projectStore.createJob(
      project.id,
      'Quality Control Audit',
      'local',
      `فحص الجودة للحلقة ${episode.episodeNumber}: النتيجة ${report.overallScore}%`,
      'completed',
    );
    res.json({ report, episode });
  });

  app.post('/api/studio/projects/:id/episodes/:epId/tts', async (req, res) => {
    const project = projectStore.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'المشروع غير موجود.' });
      return;
    }
    const episode = project.episodes.find((ep) => ep.id === req.params.epId);
    if (!episode) {
      res.status(404).json({ error: 'الحلقة غير موجودة.' });
      return;
    }

    const { sceneId, dialogueId } = req.body ?? {};
    const scene = episode.scenes.find((s) => s.id === sceneId);
    const dialogue = scene?.dialogues.find((d) => d.id === dialogueId);
    if (!scene || !dialogue) {
      res.status(404).json({ error: 'سطر الحوار غير موجود.' });
      return;
    }

    const character = project.characters.find((c) => c.id === dialogue.characterId);
    const voiceName = character?.voiceProfile.geminiVoiceName ?? 'Charon';

    const job = projectStore.createJob(
      project.id,
      'Japanese Voice TTS (Gemini 3.8)',
      'gemini_api',
      `توليد صوت ياباني للشخصية ${dialogue.characterName}`,
      'running',
    );

    try {
      const tts = await synthesizeJapaneseDialogue(
        dialogue.japaneseText,
        voiceName,
        dialogue.emotion,
      );
      dialogue.audioBase64 = tts.audioBase64;
      dialogue.audioMimeType = tts.mimeType;
      dialogue.visemes = generateVisemeTimeline(
        dialogue.romaji || dialogue.japaneseText,
        dialogue.durationSec,
        dialogue.emotion,
      );
      projectStore.saveProject(project);
      projectStore.updateJob(job.id, 'completed', `تم توليد صوت WAV ياباني (${voiceName}).`);
      res.json({
        dialogueId: dialogue.id,
        audioBase64: tts.audioBase64,
        mimeType: tts.mimeType,
        visemes: dialogue.visemes,
      });
    } catch (err: any) {
      projectStore.updateJob(job.id, 'failed', err?.message || 'فشل توليد الصوت.');
      res.status(502).json({ error: err?.message || 'تعذر توليد الصوت عبر Gemini TTS.' });
    }
  });

  app.post('/api/studio/lipsync', (req, res) => {
    const { text, durationSec, emotion } = req.body ?? {};
    const visemes = generateVisemeTimeline(
      String(text ?? ''),
      Number(durationSec ?? 3),
      String(emotion ?? 'neutral'),
    );
    res.json({ visemes });
  });

  app.get('/api/studio/projects/:id/episodes/:epId/srt/:lang', (req, res) => {
    const project = projectStore.getProject(req.params.id);
    const episode = project?.episodes.find((ep) => ep.id === req.params.epId);
    if (!project || !episode) {
      res.status(404).json({ error: 'الحلقة غير موجودة.' });
      return;
    }
    const lang = req.params.lang === 'en' ? 'en' : req.params.lang === 'ja' ? 'ja' : 'ar';
    const srt = buildEpisodeSubtitlesSRT(episode, lang);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="hikaya_S${episode.seasonNumber}E${episode.episodeNumber}_${lang}.srt"`,
    );
    res.send(srt);
  });

  app.get('/api/studio/projects/:id/export/zip', async (req, res) => {
    const project = projectStore.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'المشروع غير موجود.' });
      return;
    }
    const zipBuffer = await createProjectBundleZip(project);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="hikaya_${project.id}.zip"`);
    res.send(zipBuffer);
  });

  app.get('/api/studio/jobs', (_req, res) => {
    res.json({ jobs: projectStore.listJobs() });
  });

  // Stub for PyTorch training route (preserved Python model untouched)
  app.post('/api/model/train', (_req, res) => {
    res.status(501).json({
      error: 'النموذج اللغوي الأصلي (hikaya_model.pt) محفوظ كما هو؛ تدريب PyTorch غير مفعّل في بيئة Node.js بدون GPU.',
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve('dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`HIKAYA AI STUDIO (HIKAYA-STUDIO-GOOGLE-V5) listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start HIKAYA AI STUDIO server:', err);
  process.exit(1);
});
