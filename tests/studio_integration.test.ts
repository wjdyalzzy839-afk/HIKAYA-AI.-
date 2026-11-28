import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after } from 'node:test';
import { resolveProviderChoice, runUnifiedAI } from '../src/studio/aiRouter.ts';
import { getEnvConfig, getSafeEnvStatus } from '../src/studio/envConfig.ts';
import { formatOpenAIError } from '../src/studio/openaiClient.ts';
import { AnswerEvaluator } from '../src/hikaya/answerEvaluator.ts';
import { KnowledgeManager } from '../src/hikaya/knowledgeManager.ts';
import { KnowledgeSearch } from '../src/hikaya/knowledgeSearch.ts';
import { validateKnowledge } from '../src/hikaya/knowledgeValidator.ts';
import { HikayaMemory } from '../src/hikaya/memoryStore.ts';
import { KnowledgeQA } from '../src/hikaya/qaEngine.ts';
import { sourceQualityReport } from '../src/hikaya/sourceQuality.ts';
import { HikayaTokenizer } from '../src/hikaya/tokenizer.ts';
import { ContinuityEngine } from '../src/studio/continuityEngine.ts';
import { createProjectBundleZip } from '../src/studio/exportEngine.ts';
import { generateVisemeTimeline } from '../src/studio/lipSyncEngine.ts';
import { ProjectStore } from '../src/studio/projectStore.ts';
import { QualityControlEngine } from '../src/studio/qcEngine.ts';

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

test('HIKAYA-STUDIO-GOOGLE-V5 Continuity, LipSync, QC, and ZIP Export work end-to-end', async () => {
  const store = new ProjectStore(path.resolve('data/studio_projects_test.json'));
  const project = store.listProjects()[0];
  assert.ok(project);
  const episode = project.episodes[0];
  assert.ok(episode);

  const visemes = generateVisemeTimeline('Kore ga inishie no chizu ka', 3.0, 'neutral');
  assert.ok(visemes.length > 5);

  const search = new KnowledgeSearch(path.resolve('data/knowledge.json'));
  const continuity = new ContinuityEngine(search);
  const issues = continuity.auditEpisode(project, episode);
  assert.ok(Array.isArray(issues));

  // Verify knowledge leak detection catches unrevealed facts
  const badEpisode = structuredClone(episode);
  badEpisode.scenes[0].requiredKnowledgeFacts.push('سر لم يُكشف بعد');
  const leakIssues = continuity.auditEpisode(project, badEpisode);
  assert.ok(leakIssues.some((i) => i.category === 'knowledge_leak'));

  const qc = new QualityControlEngine(continuity);
  const report = qc.evaluateEpisode(project, episode);
  assert.equal(report.checks.length, 11);
  assert.ok(report.overallScore > 50);

  const zipBuf = await createProjectBundleZip(project);
  assert.ok(Buffer.isBuffer(zipBuf));
  assert.ok(zipBuf.length > 500);
});

after(() => {
  const testStorePath = path.resolve('data/studio_projects_test.json');
  if (fs.existsSync(testStorePath)) {
    fs.unlinkSync(testStorePath);
  }
});

test('Environment config sets safe defaults, ephemeral internal secret, and never leaks secrets', () => {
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

test('Unified AI Router and OpenAI error formatter handle routing, rate limits, and missing keys honestly', async () => {
  assert.deepEqual(resolveProviderChoice('openai'), ['openai']);
  assert.deepEqual(resolveProviderChoice('gemini'), ['gemini']);
  assert.deepEqual(resolveProviderChoice('both'), ['openai', 'gemini']);

  const savedOpenAIKey = process.env.OPENAI_API_KEY;
  const savedGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    assert.equal(formatOpenAIError(new Error('missing')).status, 503);

    process.env.OPENAI_API_KEY = 'sk-test-placeholder-for-unit-test';
    assert.equal(formatOpenAIError({ status: 401 }).status, 401);
    assert.equal(formatOpenAIError({ status: 429 }).status, 429);
    assert.equal(formatOpenAIError({ code: 'ETIMEDOUT' }).status, 504);

    delete process.env.OPENAI_API_KEY;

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
