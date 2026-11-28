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

export function generateVisemeTimeline(
  japaneseOrRomaji: string,
  durationSec: number,
  emotion = 'neutral',
): VisemeFrame[] {
  const source = (japaneseOrRomaji || '').trim().toLowerCase();
  const totalMs = Math.max(800, Math.round(durationSec * 1000));
  const tokens: VisemeFrame['viseme'][] = [];

  for (const ch of source) {
    if (ch in VOWEL_MAP) {
      tokens.push(VOWEL_MAP[ch]);
    } else if (ch === ' ' || ch === '、' || ch === '。' || ch === ',' || ch === '.') {
      tokens.push('REST');
    }
  }

  if (tokens.length === 0) {
    tokens.push('A', 'E', 'O', 'M', 'A', 'REST');
  } else {
    tokens.push('REST');
  }

  const stepMs = Math.max(60, Math.floor(totalMs / tokens.length));
  const emotionBoost = emotion === 'shout' || emotion === 'angry' ? 1.15 : emotion === 'whisper' ? 0.55 : 1;

  return tokens.map((viseme, idx) => ({
    timeMs: idx * stepMs,
    durationMs: stepMs,
    viseme,
    openness: Math.min(1, Math.round(OPENNESS_BY_VISEME[viseme] * emotionBoost * 100) / 100),
    emotion,
  }));
}
