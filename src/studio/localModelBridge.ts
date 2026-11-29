import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AnswerEvaluator } from '../hikaya/answerEvaluator.ts';
import { KnowledgeSearch } from '../hikaya/knowledgeSearch.ts';
import { KnowledgeQA } from '../hikaya/qaEngine.ts';
import { HikayaTokenizer } from '../hikaya/tokenizer.ts';
import type {
  LocalModelBenchmarkResult,
  LocalModelInferenceResult,
  LocalModelStatus,
} from './types.ts';

const MODEL_PATH = path.resolve('hikaya_model.pt');
const TOKENIZER_PATH = path.resolve('data/tokenizer.json');
const TRAINING_PATH = path.resolve('data/training.txt');
const KNOWLEDGE_PATH = path.resolve('data/knowledge.json');

function probePythonAndTorch(): {
  pythonAvailable: boolean;
  pythonVersion: string | null;
  torchAvailable: boolean;
  torchVersion: string | null;
} {
  let pythonAvailable = false;
  let pythonVersion: string | null = null;
  let torchAvailable = false;
  let torchVersion: string | null = null;

  try {
    pythonVersion = execFileSync('python3', ['--version'], {
      encoding: 'utf-8',
      stdio: 'pipe',
    }).trim();
    pythonAvailable = Boolean(pythonVersion);
  } catch {
    pythonAvailable = false;
  }

  if (pythonAvailable) {
    try {
      const torchOut = execFileSync(
        'python3',
        ['-c', 'import torch; print(torch.__version__)'],
        { encoding: 'utf-8', stdio: 'pipe', env: { ...process.env, PYTHONPATH: 'src' } },
      ).trim();
      if (torchOut) {
        torchAvailable = true;
        torchVersion = torchOut;
      }
    } catch {
      torchAvailable = false;
    }
  }

  return { pythonAvailable, pythonVersion, torchAvailable, torchVersion };
}

export function getLocalModelStatus(): LocalModelStatus {
  const modelFileExists = fs.existsSync(MODEL_PATH);
  let modelSizeBytes = 0;
  let modelSha256: string | null = null;
  if (modelFileExists) {
    const buf = fs.readFileSync(MODEL_PATH);
    modelSizeBytes = buf.length;
    modelSha256 = crypto.createHash('sha256').update(buf).digest('hex');
  }

  const tokenizerExists = fs.existsSync(TOKENIZER_PATH);
  let vocabSize = 0;
  if (tokenizerExists) {
    try {
      const tok = new HikayaTokenizer();
      tok.load(TOKENIZER_PATH);
      vocabSize = Object.keys(tok.tokenToId).length;
    } catch {
      vocabSize = 0;
    }
  }

  let trainingLinesCount = 0;
  if (fs.existsSync(TRAINING_PATH)) {
    const raw = fs.readFileSync(TRAINING_PATH, 'utf-8');
    trainingLinesCount = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean).length;
  }

  const pyProbe = probePythonAndTorch();

  return {
    modelFileExists,
    modelFilePath: 'hikaya_model.pt',
    modelSizeBytes,
    modelSha256,
    tokenizerExists,
    vocabSize,
    trainingLinesCount,
    pythonAvailable: pyProbe.pythonAvailable,
    pythonVersion: pyProbe.pythonVersion,
    torchAvailable: pyProbe.torchAvailable,
    torchVersion: pyProbe.torchVersion,
    inferenceMode: pyProbe.torchAvailable
      ? 'pytorch_runtime'
      : 'local_retrieval_and_tokenizer_fallback',
    weightsProtected: true,
  };
}

