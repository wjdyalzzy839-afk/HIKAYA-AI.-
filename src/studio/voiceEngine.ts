import { getEnvConfig } from './envConfig.ts';
import {
  classifyGeminiError,
  getGeminiClient,
  isGeminiConfigured,
  withRetry,
} from './geminiClient.ts';
import { classifyOpenAIError, getOpenAIClient, isOpenAIConfigured } from './openaiClient.ts';
import { providerVault } from './providerVault.ts';
import type { DialogueLine, DubbedAudioTrack, Episode, ManagedProviderId } from './types.ts';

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

function validateAudioPayload(base64Data: string, mimeType: string): void {
  const buf = Buffer.from(base64Data, 'base64');
  if (buf.length < 256) {
    throw new Error('بيانات الصوت المستلمة غير صالحة أو قصيرة جداً.');
  }
  const head = buf.subarray(0, 12).toString('ascii');
  if (mimeType.includes('wav') && !head.startsWith('RIFF') && buf.length < 1024) {
    throw new Error('ملف WAV المستلم تالف أو فارغ.');
  }
}

async function synthesizeViaGemini(
  text: string,
  voiceName: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr',
  emotion: string,
  language: SpeechLanguage,
): Promise<{ audioBase64: string; mimeType: string; modelUsed: string }> {
  const ai = getGeminiClient();
  const cfg = getEnvConfig();
  const style = `${LANG_LABEL_MAP[language]} — ${EMOTION_STYLE_MAP[emotion] ?? EMOTION_STYLE_MAP.neutral}`;

  const response = await withRetry(
    () =>
      ai.models.generateContent({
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
      }),
    2,
  );

  const inline = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  if (!inline?.data) {
    throw new Error('لم يُرجع نموذج Gemini TTS بيانات صوتية صالحة.');
  }
  const mimeType = inline.mimeType || 'audio/wav';
  validateAudioPayload(inline.data, mimeType);

  return {
    audioBase64: inline.data,
    mimeType,
    modelUsed: cfg.geminiTtsModel,
  };
}

async function synthesizeViaOpenAI(
  text: string,
  voiceName: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr',
): Promise<{ audioBase64: string; mimeType: string; modelUsed: string }> {
  const client = getOpenAIClient();
  const mappedVoice = GEMINI_TO_OPENAI_VOICE[voiceName] ?? 'alloy';
  const wavResponse = await withRetry(
    () =>
      client.audio.speech.create({
        model: 'tts-1',
        voice: mappedVoice,
        input: text,
        response_format: 'wav',
      }),
    2,
  );
  const arrayBuffer = await wavResponse.arrayBuffer();
  const base64 = Buffer.from(arrayBuffer).toString('base64');
  validateAudioPayload(base64, 'audio/wav');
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
  projectId?: string;
  episodeId?: string;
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
      providerVault.recordUsageEvent({
        provider: pid,
        operation: 'voice',
        model: res.modelUsed,
        projectId: options.projectId,
        episodeId: options.episodeId,
        success: true,
      });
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
      providerVault.recordUsageEvent({
        provider: pid,
        operation: 'voice',
        model: pid === 'gemini' ? getEnvConfig().geminiTtsModel : 'tts-1',
        projectId: options.projectId,
        episodeId: options.episodeId,
        success: false,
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

export async function dubDialoguePreservingOriginal(options: {
  dialogue: DialogueLine;
  targetLanguage: SpeechLanguage;
  voiceName: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  preferredProvider?: 'auto' | ManagedProviderId;
  projectId?: string;
  episodeId?: string;
}): Promise<DubbedAudioTrack> {
  const { dialogue, targetLanguage } = options;
  const textToSpeak =
    targetLanguage === 'ar'
      ? dialogue.arabicSubtitle || dialogue.japaneseText
      : targetLanguage === 'en'
        ? dialogue.englishSubtitle || dialogue.japaneseText
        : dialogue.japaneseText;

  const res = await synthesizeDialogueVoice({
    text: textToSpeak,
    voiceName: options.voiceName,
    emotion: dialogue.emotion,
    language: targetLanguage,
    preferredProvider: options.preferredProvider,
    projectId: options.projectId,
    episodeId: options.episodeId,
  });

  const track: DubbedAudioTrack = {
    language: targetLanguage,
    audioBase64: res.audioBase64,
    mimeType: res.mimeType,
    providerUsed: res.providerUsed,
    modelUsed: res.modelUsed,
    createdAt: new Date().toISOString(),
  };

  // Strictly preserve original dialogue.audioBase64 while storing dubbed version in dubbedTracks
  const existing = (dialogue.dubbedTracks ?? []).filter((t) => t.language !== targetLanguage);
  dialogue.dubbedTracks = [...existing, track];
  return track;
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
  options?: { rtlArabic?: boolean },
): string {
  const lines: string[] = [];
  let index = 1;
  let cursorSec = 0;

  const useRtl = options?.rtlArabic ?? episode.rtlSubtitles ?? true;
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
      const start =
        typeof d.startSecOffset === 'number' && d.startSecOffset >= 0
          ? cursorSec + d.startSecOffset
          : lineCursor;
      const end = start + Math.max(1, d.durationSec);
      const rawLine =
        language === 'ar'
          ? `${d.characterName}: ${d.arabicSubtitle}`
          : language === 'en'
            ? `${d.characterName}: ${d.englishSubtitle}`
            : `${d.characterName}: ${d.japaneseText}`;

      const text = language === 'ar' && useRtl ? `\u202B${rawLine}\u202C` : rawLine;

      lines.push(
        `${index}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${text}\n`,
      );
      index += 1;
      lineCursor = Math.max(lineCursor, end);
    }

    cursorSec += Math.max(sceneDuration, lineCursor - cursorSec);
  }

  return lines.join('\n');
}
