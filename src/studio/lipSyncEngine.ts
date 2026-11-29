import type { VisemeFrame } from './types.ts';

const VOWEL_MAP: Record<string, VisemeFrame['viseme']> = {
  a: 'A',
  i: 'I',
  u: 'U',
  e: 'E',
  o: 'O',
  あ: 'A',
  ア: 'A',
  か: 'A',
  さ: 'A',
  た: 'A',
  な: 'A',
  は: 'A',
  ま: 'A',
  や: 'A',
  ら: 'A',
  わ: 'A',
  が: 'A',
  ざ: 'A',
  だ: 'A',
  ば: 'A',
  ぱ: 'A',
  い: 'I',
  イ: 'I',
  き: 'I',
  し: 'I',
  ち: 'I',
  に: 'I',
  ひ: 'I',
  み: 'I',
  り: 'I',
  ぎ: 'I',
  じ: 'I',
  び: 'I',
  ぴ: 'I',
  う: 'U',
  ウ: 'U',
  く: 'U',
  す: 'U',
  つ: 'U',
  ぬ: 'U',
  ふ: 'U',
  む: 'U',
  ゆ: 'U',
  る: 'U',
  ぐ: 'U',
  ず: 'U',
  ぶ: 'U',
  ぷ: 'U',
  え: 'E',
  エ: 'E',
  け: 'E',
  せ: 'E',
  て: 'E',
  ね: 'E',
  へ: 'E',
  め: 'E',
  れ: 'E',
  げ: 'E',
  ぜ: 'E',
  で: 'E',
  べ: 'E',
  ぺ: 'E',
  お: 'O',
  オ: 'O',
  こ: 'O',
  そ: 'O',
  と: 'O',
  の: 'O',
  ほ: 'O',
  も: 'O',
  よ: 'O',
  ろ: 'O',
  を: 'O',
  ご: 'O',
  ぞ: 'O',
  ど: 'O',
  ぼ: 'O',
  ぽ: 'O',
  ん: 'M',
  ン: 'M',
  m: 'M',
  b: 'M',
  p: 'M',
  n: 'E',
  r: 'E',
  s: 'E',
  t: 'E',
  k: 'E',
  g: 'E',
  z: 'E',
  d: 'E',
  j: 'E',
  h: 'A',
  w: 'U',
  y: 'I',
  // Arabic letters & long vowels & diacritics -> Phoneme Viseme Estimation
  ا: 'A',
  أ: 'A',
  إ: 'A',
  آ: 'A',
  ء: 'A',
  ة: 'A',
  ع: 'A',
  غ: 'A',
  ح: 'A',
  ه: 'A',
  خ: 'A',
  ق: 'O',
  ك: 'E',
  ي: 'I',
  ى: 'I',
  ئ: 'I',
  ج: 'I',
  ش: 'I',
  و: 'U',
  ؤ: 'U',
  ب: 'M',
  م: 'M',
  ف: 'M',
  ت: 'E',
  ث: 'E',
  د: 'E',
  ذ: 'E',
  ر: 'E',
  ز: 'E',
  س: 'E',
  ص: 'O',
  ض: 'O',
  ط: 'O',
  ظ: 'O',
  ل: 'E',
  ن: 'E',
  // Arabic Tashkeel (diacritics)
  '\u064E': 'A', // Fatha
  '\u064B': 'A', // Fathatan
  '\u0650': 'I', // Kasra
  '\u064D': 'I', // Kasratan
  '\u064F': 'U', // Damma
  '\u064C': 'U', // Dammatan
  '\u0652': 'REST', // Sukun
};

const OPENNESS_BY_VISEME: Record<VisemeFrame['viseme'], number> = {
  A: 0.95,
  E: 0.65,
  O: 0.8,
  I: 0.4,
  U: 0.35,
  M: 0.08,
  REST: 0.0,
};

export function detectLipSyncScript(text: string): 'arabic' | 'japanese' | 'romaji_or_latin' {
  if (/[\u0600-\u06FF]/.test(text)) return 'arabic';
  if (/[\u3040-\u30FF\u4E00-\u9FAF]/.test(text)) return 'japanese';
  return 'romaji_or_latin';
}

export function generateVisemeTimeline(
  textOrRomaji: string,
  durationSec: number,
  emotion = 'neutral',
): VisemeFrame[] {
  const source = (textOrRomaji || '').trim().toLowerCase();
  const totalMs = Math.max(800, Math.round(durationSec * 1000));
  const tokens: VisemeFrame['viseme'][] = [];

  for (const ch of source) {
    if (ch in VOWEL_MAP) {
      tokens.push(VOWEL_MAP[ch]);
    } else if (
      ch === ' ' ||
      ch === '、' ||
      ch === '。' ||
      ch === '،' ||
      ch === '؛' ||
      ch === ',' ||
      ch === '.' ||
      ch === '؟' ||
      ch === '!'
    ) {
      tokens.push('REST');
    }
  }

  if (tokens.length === 0) {
    tokens.push('A', 'E', 'O', 'M', 'A', 'REST');
  } else {
    tokens.push('REST');
  }

  // Collapse adjacent identical RESTs to keep timeline clean
  const normalized: VisemeFrame['viseme'][] = [];
  for (const tok of tokens) {
    if (tok === 'REST' && normalized[normalized.length - 1] === 'REST') {
      continue;
    }
    normalized.push(tok);
  }

  const stepMs = Math.max(60, Math.floor(totalMs / Math.max(1, normalized.length)));
  const emotionBoost =
    emotion === 'shout' || emotion === 'angry' ? 1.15 : emotion === 'whisper' ? 0.55 : 1;

  return normalized.map((viseme, idx) => ({
    timeMs: idx * stepMs,
    durationMs: stepMs,
    viseme,
    openness: Math.min(1, Math.round(OPENNESS_BY_VISEME[viseme] * emotionBoost * 100) / 100),
    emotion,
  }));
}

export function generateVisemeAnalysis(
  textOrRomaji: string,
  durationSec: number,
  emotion = 'neutral',
): {
  visemes: VisemeFrame[];
  mode: 'phoneme_estimated';
  detectedScript: 'arabic' | 'japanese' | 'romaji_or_latin';
  accuracyNote: string;
} {
  const detectedScript = detectLipSyncScript(textOrRomaji || '');
  return {
    visemes: generateVisemeTimeline(textOrRomaji, durationSec, emotion),
    mode: 'phoneme_estimated',
    detectedScript,
    accuracyNote:
      'مزامنة شفاه تقديرية مبنية على تحليل الحروف والصوائت/الفونيمات (وليست محاذاة صوتية Acoustic Wav2Lip).',
  };
}
