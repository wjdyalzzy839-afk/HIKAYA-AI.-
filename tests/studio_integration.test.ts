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
import { ContinuityEngine } from '../src/studio/continuityEngine.ts';
import { getEnvConfig, getSafeEnvStatus } from '../src/studio/envConfig.ts';
import { createProjectBundleZip } from '../src/studio/exportEngine.ts';
import { classifyGeminiError } from '../src/studio/geminiClient.ts';
import { generateStudioImageAsset } from '../src/studio/imageEngine.ts';
import { generateVisemeTimeline } from '../src/studio/lipSyncEngine.ts';
import { formatOpenAIError } from '../src/studio/openaiClient.ts';
import { executeResumableAnimePipeline } from '../src/studio/pipelineOrchestrator.ts';
import { ProjectStore } from '../src/studio/projectStore.ts';
import { ProviderVaultManager } from '../src/studio/providerVault.ts';
import { QualityControlEngine } from '../src/studio/qcEngine.ts';
import {
  GENERATED_VIDEOS_DIR,
  probeVideoFile,
  renderAnimeVideoMP4,
} from '../src/studio/videoEngine.ts';
import { synthesizeDialogueVoice } from '../src/studio/voiceEngine.ts';

const TEMP_FILES = [
  path.resolve('data/studio_projects_test.json'),
  path.resolve('data/.hikaya_vault_test.enc.json'),
  path.resolve('data/studio_providers_state_test.json'),
];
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

test('ProviderVaultManager encrypts keys with AES-256-GCM, masks summaries, reloads, and deletes cleanly', () => {
  for (const f of TEMP_FILES.slice(1)) {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  const vault = new ProviderVaultManager(TEMP_FILES[1], TEMP_FILES[2]);
  const sampleOpenAIKey = 'sk-proj-test-secret-key-987654';
  const summary = vault.setProviderKey('openai', sampleOpenAIKey);

  assert.equal(summary.configured, true);
  assert.equal(summary.keySource, 'vault');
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

  // 3) QC engine checks (13 checks) verify rendered files on disk and detect missing asset URLs
  episode.renderedVideos = [sceneVideo, episodeVideo];
  const search = new KnowledgeSearch(path.resolve('data/knowledge.json'));
  const continuity = new ContinuityEngine(search);
  const qc = new QualityControlEngine(continuity);
  const report = qc.evaluateEpisode(project, episode);
  assert.equal(report.checks.length, 13);
  assert.equal(report.checks.find((c) => c.code === 'QC-12')?.passed, true);

  const brokenEp = structuredClone(episode);
  brokenEp.scenes[0].shots[0].generatedImageUrl = '/api/media/images/does_not_exist_999.png';
  const brokenReport = qc.evaluateEpisode(project, brokenEp);
  assert.equal(brokenReport.checks.find((c) => c.code === 'QC-12')?.passed, false);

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

after(() => {
  for (const file of [...TEMP_FILES, ...CREATED_TEST_VIDEOS]) {
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  }
});
