import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after } from 'node:test';
import JSZip from 'jszip';
import { AnswerEvaluator } from '../src/hikaya/answerEvaluator.ts';
import { KnowledgeManager } from '../src/hikaya/knowledgeManager.ts';
import { KnowledgeSearch } from '../src/hikaya/knowledgeSearch.ts';
import { validateKnowledge } from '../src/hikaya/knowledgeValidator.ts';
import { HikayaMemory } from '../src/hikaya/memoryStore.ts';
import { KnowledgeQA } from '../src/hikaya/qaEngine.ts';
import { sourceQualityReport } from '../src/hikaya/sourceQuality.ts';
import { HikayaTokenizer } from '../src/hikaya/tokenizer.ts';
import {
  resolveProviderChoice,
  resumePausedTask,
  runMultiProviderWithFailover,
  runUnifiedAI,
  type ProviderExecutorFn,
} from '../src/studio/aiRouter.ts';
import { reviewProjectArtDirection } from '../src/studio/artDirector.ts';
import { ContinuityEngine } from '../src/studio/continuityEngine.ts';
import { getEnvConfig, getSafeEnvStatus } from '../src/studio/envConfig.ts';
import {
  buildEncryptedBackupEnvelope,
  buildExportManifest,
  createProjectBundleZip,
  decryptAndVerifyBackupEnvelope,
} from '../src/studio/exportEngine.ts';
import { classifyGeminiError } from '../src/studio/geminiClient.ts';
import { generateStudioImageAsset } from '../src/studio/imageEngine.ts';
import {
  generateVisemeAnalysis,
  generateVisemeTimeline,
} from '../src/studio/lipSyncEngine.ts';
import {
  evaluateLocalModelQuality,
  getLocalModelStatus,
  prepareTrainingPlan,
  runLocalModelInference,
} from '../src/studio/localModelBridge.ts';
import { formatOpenAIError } from '../src/studio/openaiClient.ts';
import { executeResumableAnimePipeline } from '../src/studio/pipelineOrchestrator.ts';
import { ProjectStore } from '../src/studio/projectStore.ts';
import { ProviderVaultManager } from '../src/studio/providerVault.ts';
import { QualityControlEngine } from '../src/studio/qcEngine.ts';
import { reviewEpisodeScript } from '../src/studio/scriptReviewer.ts';
import {
  canAccessProject,
  createRequireAdminMiddleware,
  createRequireAuthIfConfiguredMiddleware,
  SecurityAuditLogger,
  StudioAdminAuthManager,
  validateExternalHttpUrl,
  validateUploadedBackupPayload,
} from '../src/studio/securityMiddleware.ts';
import {
  generateEpisodeWithLocalModel,
  generateSeriesWithLocalModel,
} from '../src/studio/storyEngine.ts';
import {
  GENERATED_VIDEOS_DIR,
  probeVideoFile,
  renderAnimeVideoMP4,
} from '../src/studio/videoEngine.ts';
import {
  buildEpisodeSubtitlesSRT,
  synthesizeDialogueVoice,
} from '../src/studio/voiceEngine.ts';

const TEMP_FILES = [
  path.resolve('data/studio_projects_test.json'),
  path.resolve('data/.hikaya_vault_test.enc.json'),
  path.resolve('data/studio_providers_state_test.json'),
  path.resolve('data/studio_projects_test_meta.db'),
  path.resolve('data/security_audit_test.jsonl'),
  path.resolve('data/.hikaya_admin_auth_test.json'),
];
const TEMP_DIRS = [path.resolve('data/studio_projects_test_dirs')];
const CREATED_TEST_VIDEOS: string[] = [];

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

test('Zero Claude or Anthropic references remain anywhere in codebase, config, or dependencies', () => {
  const filesToCheck = [
    path.resolve('package.json'),
    path.resolve('.env.example'),
    path.resolve('server.ts'),
    ...walkFiles(path.resolve('src')),
  ];
  assert.equal(fs.existsSync(path.resolve('src/studio/claudeClient.ts')), false);

  for (const f of filesToCheck) {
    const content = fs.readFileSync(f, 'utf-8');
    assert.equal(
      /claude|anthropic/i.test(content),
      false,
      `Found prohibited Claude/Anthropic reference in ${f}`,
    );
  }
});

test('HIKAYA KnowledgeSearch, QA, Evaluator, and Tokenizer work on original data', () => {
  const manager = new KnowledgeManager(path.resolve('data/knowledge.json'));
  const records = manager.listRecords();
  assert.ok(records.length >= 2);

  const search = new KnowledgeSearch(records);
  const hits = search.search('أين تقع اليمن', 3);
  assert.ok(hits.length > 0);
  assert.equal(hits[0].id, 'YEM-001');

  const memory = new HikayaMemory();
  const qa = new KnowledgeQA(search, memory);
  const remembered = qa.remember('تشتهر مأرب بسدها التاريخي القديم.', 'تاريخ');
  assert.equal(remembered.success, true);

  const answer = qa.answer('مأرب اليمن', 5);
  assert.equal(answer.success, true);

  const evaluator = new AnswerEvaluator();
  const evalRes = evaluator.evaluate(answer);
  assert.equal(typeof evalRes.score, 'number');

  const valRes = validateKnowledge(records);
  assert.equal(valRes.length, records.length);

  const sqReport = sourceQualityReport(records);
  assert.equal(sqReport.total, records.length);

  const tokenizer = new HikayaTokenizer();
  tokenizer.load(path.resolve('data/tokenizer.json'));
  const encoded = tokenizer.encode('تقع اليمن في جنوب');
  assert.deepEqual(encoded, [4, 5, 6, 7]);
  assert.equal(tokenizer.decode(encoded), 'تقع اليمن في جنوب');
});

