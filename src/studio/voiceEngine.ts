import { getEnvConfig } from './envConfig.ts';
import { classifyGeminiError, getGeminiClient, isGeminiConfigured } from './geminiClient.ts';
import { classifyOpenAIError, getOpenAIClient, isOpenAIConfigured } from './openaiClient.ts';
import { providerVault } from './providerVault.ts';
import type { DialogueLine, Episode, ManagedProviderId } from './types.ts';

export type SpeechLanguage = 'ja' | 'ar' | 'en';

export interface SynthesizedSpeechResult {
  audioBase64: string;
  mimeType: string;
  modelUsed: string;
  providerUsed: ManagedProviderId;
  failoverUsed: boolean;
  language: SpeechLanguage;
}

const EMOTION_STYLE_MAP: Record<string, string> = {
  neutral: 'Natural anime voice acting, clear studio diction',
  angry: 'Intense, angry anime voice acting with sharp dramatic projection',
  sad: 'Melancholic, emotional anime voice acting with soft trembling breath',
  happy: 'Bright, energetic, warm anime voice acting',
  fear: 'Tense, breathless, frightened anime voice acting',
  whisper: 'Quiet, intimate, secretive whispered anime dialogue',
  shout: 'Powerful, heroic shouting anime battle voice acting',
};

const LANG_LABEL_MAP: Record<SpeechLanguage, string> = {
  ja: 'Japanese',
  ar: 'Arabic',
  en: 'English',
};

const GEMINI_TO_OPENAI_VOICE: Record<
  'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr',
  'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer'
> = {
  Charon: 'onyx',
  Fenrir: 'echo',
  Puck: 'fable',
  Kore: 'nova',
  Zephyr: 'shimmer',
};

async function synthesizeViaGemini(
  text: string,
  voiceName: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr',
  emotion: string,
  language: SpeechLanguage,
): Promise<{ audioBase64: string; mimeType: string; modelUsed: string }> {
  const ai = getGeminiClient();
  const cfg = getEnvConfig();
  const style = `${LANG_LABEL_MAP[language]} — ${EMOTION_STYLE_MAP[emotion] ?? EMOTION_STYLE_MAP.neutral}`;

  const response = await ai.models.generateContent({
    model: cfg.geminiTtsModel,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text,
            speechMetadata: { style },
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
  });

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

async function synthesizeViaOpenAI(
  text: string,
  voiceName: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr',
): Promise<{ audioBase64: string; mimeType: string; modelUsed: string }> {
  const client = getOpenAIClient();
  const mappedVoice = GEMINI_TO_OPENAI_VOICE[voiceName] ?? 'alloy';
  const mp3Response = await client.audio.speech.create({
    model: 'tts-1',
    voice: mappedVoice,
    input: text,
    response_format: 'wav',
  });
  const arrayBuffer = await mp3Response.arrayBuffer();
  const base64 = Buffer.from(arrayBuffer).toString('base64');
  if (!base64) {
    throw new Error('لم يُرجع OpenAI TTS بيانات صوتية صالحة.');
  }
  return {
    audioBase64: base64,
    mimeType: 'audio/wav',
    modelUsed: 'tts-1',
  };
}

export async function synthesizeDialogueVoice(options: {
  text: string;
  voiceName: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  emotion: string;
  language?: SpeechLanguage;
  preferredProvider?: 'auto' | ManagedProviderId;
}): Promise<SynthesizedSpeechResult> {
  const language: SpeechLanguage = options.language ?? 'ja';
  const priority = providerVault.getPrioritySettings();
  const primary =
    options.preferredProvider && options.preferredProvider !== 'auto'
      ? options.preferredProvider
      : priority.primaryProvider;
  const fallback: ManagedProviderId = primary === 'gemini' ? 'openai' : 'gemini';
  const order: ManagedProviderId[] = priority.autoFailoverEnabled ? [primary, fallback] : [primary];

  const errors: string[] = [];
  for (let idx = 0; idx < order.length; idx += 1) {
    const pid = order[idx];
    const summary = providerVault.getProviderSummary(pid);
    if (!summary.enabled) continue;
    if (pid === 'gemini' && !isGeminiConfigured()) {
      errors.push('Gemini: مفتاح غير مضبوط');
      continue;
    }
    if (pid === 'openai' && !isOpenAIConfigured()) {
      errors.push('OpenAI: مفتاح غير مضبوط');
      continue;
    }

    try {
      const res =
        pid === 'gemini'
          ? await synthesizeViaGemini(options.text, options.voiceName, options.emotion, language)
          : await synthesizeViaOpenAI(options.text, options.voiceName);
      providerVault.recordAttemptOutcome(pid, { ok: true });
      return {
        ...res,
        providerUsed: pid,
        failoverUsed: idx > 0,
        language,
      };
    } catch (err) {
      const classified = pid === 'gemini' ? classifyGeminiError(err) : classifyOpenAIError(err);
      providerVault.recordAttemptOutcome(pid, {
        ok: false,
        errorCategory: classified.category,
        errorMessage: classified.message,
      });
      errors.push(`${pid}: ${classified.message}`);
    }
  }

  throw new Error(
    errors.length > 0
      ? `تعذر توليد الصوت عبر مزودي TTS المتاحين: ${errors.join(' | ')}`
      : 'يرجى إضافة مفتاح Google Gemini أو OpenAI ChatGPT وتفعيل المزود لتوليد الصوت.',
  );
}

// Backward-compatible wrapper preserving existing signature
export async function synthesizeJapaneseDialogue(
  japaneseText: string,
  voiceName: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr',
  emotion: string,
): Promise<SynthesizedSpeechResult> {
  return synthesizeDialogueVoice({
    text: japaneseText,
    voiceName,
    emotion,
    language: 'ja',
  });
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
  sceneIdFilter?: string,
): string {
  const lines: string[] = [];
  let index = 1;
  let cursorSec = 0;

  const targetScenes = sceneIdFilter
    ? episode.scenes.filter((s) => s.id === sceneIdFilter)
    : episode.scenes;

  for (const scene of targetScenes) {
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
