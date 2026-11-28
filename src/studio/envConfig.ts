import crypto from 'node:crypto';

export type DefaultAIProviderMode = 'auto' | 'gemini' | 'openai';

// In-memory cryptographic fallback for internal app signing/vault encryption (never written to disk)
const RUNTIME_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

export const OFFICIAL_OPENAI_BASE_URL = 'https://api.openai.com/v1';

function normalizeOpenAIBaseUrl(raw?: string): string {
  const candidate = raw?.trim();
  if (!candidate) return OFFICIAL_OPENAI_BASE_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    // Fall back to official endpoint if malformed
  }
  return OFFICIAL_OPENAI_BASE_URL;
}

export interface SafeEnvStatus {
  port: number;
  host: string;
  nodeEnv: string;
  geminiConfigured: boolean;
  openaiConfigured: boolean;
  internalSecretSource: 'env' | 'ephemeral_memory';
  geminiTextModel: string;
  geminiTtsModel: string;
  openaiModel: string;
  openaiBaseUrl: string;
  defaultProvider: DefaultAIProviderMode;
}

export function getEnvConfig() {
  const parsedPort = Number(process.env.PORT || 3000);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3000;
  const host = process.env.HOST?.trim() || '0.0.0.0';
  const nodeEnv = process.env.NODE_ENV?.trim() || 'development';

  const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const openaiApiKey = process.env.OPENAI_API_KEY?.trim() || '';
  const openaiBaseUrl = normalizeOpenAIBaseUrl(process.env.OPENAI_BASE_URL);

  const geminiTextModel = process.env.GEMINI_TEXT_MODEL?.trim() || 'gemini-4-hydrogen';
  const geminiTtsModel = process.env.GEMINI_TTS_MODEL?.trim() || 'gemini-3.8-flash-lite-tts';
  const openaiModel = process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';

  const rawDefault = process.env.DEFAULT_AI_PROVIDER?.trim();
  const defaultProvider: DefaultAIProviderMode =
    rawDefault === 'gemini' || rawDefault === 'openai' ? rawDefault : 'auto';

  const appSessionSecret =
    process.env.HIKAYA_VAULT_KEY?.trim() ||
    process.env.APP_SESSION_SECRET?.trim() ||
    RUNTIME_SESSION_SECRET;
  const internalSecretSource: 'env' | 'ephemeral_memory' =
    process.env.HIKAYA_VAULT_KEY?.trim() || process.env.APP_SESSION_SECRET?.trim()
      ? 'env'
      : 'ephemeral_memory';

  return {
    port,
    host,
    nodeEnv,
    geminiApiKey,
    openaiApiKey,
    openaiBaseUrl,
    geminiTextModel,
    geminiTtsModel,
    openaiModel,
    defaultProvider,
    appSessionSecret,
    internalSecretSource,
  };
}

export function getSafeEnvStatus(): SafeEnvStatus {
  const cfg = getEnvConfig();
  return {
    port: cfg.port,
    host: cfg.host,
    nodeEnv: cfg.nodeEnv,
    geminiConfigured: cfg.geminiApiKey.length > 0,
    openaiConfigured: cfg.openaiApiKey.length > 0,
    internalSecretSource: cfg.internalSecretSource,
    geminiTextModel: cfg.geminiTextModel,
    geminiTtsModel: cfg.geminiTtsModel,
    openaiModel: cfg.openaiModel,
    openaiBaseUrl: cfg.openaiBaseUrl,
    defaultProvider: cfg.defaultProvider,
  };
}
