import { getEnvConfig } from './envConfig.ts';
import { providerVault } from './providerVault.ts';
import type { AIProviderInfo } from './types.ts';

export class AIProviderManager {
  listProviders(): AIProviderInfo[] {
    const cfg = getEnvConfig();
    const geminiSummary = providerVault.getProviderSummary('gemini');
    const openaiSummary = providerVault.getProviderSummary('openai');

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
        id: 'gemini-hydrogen-story',
        name: 'Google Gemini (Story, World, Screenplay & Failover)',
        capability: 'story',
        modelId: geminiSummary.selectedModel,
        runtime: 'google_free_api',
        available: geminiSummary.enabled && geminiSummary.configured,
        requiresPaidApproval: false,
        requiresGpu: false,
        notes: geminiSummary.configured
          ? 'نشط عبر الخادم مع دعم التحويل التلقائي إلى OpenAI عند اللزوم.'
          : 'أضف المفتاح في لوحة AI Providers Management أو Secrets.',
      },
      {
        id: 'openai-chatgpt-unified',
        name: 'OpenAI ChatGPT (Story, Analysis, Rewrite, JSON & Failover)',
        capability: 'story',
        modelId: openaiSummary.selectedModel,
        runtime: 'google_free_api',
        available: openaiSummary.enabled && openaiSummary.configured,
        requiresPaidApproval: false,
        requiresGpu: false,
        notes: openaiSummary.configured
          ? 'نشط عبر حزمة openai الرسمية للسيناريوهات والتحليل والمراجعة مع Failover.'
          : 'أضف المفتاح في لوحة AI Providers Management أو Secrets.',
      },
      {
        id: 'voice-tts-multilingual',
        name: 'Multilingual Anime TTS (Gemini TTS + OpenAI TTS Failover)',
        capability: 'voice_tts',
        modelId: `${cfg.geminiTtsModel} / tts-1`,
        runtime: 'google_free_api',
        available:
          (geminiSummary.enabled && geminiSummary.configured) ||
          (openaiSummary.enabled && openaiSummary.configured),
        requiresPaidApproval: false,
        requiresGpu: false,
        notes: 'توليد صوت فعلي باليابانية والعربية والإنجليزية مع الحفاظ على هوية صوت الشخصية.',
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
        notes: 'تحويل الحوار والمقاطع الصوتية إلى إطارات حركة شفاه A/I/U/E/O/M.',
      },
      {
        id: 'cloud-image-generation',
        name: 'Real AI Image Engine (Gemini Image / OpenAI gpt-image-1)',
        capability: 'image',
        modelId: 'gemini-3.1-flash-lite-image / gpt-image-1',
        runtime:
          (geminiSummary.enabled && geminiSummary.configured) ||
          (openaiSummary.enabled && openaiSummary.configured)
            ? 'google_free_api'
            : 'paid_api_locked',
        available:
          (geminiSummary.enabled && geminiSummary.configured) ||
          (openaiSummary.enabled && openaiSummary.configured),
        requiresPaidApproval: true,
        requiresGpu: false,
        notes:
          'يتصل بمزود توليد الصور الحقيقي عند طلب المستخدم لتثبيت مرجع الشخصيات والمواقع واللقطات (يتطلب مفتاحاً مفعّلاً).',
      },
      {
        id: 'ffmpeg-server-renderer',
        name: 'Server FFmpeg Scene & Episode Video Renderer (H.264 MP4 + Subtitles)',
        capability: 'editing_export',
        modelId: 'ffmpeg-4.4.2-libx264',
        runtime: 'local_nodejs',
        available: true,
        requiresPaidApproval: false,
        requiresGpu: false,
        notes:
          'تصيير فيديو MP4 فعلي للمشاهد أو الحلقات الكاملة مع حركة الكاميرا، دمج الصوت، وحرق الترجمة (AR/EN/JA) بدون GPU.',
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
        notes: 'محرك معاينة تفاعلية فورية على المتصفح مع تعبيرات الوجه والشفاه وتصدير WebM.',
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
        notes: 'توليد موسيقى خلفية ومؤثرات بيئية خالية من حقوق الملكية داخل المتصفح والخادم.',
      },
      {
        id: 'gemini-omni-video-paid',
        name: 'Neural Diffusion Video (Gemini Omni / External AnimateDiff GPU)',
        capability: 'animation',
        modelId: 'gemini-omni-1.2-flash / external-gpu',
        runtime: 'external_gpu_required',
        available: false,
        requiresPaidApproval: true,
        requiresGpu: true,
        notes:
          'توليد حركة عصبية كاملة عبر Diffusion/AnimateDiff يتطلب GPU خارجي أو موافقة خدمة فيديو سحابية مدفوعة؛ التصيير المتاح حالياً هو Animatic MP4/WebM عبر FFmpeg وCanvas.',
      },
    ];
  }
}
