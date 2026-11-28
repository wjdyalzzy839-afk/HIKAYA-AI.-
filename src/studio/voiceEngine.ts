import { getEnvConfig } from './envConfig.ts';
import { getGeminiClient, withRetry } from './geminiClient.ts';
import type { DialogueLine, Episode } from './types.ts';

export interface SynthesizedSpeechResult {
  audioBase64: string;
  mimeType: string;
  modelUsed: string;
}

const EMOTION_STYLE_MAP: Record<string, string> = {
  neutral: 'Natural Japanese anime voice acting, clear studio diction',
  angry: 'Intense, angry Japanese anime voice acting with sharp dramatic projection',
  sad: 'Melancholic, emotional Japanese anime voice acting with soft trembling breath',
  happy: 'Bright, energetic, warm Japanese anime voice acting',
  fear: 'Tense, breathless, frightened Japanese anime voice acting',
  whisper: 'Quiet, intimate, secretive whispered Japanese anime dialogue',
  shout: 'Powerful, heroic shouting Japanese anime battle voice acting',
};

export async function synthesizeJapaneseDialogue(
  japaneseText: string,
  voiceName: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr',
  emotion: string,
): Promise<SynthesizedSpeechResult> {
  const ai = getGeminiClient();
  const cfg = getEnvConfig();
  const style = EMOTION_STYLE_MAP[emotion] ?? EMOTION_STYLE_MAP.neutral;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: cfg.geminiTtsModel,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: japaneseText,
              speechMetadata: {
                style,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    }),
  );

  const inline = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  if (!inline?.data) {
    throw new Error('لم يُرجع نموذج Gemini TTS بيانات صوتية صالحة.');
  }

  return {
    audioBase64: inline.data,
    mimeType: inline.mimeType || 'audio/wav',
    modelUsed: cfg.geminiTtsModel,
  };
}

function formatSrtTimestamp(seconds: number): string {
  const msTotal = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(msTotal / 3600000);
  const mins = Math.floor((msTotal % 3600000) / 60000);
  const secs = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function buildEpisodeSubtitlesSRT(
  episode: Episode,
  language: 'ar' | 'en' | 'ja',
): string {
  const lines: string[] = [];
  let index = 1;
  let cursorSec = 0;

  for (const scene of episode.scenes) {
    const sceneDuration = Math.max(
      scene.shots.reduce((acc, s) => acc + s.durationSec, 0),
      scene.dialogues.reduce((acc, d) => acc + d.durationSec, 0),
    );

    let lineCursor = cursorSec;
    for (const d of scene.dialogues as DialogueLine[]) {
      const start = lineCursor;
      const end = lineCursor + Math.max(1, d.durationSec);
      const text =
        language === 'ar'
          ? `${d.characterName}: ${d.arabicSubtitle}`
          : language === 'en'
            ? `${d.characterName}: ${d.englishSubtitle}`
            : `${d.characterName}: ${d.japaneseText}`;

      lines.push(
        `${index}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${text}\n`,
      );
      index += 1;
      lineCursor = end;
    }

    cursorSec += Math.max(sceneDuration, lineCursor - cursorSec);
  }

  return lines.join('\n');
}