test('Environment config sets safe defaults for Gemini and OpenAI only and never leaks secrets', () => {
  const cfg = getEnvConfig();
  assert.equal(cfg.host, '0.0.0.0');
  assert.ok(Number.isInteger(cfg.port) && cfg.port > 0);
  assert.equal(cfg.geminiTextModel, 'gemini-4-hydrogen');
  assert.equal(cfg.geminiTtsModel, 'gemini-3.8-flash-lite-tts');
  assert.equal(cfg.openaiModel, 'gpt-4o-mini');
  assert.equal(cfg.openaiBaseUrl, 'https://api.openai.com/v1');
  assert.ok(cfg.appSessionSecret.length >= 32);

  const savedBase = process.env.OPENAI_BASE_URL;
  process.env.OPENAI_BASE_URL = 'javascript:alert(1)';
  try {
    assert.equal(getEnvConfig().openaiBaseUrl, 'https://api.openai.com/v1');
  } finally {
    if (savedBase !== undefined) process.env.OPENAI_BASE_URL = savedBase;
    else delete process.env.OPENAI_BASE_URL;
  }

  const safeStatus = getSafeEnvStatus() as unknown as Record<string, unknown>;
  assert.equal(safeStatus.host, '0.0.0.0');
  assert.equal(safeStatus.geminiTextModel, 'gemini-4-hydrogen');
  assert.equal(safeStatus.geminiTtsModel, 'gemini-3.8-flash-lite-tts');
  assert.equal(safeStatus.openaiModel, 'gpt-4o-mini');
  assert.equal(safeStatus.openaiBaseUrl, 'https://api.openai.com/v1');
  assert.equal(typeof safeStatus.geminiConfigured, 'boolean');
  assert.equal(typeof safeStatus.openaiConfigured, 'boolean');
  assert.equal('geminiApiKey' in safeStatus, false);
  assert.equal('openaiApiKey' in safeStatus, false);
  assert.equal('appSessionSecret' in safeStatus, false);
});

test('ProviderVaultManager uses safe ephemeral mode without HIKAYA_VAULT_KEY and AES-256-GCM persistence with HIKAYA_VAULT_KEY', () => {
  for (const f of [TEMP_FILES[1], TEMP_FILES[2]]) {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  const savedVaultKey = process.env.HIKAYA_VAULT_KEY;
  delete process.env.HIKAYA_VAULT_KEY;

  try {
    // 1) Without HIKAYA_VAULT_KEY -> memory_ephemeral with explicit warning & no disk secret persistence
    const ephVault = new ProviderVaultManager(TEMP_FILES[1], TEMP_FILES[2]);
    const sampleOpenAIKey = 'sk-proj-test-secret-key-987654';
    const ephSummary = ephVault.setProviderKey('openai', sampleOpenAIKey);

    assert.equal(ephSummary.configured, true);
    assert.equal(ephSummary.keySource, 'memory_ephemeral');
    assert.ok(ephSummary.ephemeralWarning && ephSummary.ephemeralWarning.length > 10);
    assert.equal(ephSummary.maskedKey, 'sk-p••••7654');
    assert.equal(JSON.stringify(ephSummary).includes(sampleOpenAIKey), false);
    assert.equal(ephVault.getResolvedApiKey('openai').key, sampleOpenAIKey);
    assert.throws(
      () => ephVault.setProviderKey('openai', sampleOpenAIKey, { requirePersistent: true }),
      /HIKAYA_VAULT_KEY/,
    );

    // 2) With persistent HIKAYA_VAULT_KEY (>=32 chars) -> encrypted AES-256-GCM vault file + reload
    process.env.HIKAYA_VAULT_KEY = 'hikaya-unit-test-vault-key-32-bytes-min-2026';
    for (const f of [TEMP_FILES[1], TEMP_FILES[2]]) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    const vault = new ProviderVaultManager(TEMP_FILES[1], TEMP_FILES[2]);
    const summary = vault.setProviderKey('openai', sampleOpenAIKey);

    assert.equal(summary.configured, true);
    assert.equal(summary.keySource, 'vault');
    assert.equal(summary.ephemeralWarning, null);
    assert.equal(summary.maskedKey, 'sk-p••••7654');
    assert.equal(JSON.stringify(summary).includes(sampleOpenAIKey), false);

    const vaultFileText = fs.readFileSync(TEMP_FILES[1], 'utf-8');
    assert.equal(vaultFileText.includes(sampleOpenAIKey), false);

    const reloaded = new ProviderVaultManager(TEMP_FILES[1], TEMP_FILES[2]);
    assert.equal(reloaded.getResolvedApiKey('openai').key, sampleOpenAIKey);
    assert.equal(reloaded.getProviderSummary('openai').maskedKey, 'sk-p••••7654');
    assert.deepEqual(
      reloaded.listProviderSummaries().map((p) => p.id),
      ['gemini', 'openai'],
    );

    const afterDelete = reloaded.deleteProviderKey('openai');
    assert.equal(afterDelete.maskedKey, null);
  } finally {
    if (savedVaultKey !== undefined) process.env.HIKAYA_VAULT_KEY = savedVaultKey;
    else delete process.env.HIKAYA_VAULT_KEY;
  }
});

test('Unified AI Router error classification handles Gemini & OpenAI missing keys, invalid keys, billing, and rate limits', async () => {
  assert.deepEqual(resolveProviderChoice('both'), ['gemini', 'openai']);
  assert.deepEqual(resolveProviderChoice('all'), ['gemini', 'openai']);

  const savedOpenAIKey = process.env.OPENAI_API_KEY;
  const savedGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    assert.equal(formatOpenAIError(new Error('missing')).status, 503);
    assert.equal(classifyGeminiError(new Error('missing')).category, 'missing_key');

    process.env.OPENAI_API_KEY = 'sk-test-placeholder-for-unit-test';
    assert.equal(formatOpenAIError({ status: 401 }).status, 401);
    assert.equal(formatOpenAIError({ status: 429 }).status, 429);
    assert.equal(formatOpenAIError({ code: 'ETIMEDOUT' }).status, 504);

    process.env.GEMINI_API_KEY = 'AIza-placeholder-for-unit-test';
    assert.equal(classifyGeminiError({ status: 401 }).category, 'invalid_key');
    assert.equal(classifyGeminiError({ status: 429 }).category, 'quota_exceeded');
    assert.equal(classifyGeminiError({ status: 503 }).category, 'transient');

    delete process.env.OPENAI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    const unified = await runUnifiedAI({
      provider: 'both',
      task: 'summarize',
      prompt: 'لخص الفكرة التالية.',
    });
    assert.equal(unified.results.length, 2);
    for (const res of unified.results) {
      assert.equal(res.ok, false);
      assert.equal(res.statusCode, 503);
      assert.ok(res.error && res.error.length > 0);
    }
  } finally {
    if (savedOpenAIKey !== undefined) process.env.OPENAI_API_KEY = savedOpenAIKey;
    else delete process.env.OPENAI_API_KEY;
    if (savedGeminiKey !== undefined) process.env.GEMINI_API_KEY = savedGeminiKey;
    else delete process.env.GEMINI_API_KEY;
  }
});

