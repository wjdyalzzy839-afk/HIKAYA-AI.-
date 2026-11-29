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
  resumePausedTask,
  runMultiProviderWithFailover,
  testProviderConnection,
  type AIProviderChoice,
  type AITaskType,
} from './src/studio/aiRouter.ts';
import { reviewProjectArtDirection } from './src/studio/artDirector.ts';
import { ContinuityEngine } from './src/studio/continuityEngine.ts';
import { getEnvConfig, getSafeEnvStatus, validateProductionVaultKey } from './src/studio/envConfig.ts';
import { buildExportManifest, createProjectBundleZip } from './src/studio/exportEngine.ts';
import { isGeminiConfigured } from './src/studio/geminiClient.ts';
import {
  approveVisualAsset,
  GENERATED_IMAGES_DIR,
  generateStudioImageAsset,
} from './src/studio/imageEngine.ts';
import { generateVisemeAnalysis, generateVisemeTimeline } from './src/studio/lipSyncEngine.ts';
import {
  evaluateLocalModelQuality,
  getLocalModelStatus,
  prepareTrainingPlan,
  runLocalModelInference,
} from './src/studio/localModelBridge.ts';
import { isOpenAIConfigured } from './src/studio/openaiClient.ts';
import { executeResumableAnimePipeline } from './src/studio/pipelineOrchestrator.ts';
import { buildPhase1AuditReport, ProjectStore } from './src/studio/projectStore.ts';
import { AIProviderManager } from './src/studio/providerManager.ts';
import { providerVault } from './src/studio/providerVault.ts';
import { QualityControlEngine } from './src/studio/qcEngine.ts';
import { reviewEpisodeScript } from './src/studio/scriptReviewer.ts';
import {
  assertSafeFileWithinDir,
  canAccessProject,
  createRateLimiter,
  createRequireAdminMiddleware,
  createRequireAuthIfConfiguredMiddleware,
  extractBearerToken,
  resolveCallerContext,
  sanitizeWorkspaceId,
  SecurityAuditLogger,
  StudioAdminAuthManager,
  validateUploadedBackupPayload,
  verifyTrustedOrigin,
} from './src/studio/securityMiddleware.ts';
import {
  generateEpisodeWithGemini,
  generateEpisodeWithLocalModel,
  generateSeriesFromPremise,
  generateSeriesWithLocalModel,
  repairSceneWithGemini,
} from './src/studio/storyEngine.ts';
import type { AnimeProject, ManagedProviderId } from './src/studio/types.ts';
import {
  checkVideoCapabilitiesWithHealth,
  GENERATED_VIDEOS_DIR,
  renderAnimeVideoMP4,
} from './src/studio/videoEngine.ts';
import {
  buildEpisodeSubtitlesSRT,
  dubDialoguePreservingOriginal,
  synthesizeDialogueVoice,
} from './src/studio/voiceEngine.ts';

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
  const prodVaultCheck = validateProductionVaultKey();
  if (!prodVaultCheck.valid) {
    console.error(`[SECURITY ERROR] ${prodVaultCheck.reason}`);
    process.exit(1);
  }

  const securityLogger = new SecurityAuditLogger();
  const adminAuth = new StudioAdminAuthManager();
  const requireProviderAdmin = createRequireAdminMiddleware(adminAuth, securityLogger);
  const requireAuthIfConfigured = createRequireAuthIfConfiguredMiddleware(adminAuth, securityLogger);
  const authLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 25 });
  const providerAdminLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 45 });
  const aiExecutionLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 80 });

  const getOwnedProjectOrRespond = (
    req: express.Request,
    res: express.Response,
    projectId: string,
  ): AnimeProject | null => {
    const project = projectStore.getProject(projectId);
    if (!project) {
      res.status(404).json({ error: 'المشروع غير موجود.' });
      return null;
    }
    const caller = resolveCallerContext(req, adminAuth);
    if (!canAccessProject(project.ownerWorkspaceId, caller)) {
      securityLogger.record({
        action: 'workspace_access_denied',
        outcome: 'denied',
        actor: caller.actor,
        workspaceId: caller.workspaceId,
        targetId: projectId,
        details: `منع الوصول إلى مشروع يتبع لمساحة عمل أخرى (${project.ownerWorkspaceId || 'default'}).`,
      });
      res.status(403).json({
        error: 'غير مصرح لك بالوصول إلى مشروع خارج مساحة عملك (Workspace Isolation).',
      });
      return null;
    }
    return project;
  };

  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use('/api', verifyTrustedOrigin);

  // Admin session auth routes (Bearer token stored cleanly in frontend React memory only)
  app.get('/api/auth/status', (req, res) => {
    const caller = resolveCallerContext(req, adminAuth);
    res.json({
      isAdminConfigured: adminAuth.isAdminConfigured(),
      authMode: adminAuth.getAuthMode(),
      authenticated: caller.authenticated,
      workspaceId: caller.workspaceId,
      role: caller.isAdmin ? 'admin' : 'member',
    });
  });

  app.post('/api/auth/claim', authLimiter, (req, res) => {
    try {
      const passcode = String(req.body?.passcode ?? '');
      const workspaceId =
        typeof req.body?.workspaceId === 'string' && req.body.workspaceId.trim()
          ? req.body.workspaceId.trim()
          : 'default-workspace';
      const token = adminAuth.claimFirstAdmin(passcode);
      securityLogger.record({
        action: 'admin_claimed',
        outcome: 'allowed',
        actor: 'admin',
        workspaceId,
        details: 'تم إعداد كلمة مرور المسؤول وبدء جلسة إدارة المشرف.',
      });
      res.status(201).json({
        token,
        authenticated: true,
        authMode: adminAuth.getAuthMode(),
        workspaceId: 'default-workspace',
        role: 'admin',
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'تعذر تعيين كلمة مرور المسؤول.' });
    }
  });

  app.post('/api/auth/login', authLimiter, (req, res) => {
    try {
      const passcode = String(req.body?.passcode ?? '');
      const workspaceId =
        typeof req.body?.workspaceId === 'string' ? req.body.workspaceId : 'default';
      const token = adminAuth.verifyAndIssueToken(passcode, workspaceId);
      securityLogger.record({
        action: 'admin_login',
        outcome: 'allowed',
        actor: 'admin',
        workspaceId,
        details: 'تسجيل دخول ناجح لجلسة المسؤول.',
      });
      res.json({
        token,
        authenticated: true,
        authMode: adminAuth.getAuthMode(),
        workspaceId,
        role: 'admin',
      });
    } catch (err: any) {
      securityLogger.record({
        action: 'admin_login_failed',
        outcome: 'denied',
        actor: 'anonymous',
        details: 'فشل محاولة تسجيل دخول برمز غير صحيح.',
      });
      res.status(401).json({ error: err?.message || 'كلمة مرور المسؤول غير صحيحة.' });
    }
  });

  app.post('/api/auth/member', authLimiter, (req, res) => {
    const rawWorkspace =
      typeof req.body?.workspaceId === 'string' && req.body.workspaceId.trim().length >= 3
        ? req.body.workspaceId
        : `member-${crypto.randomUUID().slice(0, 8)}`;
    const workspaceId = sanitizeWorkspaceId(rawWorkspace);
    const token = adminAuth.issueToken('member', workspaceId);
    securityLogger.record({
      action: 'member_session_started',
      outcome: 'allowed',
      actor: `workspace:${workspaceId}`,
      workspaceId,
      details: `فتح جلسة مستخدم محدودة الصلاحية لمساحة العمل ${workspaceId}.`,
    });
    res.status(201).json({
      token,
      authenticated: true,
      authMode: adminAuth.getAuthMode(),
      workspaceId,
      role: 'member',
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) adminAuth.revokeToken(token);
    securityLogger.record({
      action: 'admin_logout',
      outcome: 'allowed',
      actor: 'admin',
      details: 'تم إنهاء جلسة المسؤول وإبطال الرمز.',
    });
    res.json({ authenticated: false });
  });

  app.get('/api/audit/security', requireProviderAdmin, (req, res) => {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit ?? 80)));
    res.json({ events: securityLogger.list(limit) });
  });

  app.get('/api/video/capabilities', async (_req, res) => {
    const caps = await checkVideoCapabilitiesWithHealth();
    res.json(caps);
  });

  app.get('/api/usage/summary', requireAuthIfConfigured, (req, res) => {
    const caller = resolveCallerContext(req, adminAuth);
    const summary = providerVault.getUsageSummary();
    const visibleProjects = projectStore.listProjects(caller.workspaceId, caller.isAdmin);
    const visibleIds = new Set(visibleProjects.map((p) => p.id));
    const scopedByProject = caller.isAdmin
      ? summary.byProject
      : Object.fromEntries(
          Object.entries(summary.byProject).filter(([pid]) => visibleIds.has(pid)),
        );
    const projectBudgets = Object.fromEntries(
      visibleProjects.map((p) => [
        p.id,
        providerVault.checkProjectBudget(p.id, p.budgetConfig),
      ]),
    );
    res.json({
      ...summary,
      byProject: scopedByProject,
      projectBudgets,
    });
  });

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
      managedProviders: providerVault.listProviderSummaries(),
      priority: providerVault.getPrioritySettings(),
    });
  });

  const allowedTasks = new Set<AITaskType>([
    'analyze',
    'write',
    'rewrite',
    'summarize',
    'generate',
    'review',
    'code',
    'chat',
  ]);

  app.post('/api/ai/run', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const {
      provider,
      task,
      prompt,
      data,
      systemInstruction,
      idempotencyKey,
      allowFailover,
      projectId,
      episodeId,
      allowOverBudget,
    } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'يرجى إدخال النص أو الطلب المطلوب معالجته.' });
      return;
    }

    let proj: AnimeProject | undefined;
    if (typeof projectId === 'string' && projectId.trim()) {
      const owned = getOwnedProjectOrRespond(req, res, projectId.trim());
      if (!owned) return;
      proj = owned;
    }

    if (provider === 'local' || provider === 'hikaya-local') {
      const start = Date.now();
      const infer = runLocalModelInference(prompt.trim());
      const answerNote =
        infer.knowledgeHits.length > 0
          ? `\n\n[معارف محلية مطابقة: ${infer.knowledgeHits.length} · حالة الأوزان: ${infer.mode}]`
          : `\n\n[وضع التشغيل: ${infer.mode} · تحذير: ${infer.warning || 'نموذج محلي محدود'}]`;
      res.json({
        provider: 'hikaya-local',
        failoverUsed: false,
        usedProvider: 'hikaya-local',
        results: [
          {
            provider: 'hikaya-local',
            ok: true,
            model: infer.mode === 'pytorch_runtime' ? 'hikaya_model.pt (PyTorch)' : 'HIKAYA-Local-v1 (Knowledge + Tokenizer)',
            text: `${infer.outputText}${answerNote}`,
            latencyMs: Math.max(1, Date.now() - start),
          },
        ],
      });
      return;
    }

    const validTask: AITaskType = allowedTasks.has(task) ? task : 'chat';
    const validProvider: AIProviderChoice =
      provider === 'openai' || provider === 'gemini' || provider === 'both'
        ? provider
        : 'auto';

    const result = await runMultiProviderWithFailover({
      provider: validProvider,
      task: validTask,
      prompt: prompt.trim(),
      data,
      systemInstruction: typeof systemInstruction === 'string' ? systemInstruction : undefined,
      projectId: proj?.id,
      episodeId: typeof episodeId === 'string' ? episodeId : undefined,
      budgetConfig: proj?.budgetConfig,
      allowOverBudget: Boolean(allowOverBudget),
      idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : undefined,
      allowFailover: typeof allowFailover === 'boolean' ? allowFailover : true,
    });

    const anyOk = result.results.some((r) => r.ok);
    const statusCode = anyOk ? 200 : result.results[result.results.length - 1]?.statusCode ?? 503;
    res.status(statusCode).json(result);
  });

  app.post('/api/ai/openai', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const { task, prompt, data, systemInstruction } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'يرجى إدخال النص المطلوب إرساله إلى OpenAI.' });
      return;
    }
    const result = await runMultiProviderWithFailover({
      provider: 'openai',
      task: allowedTasks.has(task) ? task : 'chat',
      prompt: prompt.trim(),
      data,
      systemInstruction: typeof systemInstruction === 'string' ? systemInstruction : undefined,
      allowFailover: false,
    });
    const first = result.results[0];
    res.status(first?.ok ? 200 : first?.statusCode ?? 503).json(first);
  });

  app.post('/api/ai/gemini', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const { task, prompt, data, systemInstruction } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'يرجى إدخال النص المطلوب إرساله إلى Gemini.' });
      return;
    }
    const result = await runMultiProviderWithFailover({
      provider: 'gemini',
      task: allowedTasks.has(task) ? task : 'chat',
      prompt: prompt.trim(),
      data,
      systemInstruction: typeof systemInstruction === 'string' ? systemInstruction : undefined,
      allowFailover: false,
    });
    const first = result.results[0];
    res.status(first?.ok ? 200 : first?.statusCode ?? 503).json(first);
  });

  app.post('/api/ai/test', aiExecutionLimiter, requireProviderAdmin, async (req, res) => {
    const rawTarget = req.body?.target;
    const target =
      rawTarget === 'openai' || rawTarget === 'gemini' || rawTarget === 'both'
        ? rawTarget
        : 'both';
    const report = await testProviderConnection(target);
    res.json(report);
  });

  // AI PROVIDERS MANAGEMENT & PRIORITY FAILOVER ROUTES (keys masked; never returned in plaintext)
  const validManagedId = (id: string): id is ManagedProviderId =>
    id === 'gemini' || id === 'openai';

  app.get('/api/providers/management', (req, res) => {
    const caller = resolveCallerContext(req, adminAuth);
    const hideSensitiveLogs = adminAuth.isAdminConfigured() && !caller.isAdmin;
    res.json({
      providers: providerVault.listProviderSummaries(),
      priority: providerVault.getPrioritySettings(),
      auditLogs: hideSensitiveLogs ? [] : providerVault.listAuditLogs(),
      pausedTasks: hideSensitiveLogs ? [] : providerVault.listPausedTasks(),
      pipelineRuns: hideSensitiveLogs ? [] : providerVault.listPipelineRuns(),
      logsRestricted: hideSensitiveLogs,
    });
  });

  app.put(
    '/api/providers/management/:providerId/key',
    providerAdminLimiter,
    requireProviderAdmin,
    (req, res) => {
      const providerId = String(req.params.providerId);
      if (!validManagedId(providerId)) {
        res.status(400).json({ error: 'معرّف المزود غير صالح.' });
        return;
      }
      const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
      if (!apiKey) {
        res.status(400).json({ error: 'يرجى إدخال مفتاح API صالح.' });
        return;
      }
      try {
        const summary = providerVault.setProviderKey(providerId, apiKey, {
          requirePersistent: Boolean(req.body?.requirePersistent),
        });
        securityLogger.record({
          action: 'provider_key_saved',
          outcome: 'allowed',
          actor: 'admin',
          targetId: providerId,
          details: `تحديث مفتاح المزود ${providerId} (مصدر الحفظ: ${summary.keySource}).`,
        });
        res.json({ provider: summary });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'تعذر حفظ المفتاح.' });
      }
    },
  );

  app.delete(
    '/api/providers/management/:providerId/key',
    providerAdminLimiter,
    requireProviderAdmin,
    (req, res) => {
      const providerId = String(req.params.providerId);
      if (!validManagedId(providerId)) {
        res.status(400).json({ error: 'معرّف المزود غير صالح.' });
        return;
      }
      const summary = providerVault.deleteProviderKey(providerId);
      securityLogger.record({
        action: 'provider_key_deleted',
        outcome: 'allowed',
        actor: 'admin',
        targetId: providerId,
        details: `حذف مفتاح المزود ${providerId} من الخزينة/الذاكرة.`,
      });
      res.json({ provider: summary });
    },
  );

  app.patch(
    '/api/providers/management/:providerId',
    providerAdminLimiter,
    requireProviderAdmin,
    (req, res) => {
      const providerId = String(req.params.providerId);
      if (!validManagedId(providerId)) {
        res.status(400).json({ error: 'معرّف المزود غير صالح.' });
        return;
      }
      const summary = providerVault.updateProviderConfig(providerId, {
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
        selectedModel:
          typeof req.body?.selectedModel === 'string' ? req.body.selectedModel : undefined,
      });
      res.json({ provider: summary });
    },
  );

  app.post(
    '/api/providers/management/:providerId/test',
    providerAdminLimiter,
    requireProviderAdmin,
    async (req, res) => {
      const providerId = String(req.params.providerId);
      if (!validManagedId(providerId)) {
        res.status(400).json({ error: 'معرّف المزود غير صالح.' });
        return;
      }
      const report = await testProviderConnection(providerId);
      res.json({
        testResult: report.results[0],
        provider: providerVault.getProviderSummary(providerId),
      });
    },
  );

  app.put('/api/providers/priority', providerAdminLimiter, requireProviderAdmin, (req, res) => {
    const updated = providerVault.updatePrioritySettings(req.body ?? {});
    securityLogger.record({
      action: 'provider_priority_updated',
      outcome: 'allowed',
      actor: 'admin',
      details: `تحديث أولوية المزودات: الأساسي=${updated.primaryProvider}، التحسين=${updated.optimizationMode}.`,
    });
    res.json({ priority: updated });
  });

  app.post('/api/ai/paused/:taskId/resume', providerAdminLimiter, requireProviderAdmin, async (req, res) => {
    try {
      const result = await resumePausedTask(String(req.params.taskId));
      const anyOk = result.results.some((r) => r.ok);
      res.status(anyOk ? 200 : 503).json({
        result,
        pausedTasks: providerVault.listPausedTasks(),
        auditLogs: providerVault.listAuditLogs(),
      });
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'تعذر استئناف المهمة.' });
    }
  });

  app.post('/api/studio/projects/:id/pipeline/run', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    const { episodeId, generateAiImages, generateVoiceAudio, subtitleLang, renderVideo } =
      req.body ?? {};
    const run = await executeResumableAnimePipeline(project, undefined, {
      continuityEngine,
      episodeId: typeof episodeId === 'string' ? episodeId : undefined,
      generateAiImages: Boolean(generateAiImages),
      generateVoiceAudio: Boolean(generateVoiceAudio),
      subtitleLang:
        subtitleLang === 'en' || subtitleLang === 'ja' || subtitleLang === 'none'
          ? subtitleLang
          : 'ar',
      renderVideo: renderVideo !== false,
    });
    projectStore.saveProject(project);
    res.status(run.status === 'completed' ? 200 : 202).json({
      run,
      project,
      auditLogs: providerVault.listAuditLogs(),
      providers: providerVault.listProviderSummaries(),
    });
  });

  app.post('/api/studio/pipeline/:runId/resume', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const existing = providerVault.getPipelineRun(String(req.params.runId));
    if (!existing) {
      res.status(404).json({ error: 'جلسة الإنتاج غير موجودة.' });
      return;
    }
    const project = getOwnedProjectOrRespond(req, res, existing.projectId);
    if (!project) return;
    const { generateAiImages, generateVoiceAudio, subtitleLang, renderVideo } = req.body ?? {};
    const run = await executeResumableAnimePipeline(project, existing, {
      continuityEngine,
      generateAiImages: Boolean(generateAiImages),
      generateVoiceAudio: Boolean(generateVoiceAudio),
      subtitleLang:
        subtitleLang === 'en' || subtitleLang === 'ja' || subtitleLang === 'none'
          ? subtitleLang
          : 'ar',
      renderVideo: renderVideo !== false,
    });
    projectStore.saveProject(project);
    res.status(run.status === 'completed' ? 200 : 202).json({
      run,
      project,
      auditLogs: providerVault.listAuditLogs(),
      providers: providerVault.listProviderSummaries(),
    });
  });

  app.post('/api/studio/pipeline/:runId/retry-stage', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const existing = providerVault.getPipelineRun(String(req.params.runId));
    if (!existing) {
      res.status(404).json({ error: 'جلسة الإنتاج غير موجودة.' });
      return;
    }
    const project = getOwnedProjectOrRespond(req, res, existing.projectId);
    if (!project) return;
    const stageIndex =
      typeof req.body?.stageIndex === 'number' ? req.body.stageIndex : existing.currentStageIndex;
    const run = await executeResumableAnimePipeline(project, existing, {
      continuityEngine,
      retryStageIndex: stageIndex,
      generateAiImages: Boolean(req.body?.generateAiImages),
      generateVoiceAudio: Boolean(req.body?.generateVoiceAudio),
      subtitleLang:
        req.body?.subtitleLang === 'en' ||
        req.body?.subtitleLang === 'ja' ||
        req.body?.subtitleLang === 'none'
          ? req.body.subtitleLang
          : 'ar',
      renderVideo: req.body?.renderVideo !== false,
    });
    projectStore.saveProject(project);
    res.status(run.status === 'completed' ? 200 : 202).json({
      run,
      project,
      auditLogs: providerVault.listAuditLogs(),
      providers: providerVault.listProviderSummaries(),
    });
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
      managedProviders: providerVault.listProviderSummaries(),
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

  app.post('/api/knowledge/:id/status', providerAdminLimiter, requireAuthIfConfigured, (req, res) => {
    try {
      const { new_status, reviewer, note, confirm_review } = req.body ?? {};
      const result = knowledgeManager.updateStatus(
        String(req.params.id),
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

  app.post('/api/qa/ask', aiExecutionLimiter, (req, res) => {
    const { question, top_k } = req.body ?? {};
    const answer = qaEngine.answer(String(question ?? ''), Number(top_k ?? 5));
    const evaluation = answerEvaluator.evaluate(answer);
    res.json({ answer, evaluation });
  });

  app.post('/api/qa/remember', providerAdminLimiter, requireAuthIfConfigured, (req, res) => {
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

  // HIKAYA AI STUDIO V5 Routes (Workspace-isolated)
  app.get('/api/studio/projects', (req, res) => {
    const caller = resolveCallerContext(req, adminAuth);
    res.json({
      projects: projectStore.listProjects(caller.workspaceId, caller.isAdmin),
      jobs: projectStore.listJobs(),
    });
  });

  app.post('/api/studio/projects/import', providerAdminLimiter, requireAuthIfConfigured, (req, res) => {
    try {
      const caller = resolveCallerContext(req, adminAuth);
      const imported = projectStore.importLegacyProject(req.body?.project ?? req.body, caller.workspaceId);
      securityLogger.record({
        action: 'legacy_project_imported',
        outcome: 'allowed',
        actor: caller.actor,
        workspaceId: caller.workspaceId,
        targetId: imported.id,
        details: `تم استيراد وترقية المشروع المحلي "${imported.title}".`,
      });
      res.status(201).json({ project: imported });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'تعذر استيراد بيانات المشروع المحلي.' });
    }
  });

  app.get('/api/studio/projects/:id', (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    res.json(project);
  });

  app.post('/api/studio/projects', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const caller = resolveCallerContext(req, adminAuth);
    const { mode, premise, genre, title, japaneseTitle, aiProvider } = req.body ?? {};

    if (mode === 'hikaya-local') {
      if (!premise || !String(premise).trim()) {
        res.status(400).json({ error: 'يرجى كتابة الفكرة الأساسية للأنمي.' });
        return;
      }
      const project = generateSeriesWithLocalModel(
        String(premise).trim(),
        String(genre || 'خيال تاريخي ومغامرة'),
        title ? String(title).trim() : undefined,
      );
      if (japaneseTitle && String(japaneseTitle).trim()) {
        project.japaneseTitle = String(japaneseTitle).trim();
      }
      project.ownerWorkspaceId = caller.workspaceId;
      const firstEp = project.episodes[0];
      if (firstEp) {
        firstEp.qcReport = qcEngine.evaluateEpisode(project, firstEp);
      }
      projectStore.saveProject(project);
      const job = projectStore.createJob(
        project.id,
        'Story Intelligence (HIKAYA-LOCAL)',
        'local',
        `توليد مسودة أولية محلية مستندة إلى المعارف لـ "${project.title}"`,
        'completed',
      );
      res.status(201).json({ project, job });
      return;
    }

    if (mode === 'auto' || mode === 'gemini' || mode === 'openai' || mode === 'ai') {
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
        project.ownerWorkspaceId = caller.workspaceId;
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
      ownerWorkspaceId: caller.workspaceId,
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
          speechDialect: 'العربية الفصحى السردية',
          introducedInEpisode: 1,
          introducedInScene: 1,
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

  app.put('/api/studio/projects/:id', providerAdminLimiter, requireAuthIfConfigured, (req, res) => {
    const existing = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!existing) return;

    const updated = req.body as AnimeProject;
    if (!updated || updated.id !== existing.id) {
      res.status(400).json({ error: 'بيانات المشروع غير متطابقة.' });
      return;
    }
    updated.ownerWorkspaceId = existing.ownerWorkspaceId;

    const saved = projectStore.saveProject(updated);
    res.json(saved);
  });

  app.delete('/api/studio/projects/:id', providerAdminLimiter, requireAuthIfConfigured, (req, res) => {
    const existing = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!existing) return;
    const ok = projectStore.deleteProject(existing.id);
    securityLogger.record({
      action: 'project_deleted',
      outcome: 'allowed',
      actor: resolveCallerContext(req, adminAuth).actor,
      targetId: existing.id,
      details: `حذف المشروع "${existing.title}".`,
    });
    res.json({ deleted: ok });
  });

  app.post('/api/studio/projects/:id/episodes/generate', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;

    const episodePrompt = String(req.body?.prompt ?? '').trim();
    if (!episodePrompt) {
      res.status(400).json({ error: 'يرجى إدخال ملخص الحلقة المطلوب توليدها.' });
      return;
    }

    const nextNumber =
      project.episodes.reduce((max, ep) => Math.max(max, ep.episodeNumber), 0) + 1;

    if (req.body?.aiProvider === 'hikaya-local' || req.body?.aiProvider === 'local') {
      const episode = generateEpisodeWithLocalModel(project, nextNumber, episodePrompt);
      continuityEngine.syncContinuityFromEpisode(project, episode);
      episode.qcReport = qcEngine.evaluateEpisode(project, episode);
      project.episodes.push(episode);
      projectStore.saveProject(project);
      const job = projectStore.createJob(
        project.id,
        `Episode ${nextNumber} Screenplay (HIKAYA-LOCAL)`,
        'local',
        `توليد سيناريو محلي للحلقة ${nextNumber}`,
        'completed',
      );
      res.status(201).json({ episode, project, job });
      return;
    }

    const aiProvider: 'auto' | 'gemini' | 'openai' =
      req.body?.aiProvider === 'openai'
        ? 'openai'
        : req.body?.aiProvider === 'gemini'
          ? 'gemini'
          : 'auto';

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

  app.post('/api/studio/projects/:id/episodes/:epId/scenes/:sceneId/repair', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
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
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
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
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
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

  // Non-destructive AI Art Director & AI Script Reviewer
  app.post('/api/studio/projects/:id/art-director/review', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    const review = await reviewProjectArtDirection(project, {
      episodeId: typeof req.body?.episodeId === 'string' ? req.body.episodeId : undefined,
      includeAiCritique: Boolean(req.body?.includeAiCritique),
    });
    res.json({ review });
  });

  app.post('/api/studio/projects/:id/episodes/:epId/script-review', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    const episode = project.episodes.find((ep) => ep.id === req.params.epId);
    if (!episode) {
      res.status(404).json({ error: 'الحلقة غير موجودة.' });
      return;
    }
    const review = await reviewEpisodeScript(project, episode, {
      includeAiCritique: Boolean(req.body?.includeAiCritique),
      continuityEngine,
    });
    res.json({ review });
  });

  // Safe Media Serving Routes (generated images & rendered FFmpeg MP4 videos with strict path traversal defense)
  app.get('/api/media/images/:filename', (req, res) => {
    try {
      const full = assertSafeFileWithinDir(GENERATED_IMAGES_DIR, req.params.filename);
      if (!fs.existsSync(full)) {
        res.status(404).json({ error: 'الصورة غير موجودة.' });
        return;
      }
      res.sendFile(full);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'مسار ملف غير مسموح.' });
    }
  });

  app.get('/api/media/videos/:filename', (req, res) => {
    try {
      const full = assertSafeFileWithinDir(GENERATED_VIDEOS_DIR, req.params.filename);
      if (!fs.existsSync(full)) {
        res.status(404).json({ error: 'ملف الفيديو غير موجود.' });
        return;
      }
      res.sendFile(full);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'مسار ملف غير مسموح.' });
    }
  });

  // Project Asset Library, Visual History Approval, Snapshots, Cloning, Budget & Verified Backup/Restore
  app.get('/api/studio/projects/:id/assets', (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    const storageStats = projectStore.getProjectStorageStats(project.id);
    const audioAssets = project.episodes.flatMap((ep) =>
      ep.scenes.flatMap((sc) =>
        sc.dialogues
          .filter((d) => Boolean(d.audioBase64) || (d.dubbedTracks?.length ?? 0) > 0)
          .map((d) => ({
            dialogueId: d.id,
            episodeId: ep.id,
            episodeNumber: ep.episodeNumber,
            sceneId: sc.id,
            sceneNumber: sc.sceneNumber,
            characterName: d.characterName,
            hasOriginalAudio: Boolean(d.audioBase64),
            dubbedLanguages: (d.dubbedTracks ?? []).map((t) => t.language),
          })),
      ),
    );
    const videos = project.episodes.flatMap((ep) =>
      (ep.renderedVideos ?? []).map((v) => ({ ...v, episodeNumber: ep.episodeNumber })),
    );
    res.json({
      visualAssets: project.visualAssets ?? [],
      videos,
      audioAssets,
      snapshots: project.snapshots ?? [],
      revisions: project.revisions ?? [],
      storageStats,
      budgetStatus: providerVault.checkProjectBudget(project.id, project.budgetConfig),
      budgetConfig: project.budgetConfig ?? {
        maxEstimatedUsd: 5,
        warnAtRatio: 0.8,
        blockWhenExceeded: false,
      },
    });
  });

  app.post('/api/studio/projects/:id/assets/:assetId/approve', providerAdminLimiter, requireAuthIfConfigured, (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    const approved = approveVisualAsset(project, String(req.params.assetId));
    if (!approved) {
      res.status(404).json({ error: 'الأصل البصري غير موجود.' });
      return;
    }
    projectStore.recordRevision(
      project,
      'visual_asset_approved',
      `تم اعتماد الصورة ${approved.fileName} كنسخة نشطة (${approved.targetType}: ${approved.targetId}).`,
    );
    projectStore.saveProject(project);
    res.json({ approved, project });
  });

  app.post('/api/studio/projects/:id/duplicate', providerAdminLimiter, requireAuthIfConfigured, (req, res) => {
    const existing = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!existing) return;
    try {
      const cloned = projectStore.duplicateProject(
        existing.id,
        typeof req.body?.title === 'string' ? req.body.title : undefined,
      );
      res.status(201).json({ project: cloned });
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'تعذر استنساخ المشروع.' });
    }
  });

  app.post('/api/studio/projects/:id/snapshots', providerAdminLimiter, requireAuthIfConfigured, (req, res) => {
    const existing = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!existing) return;
    try {
      const snap = projectStore.createSnapshot(
        existing.id,
        String(req.body?.label || ''),
      );
      const project = projectStore.getProject(existing.id);
      res.status(201).json({ snapshot: snap, project });
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'تعذر إنشاء نقطة الاستعادة.' });
    }
  });

  app.post('/api/studio/projects/:id/snapshots/:snapshotId/restore', providerAdminLimiter, requireAuthIfConfigured, (req, res) => {
    const existing = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!existing) return;
    try {
      const restored = projectStore.restoreSnapshot(existing.id, String(req.params.snapshotId));
      res.json({ project: restored });
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'تعذر استعادة الإصدار.' });
    }
  });

  app.put('/api/studio/projects/:id/budget', providerAdminLimiter, requireProviderAdmin, (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    const maxEstimatedUsd = Math.max(0.05, Number(req.body?.maxEstimatedUsd ?? 5));
    const warnAtRatio = Math.min(0.99, Math.max(0.1, Number(req.body?.warnAtRatio ?? 0.8)));
    const blockWhenExceeded = Boolean(req.body?.blockWhenExceeded);
    project.budgetConfig = { maxEstimatedUsd, warnAtRatio, blockWhenExceeded };
    projectStore.recordRevision(
      project,
      'budget_updated',
      `تحديث سقف الميزانية التقديرية إلى $${maxEstimatedUsd} (منع التجاوز: ${blockWhenExceeded ? 'نعم' : 'تحذير فقط'}).`,
    );
    projectStore.saveProject(project);
    securityLogger.record({
      action: 'project_budget_updated',
      outcome: 'allowed',
      actor: 'admin',
      targetId: project.id,
      details: `تعديل سقف الميزانية للمشروع "${project.title}" إلى $${maxEstimatedUsd}.`,
    });
    res.json({
      project,
      budgetConfig: project.budgetConfig,
      budgetStatus: providerVault.checkProjectBudget(project.id, project.budgetConfig),
    });
  });

  app.get('/api/studio/projects/:id/backup', requireAuthIfConfigured, (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    try {
      const envelope = projectStore.exportProjectBackup(project.id);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="hikaya_backup_${project.id}.json"`,
      );
      res.json(envelope);
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'المشروع غير موجود.' });
    }
  });

  app.post('/api/studio/projects/:id/backup/encrypted', providerAdminLimiter, requireProviderAdmin, (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    try {
      const passphrase = typeof req.body?.passphrase === 'string' ? req.body.passphrase : undefined;
      const envelope = projectStore.exportEncryptedProjectBackup(project.id, passphrase);
      securityLogger.record({
        action: 'encrypted_backup_exported',
        outcome: 'allowed',
        actor: 'admin',
        targetId: project.id,
        details: `تصدير نسخة احتياطية مشفرة (AES-256-GCM) للمشروع "${project.title}".`,
      });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="hikaya_backup_v2_enc_${project.id}.json"`,
      );
      res.json(envelope);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'تعذر تصدير النسخة المشفرة.' });
    }
  });

  app.post('/api/studio/backups/restore', providerAdminLimiter, requireProviderAdmin, (req, res) => {
    try {
      const payload = req.body?.envelope ?? req.body;
      const validation = validateUploadedBackupPayload(payload);
      if (!validation.valid) {
        res.status(400).json({ error: validation.reason || 'النسخة الاحتياطية غير صالحة.' });
        return;
      }
      const passphrase = typeof req.body?.passphrase === 'string' ? req.body.passphrase : undefined;
      const caller = resolveCallerContext(req, adminAuth);
      const project = projectStore.restoreProjectBackup(payload, passphrase, caller.workspaceId);
      securityLogger.record({
        action: 'backup_restored',
        outcome: 'allowed',
        actor: 'admin',
        workspaceId: caller.workspaceId,
        targetId: project.id,
        details: `استعادة المشروع "${project.title}" من نسخة احتياطية.`,
      });
      res.json({ project });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'فشل التحقق من النسخة الاحتياطية.' });
    }
  });

  // Real AI Image Generation (Gemini Image / OpenAI Image with character consistency & failover)
  app.post('/api/studio/projects/:id/images/generate', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    const { targetType, targetId, episodeId, sceneId, prompt, preferredProvider } = req.body ?? {};
    const validType: 'character' | 'location' | 'shot' =
      targetType === 'character' || targetType === 'location' ? targetType : 'shot';

    let finalPrompt = String(prompt || '').trim();
    let presentCharIds: string[] = [];

    if (validType === 'character') {
      const ch = project.characters.find((c) => c.id === targetId);
      if (!ch) {
        res.status(404).json({ error: 'الشخصية غير موجودة.' });
        return;
      }
      presentCharIds = [ch.id];
      if (!finalPrompt) {
        finalPrompt = `Anime character reference sheet of ${ch.name} (${ch.japaneseName}): ${ch.appearance}, ${ch.face}, hair ${ch.hair}, eyes ${ch.eyeColor}, outfit ${ch.outfit}. Front and upper body clear view.`;
      }
    } else if (validType === 'location') {
      const loc = project.world.locations.find((l) => l.id === targetId);
      if (!loc) {
        res.status(404).json({ error: 'الموقع غير موجود.' });
        return;
      }
      if (!finalPrompt) {
        finalPrompt = `Anime environment background art: ${loc.name} (${loc.type}). ${loc.description}. Lighting: ${loc.lightingMood}.`;
      }
    } else {
      const ep = project.episodes.find((e) => e.id === episodeId) ?? project.episodes[0];
      const sc = ep?.scenes.find((s) => s.id === sceneId);
      const shot = sc?.shots.find((sh) => sh.id === targetId);
      if (!sc || !shot) {
        res.status(404).json({ error: 'اللقطة غير موجودة.' });
        return;
      }
      presentCharIds = sc.presentCharacterIds;
      if (!finalPrompt) {
        finalPrompt = `${shot.imagePrompt}. Shot type: ${shot.shotType}. Lighting: ${shot.lighting}. Background: ${shot.backgroundDesc}. Action: ${shot.characterActions}.`;
      }
    }

    const job = projectStore.createJob(
      project.id,
      `AI Image Generation (${validType})`,
      'gemini_api',
      `توليد صورة أنمي حقيقية لـ ${targetId}`,
      'running',
    );

    try {
      const img = await generateStudioImageAsset({
        project,
        targetType: validType,
        targetId: String(targetId),
        episodeId: typeof episodeId === 'string' ? episodeId : undefined,
        sceneId: typeof sceneId === 'string' ? sceneId : undefined,
        prompt: finalPrompt,
        presentCharacterIds: presentCharIds,
        preferredProvider:
          preferredProvider === 'gemini' || preferredProvider === 'openai'
            ? preferredProvider
            : 'auto',
      });

      if (validType === 'character') {
        const ch = project.characters.find((c) => c.id === targetId);
        if (ch) ch.referenceImageUrl = img.imageUrl;
      } else if (validType === 'location') {
        const loc = project.world.locations.find((l) => l.id === targetId);
        if (loc) loc.referenceImageUrl = img.imageUrl;
      } else {
        const ep = project.episodes.find((e) => e.id === episodeId) ?? project.episodes[0];
        const sc = ep?.scenes.find((s) => s.id === sceneId);
        const shot = sc?.shots.find((sh) => sh.id === targetId);
        if (shot) shot.generatedImageUrl = img.imageUrl;
      }

      projectStore.saveProject(project);
      projectStore.updateJob(
        job.id,
        'completed',
        `تم توليد الصورة عبر ${img.providerUsed.toUpperCase()} (${img.modelUsed}).`,
      );
      res.json({ image: img, project });
    } catch (err: any) {
      projectStore.updateJob(job.id, 'failed', err?.message || 'فشل توليد الصورة.');
      res.status(502).json({ error: err?.message || 'تعذر توليد الصورة عبر مزودي الذكاء الاصطناعي.' });
    }
  });

  // Real Server-side FFmpeg MP4 Video Renderer (single scene OR full episode)
  app.post('/api/studio/projects/:id/episodes/:epId/render-video', aiExecutionLimiter, requireAuthIfConfigured, (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    const episode = project.episodes.find((ep) => ep.id === req.params.epId);
    if (!episode) {
      res.status(404).json({ error: 'الحلقة غير موجودة.' });
      return;
    }

    const { sceneId, subtitleLang } = req.body ?? {};
    const validSub: 'ar' | 'en' | 'ja' | 'none' =
      subtitleLang === 'en' || subtitleLang === 'ja' || subtitleLang === 'none'
        ? subtitleLang
        : 'ar';

    const job = projectStore.createJob(
      project.id,
      sceneId ? 'FFmpeg Scene Video Render' : 'FFmpeg Episode Video Render',
      'local',
      sceneId
        ? `تصيير فيديو المشهد إلى MP4 (${validSub})`
        : `تصيير فيديو الحلقة ${episode.episodeNumber} بالكامل إلى MP4 (${validSub})`,
      'running',
    );

    try {
      const video = renderAnimeVideoMP4({
        project,
        episode,
        sceneId: typeof sceneId === 'string' && sceneId.trim() ? sceneId.trim() : undefined,
        subtitleLang: validSub,
      });

      episode.renderedVideos = [
        ...(episode.renderedVideos ?? []).filter(
          (v) => !(v.scope === video.scope && v.sceneId === video.sceneId),
        ),
        video,
      ];
      if (episode.status === 'planning' || episode.status === 'scripted') {
        episode.status = 'in_production';
      }
      episode.qcReport = qcEngine.evaluateEpisode(project, episode);
      projectStore.saveProject(project);
      projectStore.updateJob(
        job.id,
        'completed',
        `تم تصيير ${video.fileName} (${video.durationSec} ث، ${video.width}x${video.height}) بنجاح.`,
      );
      res.json({ video, episode, project });
    } catch (err: any) {
      projectStore.updateJob(job.id, 'failed', err?.message || 'فشل تصيير الفيديو.');
      res.status(500).json({ error: err?.message || 'تعذر تصيير الفيديو عبر FFmpeg.' });
    }
  });

  app.post('/api/studio/projects/:id/episodes/:epId/tts', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    const episode = project.episodes.find((ep) => ep.id === req.params.epId);
    if (!episode) {
      res.status(404).json({ error: 'الحلقة غير موجودة.' });
      return;
    }

    const { sceneId, dialogueId, language, preferredProvider } = req.body ?? {};
    const scene = episode.scenes.find((s) => s.id === sceneId);
    const dialogue = scene?.dialogues.find((d) => d.id === dialogueId);
    if (!scene || !dialogue) {
      res.status(404).json({ error: 'سطر الحوار غير موجود.' });
      return;
    }

    const validLang: 'ja' | 'ar' | 'en' =
      language === 'ar' || language === 'en' ? language : 'ja';
    const textToSpeak =
      validLang === 'ar'
        ? dialogue.arabicSubtitle || dialogue.japaneseText
        : validLang === 'en'
          ? dialogue.englishSubtitle || dialogue.japaneseText
          : dialogue.japaneseText;

    const character = project.characters.find((c) => c.id === dialogue.characterId);
    const voiceName = character?.voiceProfile.geminiVoiceName ?? 'Charon';

    const job = projectStore.createJob(
      project.id,
      `Multilingual Voice TTS (${validLang.toUpperCase()})`,
      'gemini_api',
      `توليد صوت (${validLang}) للشخصية ${dialogue.characterName}`,
      'running',
    );

    try {
      const tts = await synthesizeDialogueVoice({
        text: textToSpeak,
        language: validLang,
        voiceName,
        emotion: dialogue.emotion,
        preferredProvider:
          preferredProvider === 'gemini' || preferredProvider === 'openai'
            ? preferredProvider
            : 'auto',
      });
      dialogue.audioBase64 = tts.audioBase64;
      dialogue.audioMimeType = tts.mimeType;
      dialogue.visemes = generateVisemeTimeline(
        validLang === 'ja' ? dialogue.romaji || dialogue.japaneseText : textToSpeak,
        dialogue.durationSec,
        dialogue.emotion,
      );
      projectStore.saveProject(project);
      projectStore.updateJob(
        job.id,
        'completed',
        `تم توليد الصوت (${validLang}) عبر ${tts.providerUsed.toUpperCase()} (${voiceName}).`,
      );
      res.json({
        dialogueId: dialogue.id,
        audioBase64: tts.audioBase64,
        mimeType: tts.mimeType,
        language: tts.language,
        providerUsed: tts.providerUsed,
        modelUsed: tts.modelUsed,
        failoverUsed: tts.failoverUsed,
        visemes: dialogue.visemes,
      });
    } catch (err: any) {
      projectStore.updateJob(job.id, 'failed', err?.message || 'فشل توليد الصوت.');
      res.status(502).json({ error: err?.message || 'تعذر توليد الصوت عبر Gemini/OpenAI TTS.' });
    }
  });

  app.post('/api/studio/projects/:id/episodes/:epId/dub', aiExecutionLimiter, requireAuthIfConfigured, async (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    const episode = project.episodes.find((ep) => ep.id === String(req.params.epId));
    if (!episode) {
      res.status(404).json({ error: 'الحلقة غير موجودة.' });
      return;
    }
    const { sceneId, dialogueId, targetLanguage, preferredProvider } = req.body ?? {};
    const scene = episode.scenes.find((s) => s.id === sceneId);
    const dialogue = scene?.dialogues.find((d) => d.id === dialogueId);
    if (!scene || !dialogue) {
      res.status(404).json({ error: 'سطر الحوار غير موجود.' });
      return;
    }
    const lang: 'ar' | 'en' | 'ja' =
      targetLanguage === 'en' || targetLanguage === 'ja' ? targetLanguage : 'ar';
    const ch = project.characters.find((c) => c.id === dialogue.characterId);
    const voiceName = ch?.voiceProfile.geminiVoiceName ?? 'Charon';

    try {
      const dubbedTrack = await dubDialoguePreservingOriginal({
        dialogue,
        targetLanguage: lang,
        voiceName,
        preferredProvider:
          preferredProvider === 'gemini' || preferredProvider === 'openai'
            ? preferredProvider
            : 'auto',
        projectId: project.id,
        episodeId: episode.id,
      });
      projectStore.saveProject(project);
      res.json({
        dialogue,
        dubbedTrack,
        originalPreserved: Boolean(dialogue.audioBase64),
      });
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'تعذر إنشاء المسار الصوتي المدبلج.' });
    }
  });

  app.post('/api/studio/lipsync', (req, res) => {
    const { text, durationSec, emotion } = req.body ?? {};
    const analysis = generateVisemeAnalysis(
      String(text ?? ''),
      Number(durationSec ?? 3),
      String(emotion ?? 'neutral'),
    );
    res.json(analysis);
  });

  app.get('/api/studio/projects/:id/episodes/:epId/srt/:lang', (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    const episode = project.episodes.find((ep) => ep.id === req.params.epId);
    if (!episode) {
      res.status(404).json({ error: 'الحلقة غير موجودة.' });
      return;
    }
    const lang = req.params.lang === 'en' ? 'en' : req.params.lang === 'ja' ? 'ja' : 'ar';
    const rtlArabic = req.query.rtl === 'false' ? false : true;
    const srt = buildEpisodeSubtitlesSRT(episode, lang, undefined, { rtlArabic });
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="hikaya_S${episode.seasonNumber}E${episode.episodeNumber}_${lang}.srt"`,
    );
    res.send(srt);
  });

  app.get('/api/studio/projects/:id/export/manifest', (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;
    const blockingFailures = project.episodes.flatMap((ep) => {
      const report = qcEngine.evaluateEpisode(project, ep);
      return report.checks
        .filter((c) => c.status === 'FAIL')
        .map((c) => `ح${ep.episodeNumber} [${c.code}]: ${c.details}`);
    });
    const manifest = buildExportManifest(project, blockingFailures);
    res.json(manifest);
  });

  app.get('/api/studio/projects/:id/export/zip', requireAuthIfConfigured, async (req, res) => {
    const project = getOwnedProjectOrRespond(req, res, String(req.params.id));
    if (!project) return;

    // Strict QC Export Blocking Gate: block ZIP if any episode has critical FAIL checks
    const blockingReports = project.episodes
      .map((ep) => {
        const report = qcEngine.evaluateEpisode(project, ep);
        ep.qcReport = report;
        return { episodeNumber: ep.episodeNumber, report };
      })
      .filter((item) => item.report.criticalFailureCount > 0);

    if (blockingReports.length > 0) {
      const failedChecks = blockingReports.flatMap((b) =>
        b.report.checks
          .filter((c) => c.status === 'FAIL')
          .map((c) => `ح${b.episodeNumber} [${c.code}]: ${c.details}`),
      );
      res.status(409).json({
        error: `التصدير النهائي محجوب بواسطة بوابة الجودة (QC): يوجد ${failedChecks.length} فشل حرج يجب معالجته أولاً.`,
        criticalFailures: failedChecks,
        qcBlocking: true,
      });
      return;
    }

    const headerPass = req.header('x-hikaya-backup-passphrase')?.trim();
    const shouldEncrypt = req.query.encrypt === '1' || Boolean(headerPass);
    const encryptPassphrase = shouldEncrypt
      ? headerPass || getEnvConfig().appSessionSecret
      : undefined;

    const zipBuffer = await createProjectBundleZip(project, { encryptPassphrase });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="hikaya_${project.id}${shouldEncrypt ? '_encrypted' : ''}.zip"`,
    );
    res.send(zipBuffer);
  });

  app.get('/api/studio/jobs', (_req, res) => {
    res.json({ jobs: projectStore.listJobs() });
  });

  // Local Original HIKAYA PyTorch Model Bridge (read-only by default; protects hikaya_model.pt)
  app.get('/api/model/status', (_req, res) => {
    res.json(getLocalModelStatus());
  });

  app.get('/api/model/benchmark', (_req, res) => {
    res.json(evaluateLocalModelQuality());
  });

  app.post('/api/model/infer', aiExecutionLimiter, requireAuthIfConfigured, (req, res) => {
    try {
      const result = runLocalModelInference(String(req.body?.prompt ?? ''));
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'تعذر تشغيل الاستدلال المحلي.' });
    }
  });

  app.post('/api/model/train', providerAdminLimiter, requireProviderAdmin, (req, res) => {
    const plan = prepareTrainingPlan({
      approved: Boolean(req.body?.approved),
      epochs: Number(req.body?.epochs ?? 2),
    });
    securityLogger.record({
      action: 'local_model_train_preflight',
      outcome: plan.allowed ? 'allowed' : 'warning',
      actor: 'admin',
      details: plan.message,
    });
    res.status(plan.requiresApproval ? 403 : plan.allowed ? 200 : 501).json(plan);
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
