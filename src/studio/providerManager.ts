import { getEnvConfig } from './envConfig.ts';
import { isGeminiConfigured } from './geminiClient.ts';
import { isOpenAIConfigured } from './openaiClient.ts';
import type { AIProviderInfo } from './types.ts';

export class AIProviderManager {
  listProviders(): AIProviderInfo[] {
    const cfg = getEnvConfig();
    const geminiReady = isGeminiConfigured();
    const openaiReady = isOpenAIConfigured();

    return [
      {
        id: 'hikaya-knowledge-local',
        name: 'HIKAYA Knowledge & Continuity Core',
        capability: 'knowledge',
        modelId: 'hikaya-ts-engine-v0.3',
        runtime: 'local_nodejs',
        available: true,
        requiresPaidApproval: false,
        requiresGpu: false,
        notes: 'محرك البحث العربي وإدارة المعرفة والمصادر والذاكرة والمُقطِّع اللغوي الأصلي.',
      },
      {
        id: 'openai-chatgpt-unified',
        name: 'OpenAI ChatGPT (Story, Analysis, Rewrite, Summarize & JSON)',
        capability: 'story',
        modelId: cfg.openaiModel,
        runtime: 'google_free_api',
        available: openaiReady,
        requiresPaidApproval: false,
        requiresGpu: false,
        notes: openaiReady
          ? 'نشط عبر الخادم الخلفي باستخدام حزمة openai الرسمية لقراءة البيانات والتحليل والكتابة والسيناريوهات.'
          : 'يتطلب ضبط OPENAI_API_KEY في Secrets بالخادم.',
      },
      {
        id: 'gemini-hydrogen-story',
        name: 'Google Gemini (Story, World, Screenplay & QC)',
        capability: 'story',
        modelId: cfg.geminiTextModel,
        runtime: 'google_free_api',
        available: geminiReady,
        requiresPaidApproval: false,
        requiresGpu: false,
        notes: geminiReady
          ? 'نشط عبر الخادم لتوليد القصص والعوالم والشخصيات والسيناريوهات ومراجعة الاستمرارية.'
          : 'يتطلب ضبط GEMINI_API_KEY في Secrets بالخادم.',
      },
      {
        id: 'gemini-hydrogen-screenplay',
        name: 'Google Gemini (Screenplay & Storyboard)',
        capability: 'screenplay',
        modelId: cfg.geminiTextModel,
        runtime: 'google_free_api',
        available: geminiReady,
        requiresPaidApproval: false,
        requiresGpu: false,
        notes: 'تقطيع المشاهد واللقطات وحركات الكاميرا والحوار الياباني والترجمة العربية.',
      },
      {
        id: 'gemini-tts-japanese',
        name: 'Google Gemini TTS (Japanese Voice Acting)',
        capability: 'voice_tts',
        modelId: cfg.geminiTtsModel,
        runtime: 'google_free_api',
        available: geminiReady,
        requiresPaidApproval: false,
        requiresGpu: false,
        notes: 'توليد صوت WAV حقيقي للشخصيات اليابانية عبر الخادم.',
      },
      {
        id: 'hikaya-mora-lipsync',
        name: 'HIKAYA Japanese Mora Lip-Sync Engine',
        capability: 'lipsync',
        modelId: 'mora-viseme-v1',
        runtime: 'local_nodejs',
        available: true,
        requiresPaidApproval: false,
        requiresGpu: false,
        notes: 'تحويل المقاطع الصوتية اليابانية والروماجي إلى إطارات حركة شفاه A/I/U/E/O/M.',
      },
      {
        id: 'browser-canvas-anime',
        name: 'HIKAYA Browser Cel-Anime & Keyframe Engine',
        capability: 'animation',
        modelId: 'canvas-2d-animatic-v1',
        runtime: 'browser_engine',
        available: true,
        requiresPaidApproval: false,
        requiresGpu: false,
        notes: 'محرك تحريك تفاعلي على المتصفح بدون GPU: تعبيرات الوجه، حركة الشفاه، الكاميرا، وتصدير WebM.',
      },
      {
        id: 'browser-webaudio-sfx',
        name: 'HIKAYA Procedural Anime Audio & SFX Synth',
        capability: 'audio_sfx',
        modelId: 'webaudio-synth-v1',
        runtime: 'browser_engine',
        available: true,
        requiresPaidApproval: false,
        requiresGpu: false,
        notes: 'توليد موسيقى خلفية ومؤثرات بيئية خالية من حقوق الملكية داخل المتصفح.',
      },
      {
        id: 'gemini-image-paid',
        name: 'Gemini Image / Nano Banana (Anime Key Art)',
        capability: 'image',
        modelId: 'gemini-3.1-flash-lite-image',
        runtime: 'paid_api_locked',
        available: false,
        requiresPaidApproval: true,
        requiresGpu: false,
        notes: 'معطّل افتراضياً احتراماً لقاعدة: لا تستخدم API مدفوعًا دون موافقتك.',
      },
      {
        id: 'gemini-omni-video-paid',
        name: 'Gemini Omni Flash (AI Video Motion)',
        capability: 'animation',
        modelId: 'gemini-omni-1.2-flash',
        runtime: 'paid_api_locked',
        available: false,
        requiresPaidApproval: true,
        requiresGpu: false,
        notes: 'يتطلب مفتاح API مدفوعاً وموافقة صريحة من المستخدم.',
      },
      {
        id: 'local-ffmpeg-gpu-pipeline',
        name: 'External GPU ComfyUI / AnimateDiff / FFmpeg CLI',
        capability: 'editing_export',
        modelId: 'external-colab-gpu',
        runtime: 'external_gpu_required',
        available: false,
        requiresPaidApproval: false,
        requiresGpu: true,
        notes: 'غير متاح محلياً في حاوية Node.js بدون GPU؛ التصدير المتاح حالياً هو ZIP + WebM + SRT.',
      },
    ];
  }
}