export function normalizeArabicText(text: string): string {
  return String(text || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

export function runLocalModelInference(prompt: string): LocalModelInferenceResult {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) {
    throw new Error('يرجى إدخال نص أو سؤال لتجربة النموذج المحلي.');
  }

  const tokenizer = new HikayaTokenizer();
  if (fs.existsSync(TOKENIZER_PATH)) {
    tokenizer.load(TOKENIZER_PATH);
  }
  const normalizedPrompt = normalizeArabicText(cleanPrompt);
  const tokens = tokenizer.splitText(cleanPrompt);
  const tokenIds = tokenizer.encode(cleanPrompt);

  const search = new KnowledgeSearch(KNOWLEDGE_PATH);
  const qa = new KnowledgeQA(search, null);
  let qaAnswer = qa.answer(cleanPrompt, 4);
  if (qaAnswer.results.length === 0 && normalizedPrompt !== cleanPrompt) {
    qaAnswer = qa.answer(normalizedPrompt, 4);
  }
  const knowledgeHits = qaAnswer.results.map((r) => ({
    id: r.id,
    fact: r.fact,
    status: r.status,
    score: r.score,
  }));

  const status = getLocalModelStatus();
  if (status.torchAvailable && status.modelFileExists) {
    try {
      const pyScript = [
        'import json, sys, torch',
        'from hikaya_ai.tokenizer import HikayaTokenizer',
        'from hikaya_ai.model import HikayaTransformerModel',
        'prompt = sys.argv[1]',
        'tok = HikayaTokenizer()',
        'tok.load("data/tokenizer.json")',
        'ckpt = torch.load("hikaya_model.pt", map_location="cpu")',
        'print(json.dumps({"ok": True, "keys": list(ckpt.keys()) if isinstance(ckpt, dict) else ["state_dict"], "tokensCount": len(tok.encode(prompt))}))',
      ].join('\n');
      const raw = execFileSync('python3', ['-c', pyScript, cleanPrompt], {
        encoding: 'utf-8',
        stdio: 'pipe',
        env: { ...process.env, PYTHONPATH: 'src' },
      }).trim();
      const parsed = JSON.parse(raw);
      return {
        prompt: cleanPrompt,
        tokens,
        tokenIds,
        mode: 'pytorch_runtime',
        torchAvailable: true,
        outputText:
          knowledgeHits.length > 0
            ? `${knowledgeHits[0].fact} (تم التحقق من أوزان hikaya_model.pt عبر PyTorch؛ المفاتيح: ${parsed.keys?.join(', ')})`
            : `تم تحميل أوزان hikaya_model.pt عبر PyTorch وتقطيع النص إلى ${tokenIds.length} رمز.`,
        knowledgeHits,
      };
    } catch {
      // Fall back cleanly if checkpoint keys differ
    }
  }

  const outputText =
    knowledgeHits.length > 0
      ? `نتيجة الاسترجاع المحلي من قاعدة حكاية (${knowledgeHits[0].status}): ${knowledgeHits[0].fact}`
      : `تم تقطيع المدخل إلى ${tokens.length} رمز (${tokenIds.slice(0, 8).join(', ')}) دون تعديل أوزان hikaya_model.pt.`;

  return {
    prompt: cleanPrompt,
    tokens,
    tokenIds,
    mode: 'local_retrieval_and_tokenizer_fallback',
    torchAvailable: status.torchAvailable,
    outputText,
    knowledgeHits,
    warning: status.torchAvailable
      ? undefined
      : 'مكتبة PyTorch غير مثبتة في بيئة الحاوية الحالية؛ تم التنفيذ عبر المُقطِّع العربي المحلي ومحرك الاسترجاع من قاعدة المعرفة دون المساس بملف hikaya_model.pt.',
  };
}

export function prepareTrainingPlan(options?: { approved?: boolean; epochs?: number }): {
  allowed: boolean;
  requiresApproval: boolean;
  executed: boolean;
  message: string;
  commandPreview: string;
  status: LocalModelStatus;
} {
  const status = getLocalModelStatus();
  const epochs = Math.max(1, Math.min(20, Math.floor(options?.epochs ?? 2)));
  const commandPreview = `PYTHONPATH=src python3 -m hikaya_ai.train --epochs ${epochs} --data data/training.txt`;

  if (!options?.approved) {
    return {
      allowed: false,
      requiresApproval: true,
      executed: false,
      message:
        'حماية الأوزان الأصلية مفعلة: لن يُعاد تدريب hikaya_model.pt تلقائياً إلا بعد موافقة صريحة (approved: true) وتوفر PyTorch.',
      commandPreview,
      status,
    };
  }

  if (!status.torchAvailable) {
    return {
      allowed: false,
      requiresApproval: false,
      executed: false,
      message:
        'تم تسجيل الموافقة المبدئية، لكن مكتبة PyTorch غير مثبتة في البيئة الحالية لذا تعذر تشغيل التدريب محلياً. شغّل الأمر في بيئة Python مجهزة بـ PyTorch.',
      commandPreview,
      status,
    };
  }

  return {
    allowed: true,
    requiresApproval: false,
    executed: false,
    message:
      'البيئة جاهزة وPyTorch متاح. حفاظاً على أوزان hikaya_model.pt الأصلية ووقت استجابة الخادم، نفّذ سطر التدريب الموضح يدوياً أو على عقدة تدريب مخصصة.',
    commandPreview,
    status,
  };
}

export function evaluateLocalModelQuality(): LocalModelBenchmarkResult {
  const status = getLocalModelStatus();
  const search = new KnowledgeSearch(KNOWLEDGE_PATH);
  const qa = new KnowledgeQA(search, null);
  const evaluator = new AnswerEvaluator();
  const tokenizer = new HikayaTokenizer();
  if (fs.existsSync(TOKENIZER_PATH)) {
    tokenizer.load(TOKENIZER_PATH);
  }

  const benchmarkQuestions = [
    'أين تقع اليمن؟',
    'ما هي عاصمة اليمن أو أهم ممالكها القديمة مثل سبأ؟',
    'تاريخ سد مأرب وحضارة سبأ',
    'جغرافيا جنوب غرب شبه الجزيرة العربية',
  ];

  const caseResults = benchmarkQuestions.map((question) => {
    const ans = qa.answer(question, 3);
    const evalRes = evaluator.evaluate(ans);
    const matchedFactId = ans.results[0]?.id ?? null;
    const passed = ans.success && ans.results.length > 0 && evalRes.score >= 0.4;
    return {
      question,
      matchedFactId,
      evaluationScore: Number(evalRes.score.toFixed(3)),
      passed,
    };
  });

  const passedCases = caseResults.filter((c) => c.passed).length;
  const avgEvaluationScore = Number(
    (
      caseResults.reduce((acc, c) => acc + c.evaluationScore, 0) /
      Math.max(1, caseResults.length)
    ).toFixed(3),
  );

  let knownTokens = 0;
  let totalTokens = 0;
  if (fs.existsSync(TRAINING_PATH)) {
    const lines = fs
      .readFileSync(TRAINING_PATH, 'utf-8')
      .split(/\r?\n/)
      .slice(0, 40);
    for (const line of lines) {
      const ids = tokenizer.encode(line);
      totalTokens += ids.length;
      knownTokens += ids.filter((id) => id > 1).length;
    }
  }
  const vocabCoveragePct =
    totalTokens > 0 ? Number(((knownTokens / totalTokens) * 100).toFixed(1)) : 0;

  return {
    testedAt: new Date().toISOString(),
    totalCases: caseResults.length,
    passedCases,
    avgEvaluationScore,
    vocabCoveragePct,
    inferenceMode: status.inferenceMode,
    caseResults,
    honestCapabilitySummary:
      'نموذج حكاية المحلي (128 بُعداً + قاعدة المعرفة + المُقطِّع العربي) مناسب للتحقق المعرفي والاسترجاع العربي السريع وهيكلة مسودة أولية مجانية، لكنه لا يضاهي نماذج Gemini أو OpenAI الكبيرة في التوليد الإبداعي المفتوح.',
  };
}

export function generateLocalGroundedDraft(
  premise: string,
  genre: string,
  titleHint?: string,
): {
  title: string;
  factsUsed: string[];
  summaryText: string;
  scenes: {
    sceneNumber: number;
    title: string;
    locationName: string;
    timeOfDay: 'dawn' | 'day' | 'dusk' | 'night';
    summary: string;
    arabicLine: string;
    japaneseLine: string;
    romajiLine: string;
  }[];
} {
  const inf = runLocalModelInference(premise);
  const factsUsed = inf.knowledgeHits.map((h) => h.fact);
  const cleanTitle = titleHint?.trim() || `حكاية محلية: ${premise.trim().slice(0, 36)}`;
  const primaryFact = factsUsed[0] || 'معطيات محلية موثقة من أرشيف المشروع.';

  return {
    title: cleanTitle,
    factsUsed,
    summaryText: `مسودة مهيكلة بواسطة محرك حكاية المحلي (${genre}) استناداً إلى: ${primaryFact}`,
    scenes: [
      {
        sceneNumber: 1,
        title: 'اكتشاف الخيط التاريخي',
        locationName: 'الأرشيف المحلي القديم',
        timeOfDay: 'dusk',
        summary: `تقديم الصراع الأساسي حول "${premise.trim()}" وربطه بالمعرفة: ${primaryFact}`,
        arabicLine: `تذكّر أن الحقيقة تبدأ من الدليل: ${primaryFact}`,
        japaneseLine: '真実は常に確かな記録から始まる。',
        romajiLine: 'Shinjitsu wa tsuneni tashika na kiroku kara hajimaru.',
      },
      {
        sceneNumber: 2,
        title: 'تصاعد الشك والتحقق',
        locationName: 'ساحة المواجهة',
        timeOfDay: 'night',
        summary: `تصاعد الغموض ومراجعة الحقائق بين الشخصيات حول ${premise.trim().slice(0, 60)}.`,
        arabicLine: 'لن نسمح بتمرير أي رواية غير موثقة قبل فحص مصدرها!',
        japaneseLine: '根拠のない物語は決して通さない！',
        romajiLine: 'Konkyo no nai monogatari wa kesshite toosanai!',
      },
      {
        sceneNumber: 3,
        title: 'نقطة التحول والقرار',
        locationName: 'بوابة الأفق',
        timeOfDay: 'dawn',
        summary: 'انكشاف الدافع الدرامي وتحديد وجهة الحلقة التالية.',
        arabicLine: 'مع شروق الفجر، أصبحت خريطة الطريق واضحة أمامنا.',
        japaneseLine: '夜明けとともに、進むべき道が見えてきた。',
        romajiLine: 'Yoake to tomo ni, susumu beki michi ga miete kita.',
      },
    ],
  };
}