test('AUTOMATIC PROVIDER FAILOVER switches Gemini <-> OpenAI, retries transient safely, deduplicates, and pauses/resumes', async () => {
  for (const f of TEMP_FILES.slice(1)) {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  const vault = new ProviderVaultManager(TEMP_FILES[1], TEMP_FILES[2]);
  vault.setProviderKey('gemini', 'AIza-sim-test-key-1111');
  vault.setProviderKey('openai', 'sk-sim-test-key-3333');
  vault.updatePrioritySettings({
    primaryProvider: 'gemini',
    fallbackProvider: 'openai',
    autoFailoverEnabled: true,
    maxTransientRetries: 1,
  });

  // 1) Gemini hits quota_exceeded -> fails over directly to OpenAI -> succeeds
  const calls1: string[] = [];
  const res1 = await runMultiProviderWithFailover(
    {
      provider: 'auto',
      task: 'write',
      prompt: 'مشهد افتتاحي',
      idempotencyKey: 'sim-failover-1',
    },
    {
      vault,
      executor: async (pid, _req, model) => {
        calls1.push(pid);
        if (pid === 'gemini') {
          return {
            provider: pid,
            ok: false,
            model,
            statusCode: 429,
            errorCategory: 'quota_exceeded',
            error: 'Gemini quota exceeded',
            latencyMs: 5,
          };
        }
        return {
          provider: pid,
          ok: true,
          model,
          text: `Succeeded via ${pid}`,
          latencyMs: 12,
        };
      },
    },
  );
  assert.deepEqual(calls1, ['gemini', 'openai']);
  assert.equal(res1.usedProvider, 'openai');
  assert.equal(res1.failoverUsed, true);

  // 2) Idempotency deduplication avoids re-running same key
  const dedupRes = await runMultiProviderWithFailover(
    {
      provider: 'auto',
      task: 'write',
      prompt: 'مشهد افتتاحي',
      idempotencyKey: 'sim-failover-1',
    },
    {
      vault,
      executor: async () => {
        throw new Error('Should not execute duplicate paid request');
      },
    },
  );
  assert.equal(dedupRes.deduplicated, true);
  assert.equal(dedupRes.usedProvider, 'openai');

  // 3) Reverse priority: OpenAI transient error retries once then fails over to Gemini
  vault.updatePrioritySettings({
    primaryProvider: 'openai',
    fallbackProvider: 'gemini',
    maxTransientRetries: 1,
  });
  const calls3: string[] = [];
  const res3 = await runMultiProviderWithFailover(
    {
      provider: 'auto',
      task: 'analyze',
      prompt: 'تحليل التناقضات',
      idempotencyKey: 'sim-failover-3',
    },
    {
      vault,
      bypassIdempotency: true,
      executor: async (pid, _req, model) => {
        calls3.push(pid);
        if (pid === 'openai') {
          return {
            provider: pid,
            ok: false,
            model,
            statusCode: 503,
            errorCategory: 'transient',
            error: 'OpenAI 503 temporary overload',
            latencyMs: 3,
          };
        }
        return {
          provider: pid,
          ok: true,
          model,
          text: 'Recovered on Gemini',
          latencyMs: 8,
        };
      },
    },
  );
  assert.deepEqual(calls3, ['openai', 'openai', 'gemini']);
  assert.equal(res3.usedProvider, 'gemini');
  assert.equal(res3.failoverUsed, true);

  // 4) Both fail -> saves PausedTaskRecord -> resumePausedTask completes it on recovery
  const allFail = await runMultiProviderWithFailover(
    {
      provider: 'auto',
      task: 'review',
      prompt: 'مراجعة نهائية',
      idempotencyKey: 'sim-pause-4',
    },
    {
      vault,
      bypassIdempotency: true,
      executor: async (pid, _req, model) => ({
        provider: pid,
        ok: false,
        model,
        statusCode: 402,
        errorCategory: 'billing',
        error: `${pid} billing limit`,
        latencyMs: 2,
      }),
    },
  );
  assert.equal(allFail.usedProvider, 'none');
  assert.ok(allFail.pausedTask);
  assert.equal(allFail.pausedTask?.status, 'paused');

  const resumed = await resumePausedTask(allFail.pausedTask!.id, {
    vault,
    executor: async (pid, _req, model) => ({
      provider: pid,
      ok: true,
      model,
      text: `Resumed on ${pid}`,
      latencyMs: 5,
    }),
  });
  assert.equal(resumed.usedProvider, 'openai');
  assert.equal(vault.getPausedTask(allFail.pausedTask!.id)?.status, 'resumed');
});

test('Real FFmpeg VideoEngine renders single-scene MP4 and full-episode MP4 with audio, Arabic subtitles, QC verification, and ZIP bundling', async () => {
  const store = new ProjectStore(TEMP_FILES[0]);
  const project = store.listProjects()[0];
  assert.ok(project);
  const episode = project.episodes[0];
  assert.ok(episode);

  // 1) Single-scene MP4 video render (with burned Arabic subtitles)
  const scene1 = episode.scenes[0];
  const sceneVideo = renderAnimeVideoMP4({
    project,
    episode,
    sceneId: scene1.id,
    subtitleLang: 'ar',
  });
  const sceneFilePath = path.join(GENERATED_VIDEOS_DIR, sceneVideo.fileName);
  CREATED_TEST_VIDEOS.push(sceneFilePath);

  assert.equal(sceneVideo.scope, 'scene');
  assert.equal(sceneVideo.sceneId, scene1.id);
  assert.ok(fs.existsSync(sceneFilePath));
  const sceneProbe = probeVideoFile(sceneFilePath);
  assert.equal(sceneProbe.valid, true);
  assert.equal(sceneProbe.width, 1280);
  assert.equal(sceneProbe.height, 720);
  assert.equal(sceneProbe.hasAudioTrack, true);
  assert.ok(sceneProbe.durationSec >= 2);
  assert.ok(sceneProbe.fileSizeBytes > 5000);

  // 2) Full-episode MP4 video render (with English subtitles)
  const episodeVideo = renderAnimeVideoMP4({
    project,
    episode,
    subtitleLang: 'en',
  });
  const epFilePath = path.join(GENERATED_VIDEOS_DIR, episodeVideo.fileName);
  CREATED_TEST_VIDEOS.push(epFilePath);

  assert.equal(episodeVideo.scope, 'episode');
  assert.ok(fs.existsSync(epFilePath));
  const epProbe = probeVideoFile(epFilePath);
  assert.equal(epProbe.valid, true);
  assert.equal(epProbe.width, 1280);
  assert.equal(epProbe.height, 720);
  assert.equal(epProbe.hasAudioTrack, true);
  assert.ok(epProbe.durationSec > sceneProbe.durationSec);

  // 3) QC engine checks (15 checks) verify rendered files on disk, timing integrity, and detect missing asset URLs
  episode.renderedVideos = [sceneVideo, episodeVideo];
  const search = new KnowledgeSearch(path.resolve('data/knowledge.json'));
  const continuity = new ContinuityEngine(search);
  const qc = new QualityControlEngine(continuity);
  const report = qc.evaluateEpisode(project, episode);
  assert.equal(report.checks.length, 15);
  assert.equal(report.checks.find((c) => c.code === 'QC-12')?.passed, true);
  assert.equal(report.checks.find((c) => c.code === 'QC-15')?.passed, true);

  const brokenEp = structuredClone(episode);
  brokenEp.scenes[0].shots[0].generatedImageUrl = '/api/media/images/does_not_exist_999.png';
  brokenEp.scenes[0].dialogues[0].durationSec = -2;
  const brokenReport = qc.evaluateEpisode(project, brokenEp);
  const qc12 = brokenReport.checks.find((c) => c.code === 'QC-12');
  const qc06 = brokenReport.checks.find((c) => c.code === 'QC-06');
  assert.equal(qc12?.passed, false);
  assert.ok(Array.isArray(qc12?.suggestions) && qc12.suggestions.length > 0);
  assert.equal(qc06?.passed, false);

  // 4) ZIP export bundles scripts, trilingual SRTs, and rendered MP4s
  const zipBuf = await createProjectBundleZip(project);
  assert.ok(Buffer.isBuffer(zipBuf));
  const zip = await JSZip.loadAsync(zipBuf);
  assert.ok(zip.file('project.json'));
  assert.ok(zip.file(`episodes/S${episode.seasonNumber}E${episode.episodeNumber}/subtitles_ar.srt`));
  assert.ok(
    zip.file(
      `episodes/S${episode.seasonNumber}E${episode.episodeNumber}/videos/${episodeVideo.fileName}`,
    ),
  );
});

test('ImageEngine and VoiceEngine honestly error when Gemini/OpenAI keys are not configured', async () => {
  const savedGemini = process.env.GEMINI_API_KEY;
  const savedOpenAI = process.env.OPENAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;

  try {
    const store = new ProjectStore(TEMP_FILES[0]);
    const project = store.listProjects()[0];
    await assert.rejects(
      () =>
        generateStudioImageAsset({
          project,
          targetType: 'character',
          targetId: project.characters[0].id,
          prompt: 'Test anime character portrait',
        }),
      /مفتاح|المزودات/,
    );
    await assert.rejects(
      () =>
        synthesizeDialogueVoice({
          text: 'مرحباً',
          language: 'ar',
          voiceName: 'Charon',
        }),
      /مفتاح|تعذر/,
    );
  } finally {
    if (savedGemini !== undefined) process.env.GEMINI_API_KEY = savedGemini;
    if (savedOpenAI !== undefined) process.env.OPENAI_API_KEY = savedOpenAI;
  }
});

test('Resumable 15-stage Anime Pipeline pauses on failure, supports stage retry/resume, and produces MP4 + ZIP', async () => {
  for (const f of TEMP_FILES.slice(1)) {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  const savedGemini = process.env.GEMINI_API_KEY;
  const savedOpenAI = process.env.OPENAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;

  try {
    const store = new ProjectStore(TEMP_FILES[0]);
    const project = store.listProjects()[0];
    assert.ok(project);

    const vault = new ProviderVaultManager(TEMP_FILES[1], TEMP_FILES[2]);
    const stageExecutions: Record<string, number> = {};

    const failingExecutor: ProviderExecutorFn = async (pid, req, model) => {
      const stage = req.stage || 'unknown';
      stageExecutions[stage] = (stageExecutions[stage] || 0) + 1;

      // Fail at Stage 4 (Screenplay Engine) across all providers
      if (stage === 'Screenplay Engine') {
        return {
          provider: pid,
          ok: false,
          model,
          statusCode: 429,
          errorCategory: 'quota_exceeded',
          error: 'Simulated quota failure at screenplay stage',
          latencyMs: 2,
        };
      }
      return {
        provider: pid,
        ok: true,
        model,
        text: `Output for ${stage} via ${pid}`,
        latencyMs: 5,
      };
    };

    const pausedRun = await executeResumableAnimePipeline(project, undefined, {
      vault,
      executor: failingExecutor,
      renderVideo: false,
    });

    assert.equal(pausedRun.status, 'paused');
    assert.equal(pausedRun.stages.length, 15);
    assert.equal(pausedRun.currentStageIndex, 3);
    assert.equal(pausedRun.stages[0].status, 'completed'); // Story Intelligence
    assert.equal(pausedRun.stages[1].status, 'completed'); // Character Engine
    assert.equal(pausedRun.stages[2].status, 'completed'); // Continuity Engine
    assert.equal(pausedRun.stages[3].status, 'paused'); // Screenplay Engine

    const callsBeforeResume = { ...stageExecutions };

    // Retry from paused stage (index 3) with healthy executor + real FFmpeg renderVideo: true
    const completedRun = await executeResumableAnimePipeline(project, pausedRun, {
      vault,
      retryStageIndex: 3,
      renderVideo: true,
      subtitleLang: 'ar',
      executor: async (pid, req, model) => {
        const stage = req.stage || 'unknown';
        stageExecutions[stage] = (stageExecutions[stage] || 0) + 1;
        return {
          provider: pid,
          ok: true,
          model,
          text: `Resumed output for ${stage} via ${pid}`,
          latencyMs: 4,
        };
      },
    });

    assert.equal(completedRun.status, 'completed');
    assert.equal(completedRun.completionPercent, 100);
    assert.equal(stageExecutions['Story Intelligence'], callsBeforeResume['Story Intelligence']);
    assert.equal(stageExecutions['Character Engine'], callsBeforeResume['Character Engine']);
    assert.ok(stageExecutions['Screenplay Engine'] > callsBeforeResume['Screenplay Engine']);

    // Image & Voice stages skip honestly when no API keys exist
    assert.equal(
      completedRun.stages.find((s) => s.stage === 'image_generation')?.status,
      'skipped_unavailable',
    );
    assert.equal(
      completedRun.stages.find((s) => s.stage === 'voice_tts')?.status,
      'skipped_unavailable',
    );

    // Stage 12 (editing_render) produced real MP4 video on disk
    assert.ok(completedRun.artifacts.renderedVideoUrl);
    const renderedFile = path.join(
      GENERATED_VIDEOS_DIR,
      path.basename(completedRun.artifacts.renderedVideoUrl!),
    );
    CREATED_TEST_VIDEOS.push(renderedFile);
    assert.ok(fs.existsSync(renderedFile));
    assert.equal(probeVideoFile(renderedFile).valid, true);
    assert.ok(completedRun.artifacts.exportZipUrl);
  } finally {
    if (savedGemini !== undefined) process.env.GEMINI_API_KEY = savedGemini;
    else delete process.env.GEMINI_API_KEY;
    if (savedOpenAI !== undefined) process.env.OPENAI_API_KEY = savedOpenAI;
    else delete process.env.OPENAI_API_KEY;
  }
});

test('Arabic + Japanese phoneme-estimated LipSync detects script and yields honest mode metadata', () => {
  const arRes = generateVisemeAnalysis('أين تقع مملكة سبأ يا ليلى؟', 4, 'neutral');
  assert.equal(arRes.mode, 'phoneme_estimated');
  assert.equal(arRes.detectedScript, 'arabic');
  assert.ok(arRes.visemes.length >= 4);
  assert.ok(arRes.accuracyNote.includes('تقديرية'));

  const jaRes = generateVisemeAnalysis('これがサバ王国の地図か', 3.5, 'shout');
  assert.equal(jaRes.mode, 'phoneme_estimated');
  assert.equal(jaRes.detectedScript, 'japanese');
  assert.ok(jaRes.visemes.length >= 4);
});

test('AI Art Director and AI Script Reviewer perform non-destructive project & episode reviews', async () => {
  const store = new ProjectStore(TEMP_FILES[0]);
  const project = store.listProjects()[0];
  assert.ok(project);
  const beforeJson = JSON.stringify(project);

  const artReview = await reviewProjectArtDirection(project, { includeAiCritique: false });
  assert.equal(artReview.nonDestructive, true);
  assert.equal(artReview.projectId, project.id);
  assert.ok(artReview.visualScore >= 20 && artReview.visualScore <= 100);
  assert.ok(artReview.colorHarmonyNotes.length >= 1);

  const scriptReview = await reviewEpisodeScript(project, project.episodes[0], {
    includeAiCritique: false,
  });
  assert.equal(scriptReview.nonDestructive, true);
  assert.equal(scriptReview.episodeId, project.episodes[0].id);
  assert.ok(scriptReview.scriptScore >= 25 && scriptReview.scriptScore <= 100);
  assert.ok(scriptReview.pacingSummary.length > 10);

  // Confirm neither review mutated the project object
  assert.equal(JSON.stringify(project), beforeJson);
});

test('LocalModelBridge inspects hikaya_model.pt read-only, infers safely, and gates retraining behind approval', () => {
  const status = getLocalModelStatus();
  assert.equal(status.modelFileExists, true);
  assert.equal(status.tokenizerExists, true);
  assert.equal(status.weightsProtected, true);
  assert.ok(status.vocabSize > 10);
  assert.ok(status.modelSizeBytes > 1000);

  const infer = runLocalModelInference('أين تقع اليمن؟');
  assert.ok(infer.tokens.length >= 2);
  assert.ok(infer.tokenIds.length >= 2);
  assert.ok(infer.outputText.length > 5);

  const blockedPlan = prepareTrainingPlan({ approved: false, epochs: 2 });
  assert.equal(blockedPlan.allowed, false);
  assert.equal(blockedPlan.requiresApproval, true);
  assert.equal(blockedPlan.executed, false);
});

test('Encrypted Backup V2 AES-256-GCM + SHA-256 verification rejects wrong passphrases and tampering, and ExportManifest checksums bundle', () => {
  const store = new ProjectStore(TEMP_FILES[0]);
  const project = store.listProjects()[0];
  assert.ok(project);

  const manifest = buildExportManifest(project, []);
  assert.equal(manifest.qcBlocked, false);
  assert.ok(manifest.totalFiles >= 8);
  assert.ok(manifest.entries.every((e) => e.sha256.length === 64));

  const enc = buildEncryptedBackupEnvelope(project, 'ShebaSecret#2026');
  assert.equal(enc.format, 'HIKAYA-ENCRYPTED-BACKUP-V2');
  assert.equal(enc.cipher, 'aes-256-gcm');
  assert.equal(enc.secretsExcluded, true);
  assert.equal(enc.ciphertext.includes(project.title), false);

  const restored = decryptAndVerifyBackupEnvelope(enc, 'ShebaSecret#2026');
  assert.equal(restored.encrypted, true);
  assert.equal(restored.project.id, project.id);

  assert.throws(() => decryptAndVerifyBackupEnvelope(enc, 'WrongPass#999'), /كلمة المرور|فك تشفير/);

  const tampered = { ...enc, ciphertext: `${enc.ciphertext.slice(0, -4)}AAAA` };
  assert.throws(() => decryptAndVerifyBackupEnvelope(tampered, 'ShebaSecret#2026'), /فك تشفير|SHA-256/);
});

test('Security guards block SSRF private/loopback IPs, isolate workspaces, scrub audit logs, and revoke tokens', () => {
  assert.equal(validateExternalHttpUrl('http://127.0.0.1:8188').valid, false);
  assert.equal(validateExternalHttpUrl('http://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validateExternalHttpUrl('http://10.0.0.5:8000').valid, false);
  assert.equal(validateExternalHttpUrl('http://localhost:8080').valid, false);
  assert.equal(validateExternalHttpUrl('ftp://example.com').valid, false);
  assert.equal(validateExternalHttpUrl('https://gpu.example-studio.com/worker').valid, true);

  assert.equal(canAccessProject('ws-alpha', { isAdmin: false, workspaceId: 'ws-alpha' }), true);
  assert.equal(canAccessProject('ws-alpha', { isAdmin: false, workspaceId: 'ws-beta' }), false);
  assert.equal(canAccessProject('ws-alpha', { isAdmin: true, workspaceId: 'ws-beta' }), true);

  assert.equal(validateUploadedBackupPayload({ format: 'UNKNOWN' }).valid, false);
  assert.equal(validateUploadedBackupPayload({ format: 'HIKAYA-ENCRYPTED-BACKUP-V2' }).valid, true);

  const logger = new SecurityAuditLogger(TEMP_FILES[4]);
  const ev = logger.record({
    action: 'test_scrub',
    outcome: 'allowed',
    actor: 'admin',
    details: 'Checking metadata scrubbing',
    meta: { provider: 'openai', apiKey: 'sk-must-not-appear', secretToken: 'tok-hidden' },
  });
  assert.equal(JSON.stringify(ev).includes('sk-must-not-appear'), false);
  assert.equal(JSON.stringify(ev).includes('tok-hidden'), false);

  const authMgr = new StudioAdminAuthManager(TEMP_FILES[5]);
  const tok = authMgr.claimFirstAdmin('AdminPass#2026');
  assert.equal(authMgr.verifyToken(tok).valid, true);
  authMgr.revokeToken(tok);
  assert.equal(authMgr.verifyToken(tok).valid, false);
});

test('ProjectStore organizes per-project dirs, imports legacy JSON, and Pipeline honors pre-execution budget limit', async () => {
  for (const f of [TEMP_FILES[1], TEMP_FILES[2]]) {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  const store = new ProjectStore(TEMP_FILES[0]);
  const starter = store.listProjects()[0];
  assert.ok(fs.existsSync(path.join(store.getOrganizedProjectDir(starter.id), 'project.json')));

  const imported = store.importLegacyProject(
    { id: 'proj-legacy-v1', title: 'أسطورة ذمار القديمة', genre: 'دراما تاريخية' },
    'ws-custom',
  );
  assert.equal(imported.ownerWorkspaceId, 'ws-custom');
  assert.equal(store.listProjects('ws-other', false).some((p) => p.id === imported.id), false);
  assert.equal(store.listProjects('ws-custom', false).some((p) => p.id === imported.id), true);

  const vault = new ProviderVaultManager(TEMP_FILES[1], TEMP_FILES[2]);
  vault.recordUsageEvent({
    provider: 'openai',
    operation: 'image',
    model: 'gpt-image-1',
    projectId: imported.id,
    success: true,
  });
  imported.budgetConfig = {
    maxEstimatedUsd: 0.01,
    warnAtRatio: 0.8,
    blockWhenExceeded: true,
  };

  let executorCalls = 0;
  const blockedRun = await executeResumableAnimePipeline(imported, undefined, {
    vault,
    renderVideo: false,
    executor: async (pid, _req, model) => {
      executorCalls += 1;
      return { provider: pid, ok: true, model, text: 'should not run', latencyMs: 1 };
    },
  });
  assert.equal(executorCalls, 0);
  assert.equal(blockedRun.status, 'paused');
  assert.equal(blockedRun.stages[0].errorCategory, 'budget_exceeded');
});

test('Encrypted ZIP bundles omit plaintext project JSON and decrypt cleanly, and upload validator blocks prototype pollution & traversal', async () => {
  const store = new ProjectStore(TEMP_FILES[0]);
  const project = store.listProjects()[0];
  assert.ok(project);

  const encZipBuf = await createProjectBundleZip(project, {
    encryptPassphrase: 'ZipVaultPass#2026',
  });
  const zip = await JSZip.loadAsync(encZipBuf);
  assert.equal(zip.file('project.json'), null);
  assert.equal(zip.file('characters.json'), null);
  const encEntry = zip.file('encrypted_project_bundle_v2.enc.json');
  assert.ok(encEntry);

  const encEnvelope = JSON.parse(await encEntry.async('string'));
  assert.equal(encEnvelope.format, 'HIKAYA-ENCRYPTED-BACKUP-V2');
  const decrypted = decryptAndVerifyBackupEnvelope(encEnvelope, 'ZipVaultPass#2026');
  assert.equal(decrypted.project.id, project.id);

  // Prototype pollution check (via JSON.parse preserving __proto__ property)
  const protoPayload = JSON.parse('{"format":"HIKAYA-PROJECT-BACKUP-V1","__proto__":{"polluted":true}}');
  const protoCheck = validateUploadedBackupPayload(protoPayload);
  assert.equal(protoCheck.valid, false);

  const traversalCheck = validateUploadedBackupPayload({
    format: 'HIKAYA-PROJECT-BACKUP-V1',
    project: { imageUrl: '../../etc/passwd' },
  });
  assert.equal(traversalCheck.valid, false);
});

test('HIKAYA Local Model Benchmark, Story/Episode local drafting, and Arabic normalization work end-to-end', () => {
  const benchmark = evaluateLocalModelQuality();
  assert.ok(benchmark.totalCases >= 3);
  assert.ok(benchmark.passedCases >= 2);
  assert.ok(benchmark.vocabCoveragePct > 0);
  assert.ok(benchmark.honestCapabilitySummary.includes('Gemini'));

  // Diacritics/hamza normalization in local inference
  const normalizedInfer = runLocalModelInference('أَيْنَ تَقَعُ مَمْلَكَةُ سَبَأٍ؟');
  assert.ok(normalizedInfer.outputText.length > 10);

  const localSeries = generateSeriesWithLocalModel(
    'رحلة باحثة يمنية لاكتشاف أسرار سد مأرب القديم',
    'تاريخي ومغامرة',
    'حارسات مأرب',
  );
  assert.equal(localSeries.title, 'حارسات مأرب');
  assert.equal(localSeries.episodes.length, 1);
  assert.ok(localSeries.episodes[0].scenes.length >= 3);

  const localEp2 = generateEpisodeWithLocalModel(localSeries, 2, 'اكتشاف النقش المفقود داخل المعبد');
  assert.equal(localEp2.episodeNumber, 2);
  assert.ok(localEp2.scenes.length >= 2);
});

test('AI Script Reviewer detects plot holes, weak/repetitive scenes, and duplicate dialogue lines without mutating script', async () => {
  const store = new ProjectStore(TEMP_FILES[0]);
  const project = structuredClone(store.listProjects()[0]);
  assert.ok(project);

  // Introduce unresolved event dependency, near-duplicate adjacent scenes, and repeated dialogue
  project.continuity.eventDependencies.push({
    eventId: 'evt-unresolved',
    dependsOnEventId: 'evt-missing-prerequisite',
  });
  const ep = project.episodes[0];
  const baseScene = structuredClone(ep.scenes[0]);
  baseScene.id = 'sc-weak-dup';
  baseScene.sceneNumber = ep.scenes.length + 1;
  baseScene.summary = 'نفس السطر المتكرر في المشهد السابق بالضبط لتكرار الأحداث.';
  baseScene.dialogues = [
    { ...baseScene.dialogues[0], id: 'dlg-dup-1', arabicSubtitle: 'علينا حماية الخريطة القديمة الآن.' },
    { ...baseScene.dialogues[0], id: 'dlg-dup-2', arabicSubtitle: 'علينا حماية الخريطة القديمة الآن.' },
  ];
  const baseSceneCopy = structuredClone(baseScene);
  baseSceneCopy.id = 'sc-weak-dup-2';
  baseSceneCopy.sceneNumber = ep.scenes.length + 2;
  baseSceneCopy.shots = [];
  ep.scenes.push(baseScene, baseSceneCopy);

  const beforeJson = JSON.stringify(ep);
  const review = await reviewEpisodeScript(project, ep, { includeAiCritique: false });
  assert.equal(JSON.stringify(ep), beforeJson);
  assert.ok(review.issues.some((i) => i.category === 'plot_hole'));
  assert.ok(review.issues.some((i) => i.category === 'weak_scene'));
  assert.ok(review.issues.some((i) => i.category === 'dialogue'));
});

test('Admin vs Member RBAC rejects member role on admin middleware with 403 while permitting auth-if-configured on member workspace', () => {
  const authPath = path.resolve('data/.hikaya_admin_auth_rbac_test.json');
  TEMP_FILES.push(authPath);
  if (fs.existsSync(authPath)) fs.unlinkSync(authPath);

  const authMgr = new StudioAdminAuthManager(authPath);
  const adminTok = authMgr.claimFirstAdmin('StrongAdmin#2026');
  const memberTok = authMgr.issueToken('member', 'ws-team-1');

  assert.equal(authMgr.verifyToken(adminTok).role, 'admin');
  assert.equal(authMgr.verifyToken(memberTok).role, 'member');
  assert.equal(authMgr.verifyToken(memberTok).workspaceId, 'ws-team-1');

  const requireAdmin = createRequireAdminMiddleware(authMgr);
  const requireAuth = createRequireAuthIfConfiguredMiddleware(authMgr);

  const makeMockRes = () => {
    const out: { statusCode: number; body: any } = { statusCode: 200, body: null };
    return {
      out,
      status(code: number) {
        out.statusCode = code;
        return this;
      },
      json(payload: any) {
        out.body = payload;
        return this;
      },
    };
  };

  // Unauthenticated -> 401 on admin & auth-if-configured
  const unauthRes = makeMockRes();
  let nextCalled = false;
  requireAdmin({ header: () => undefined, method: 'PUT', path: '/api/test' } as any, unauthRes as any, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(unauthRes.out.statusCode, 401);

  // Member -> 403 on admin-only, allowed on workspace member auth
  const memberAdminRes = makeMockRes();
  requireAdmin(
    { header: (k: string) => (k.toLowerCase() === 'authorization' ? `Bearer ${memberTok}` : undefined), method: 'PUT', path: '/api/test' } as any,
    memberAdminRes as any,
    () => {
      nextCalled = true;
    },
  );
  assert.equal(nextCalled, false);
  assert.equal(memberAdminRes.out.statusCode, 403);

  const memberAllowedRes = makeMockRes();
  requireAuth(
    { header: (k: string) => (k.toLowerCase() === 'authorization' ? `Bearer ${memberTok}` : undefined), method: 'POST', path: '/api/ai/run' } as any,
    memberAllowedRes as any,
    () => {
      nextCalled = true;
    },
  );
  assert.equal(nextCalled, true);

  // Admin -> passes requireAdmin
  nextCalled = false;
  const adminRes = makeMockRes();
  requireAdmin(
    { header: (k: string) => (k.toLowerCase() === 'authorization' ? `Bearer ${adminTok}` : undefined), method: 'PUT', path: '/api/test' } as any,
    adminRes as any,
    () => {
      nextCalled = true;
    },
  );
  assert.equal(nextCalled, true);
});

test('END-TO-END FULL ANIME PRODUCTION CYCLE: New Project -> Storyboard -> Continuity -> LipSync -> FFmpeg MP4 -> Trilingual SRT -> QC -> Encrypted ZIP -> Backup/Snapshot Restore', async () => {
  const e2eStorePath = path.resolve('data/studio_projects_e2e_test.json');
  TEMP_FILES.push(
    e2eStorePath,
    path.resolve('data/studio_projects_e2e_test_meta.db'),
  );
  TEMP_DIRS.push(path.resolve('data/studio_projects_e2e_test_dirs'));
  if (fs.existsSync(e2eStorePath)) fs.unlinkSync(e2eStorePath);

  const store = new ProjectStore(e2eStorePath);

  // 1) Create brand-new series from idea via HIKAYA Local StoryEngine
  const createdProject = generateSeriesWithLocalModel(
    'حارسات سد مأرب يعثرن على البوابة المفقودة في شبه الجزيرة العربية',
    'خيال تاريخي ومغامرة',
    'أسرار سد مأرب',
  );
  createdProject.ownerWorkspaceId = 'ws-e2e-prod';
  store.saveProject(createdProject);
  assert.ok(createdProject.snapshots && createdProject.snapshots.length >= 1, 'Expected auto-snapshot on initial save');

  // 2) Verify Character Consistency Profiles & Storyboard Shots
  assert.ok(createdProject.characters.length >= 2);
  for (const ch of createdProject.characters) {
    assert.ok(ch.referenceSheet.palette.primary.startsWith('#'));
    assert.ok(ch.voiceProfile.geminiVoiceName.length > 0);
  }

  // 3) Generate Episode 2 & augment Storyboard/Screenplay
  const ep2 = generateEpisodeWithLocalModel(
    createdProject,
    2,
    'مواجهة حارس النقش الذهبي داخل قاعة الخرائط السفلية',
  );
  createdProject.episodes.push(ep2);
  const manualSnap = store.createSnapshot(createdProject.id, 'Pre-Production Freeze');
  store.saveProject(createdProject);

  // 4) Continuity Audit + Non-Destructive AI Script Reviewer + AI Art Director
  const search = new KnowledgeSearch(path.resolve('data/knowledge.json'));
  const continuity = new ContinuityEngine(search);
  const contIssues = continuity.auditEpisode(createdProject, ep2);
  assert.ok(Array.isArray(contIssues));

  const scriptReview = await reviewEpisodeScript(createdProject, ep2, { includeAiCritique: false });
  assert.equal(scriptReview.nonDestructive, true);
  assert.ok(scriptReview.scriptScore >= 30);

  const artReview = await reviewProjectArtDirection(createdProject, {
    episodeId: ep2.id,
    includeAiCritique: false,
  });
  assert.equal(artReview.nonDestructive, true);
  assert.ok(artReview.visualScore >= 20);

  // 5) Arabic + Japanese Lip-Sync Viseme Assignment
  for (const sc of ep2.scenes) {
    for (const dlg of sc.dialogues) {
      const lip = generateVisemeAnalysis(dlg.arabicSubtitle || dlg.japaneseText, dlg.durationSec, dlg.emotion);
      assert.ok(lip.visemes.length >= 3);
      dlg.visemes = lip.visemes;
    }
  }

  // 6) Render Real FFmpeg MP4 Video for Episode 2
  const renderedMp4 = renderAnimeVideoMP4({
    project: createdProject,
    episode: ep2,
    subtitleLang: 'ar',
  });
  const mp4DiskPath = path.join(GENERATED_VIDEOS_DIR, renderedMp4.fileName);
  CREATED_TEST_VIDEOS.push(mp4DiskPath);
  assert.ok(fs.existsSync(mp4DiskPath));
  const probed = probeVideoFile(mp4DiskPath);
  assert.equal(probed.valid, true);
  assert.equal(probed.hasAudioTrack, true);
  assert.equal(probed.width, 1280);
  assert.equal(probed.height, 720);
  ep2.renderedVideos = [renderedMp4];

  // 7) Trilingual RTL/LTR Subtitles SRT Generation
  const srtAr = buildEpisodeSubtitlesSRT(ep2, 'ar', undefined, { rtlArabic: true });
  const srtEn = buildEpisodeSubtitlesSRT(ep2, 'en', undefined, { rtlArabic: false });
  const srtJa = buildEpisodeSubtitlesSRT(ep2, 'ja', undefined, { rtlArabic: false });
  assert.ok(srtAr.includes('00:00:'));
  assert.ok(srtAr.includes('\u202B'));
  assert.ok(srtEn.includes('-->'));
  assert.ok(srtJa.includes('-->'));

  // 8) Run 15-Check QC & Export Manifest
  const qc = new QualityControlEngine(continuity);
  const qcReport = qc.evaluateEpisode(createdProject, ep2);
  ep2.qcReport = qcReport;
  assert.equal(qcReport.checks.length, 15);
  assert.equal(qcReport.checks.find((c) => c.code === 'QC-15')?.passed, true);

  store.saveProject(createdProject);
  const manifest = buildExportManifest(createdProject, qcReport.checks.filter((c) => c.status === 'FAIL').map((c) => c.label));
  assert.ok(manifest.totalFiles >= 8);
  assert.ok(manifest.entries.every((e) => e.sha256.length === 64));

  // 9) Encrypted ZIP Export + Encrypted Backup V2 Roundtrip Restore
  const zipBuffer = await createProjectBundleZip(createdProject, { encryptPassphrase: 'ProductionCycle#2026' });
  const zip = await JSZip.loadAsync(zipBuffer);
  assert.ok(zip.file('encrypted_project_bundle_v2.enc.json'));
  assert.ok(zip.file(`episodes/S${ep2.seasonNumber}E${ep2.episodeNumber}/videos/${renderedMp4.fileName}`));

  const encBackup = store.exportEncryptedProjectBackup(createdProject.id, 'MasterVaultPass#2026');
  const restoredProject = store.restoreProjectBackup(encBackup, 'MasterVaultPass#2026', 'ws-e2e-restored');
  assert.equal(restoredProject.title, 'أسرار سد مأرب');
  assert.equal(restoredProject.episodes.length, 2);
  assert.equal(restoredProject.ownerWorkspaceId, 'ws-e2e-restored');

  // 10) Verify Manual Snapshot Restoration works cleanly
  const rolledBack = store.restoreSnapshot(createdProject.id, manualSnap.id);
  assert.equal(rolledBack.id, createdProject.id);
  assert.ok(rolledBack.revisions?.some((r) => r.action === 'snapshot_restored'));
});

after(() => {
  for (const file of [...TEMP_FILES, ...CREATED_TEST_VIDEOS]) {
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  }
  for (const dir of TEMP_DIRS) {
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
