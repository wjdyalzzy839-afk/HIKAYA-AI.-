import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getEnvConfig } from './envConfig.ts';
import type {
  AIErrorCategory,
  FailoverPrioritySettings,
  ManagedProviderId,
  ManagedProviderSummary,
  PausedTaskRecord,
  PipelineRunState,
  ProviderAuditLogEntry,
  ProviderQuotaInfo,
} from './types.ts';

interface EncryptedSecretPayload {
  iv: string;
  tag: string;
  ciphertext: string;
  maskedKey: string;
  updatedAt: string;
}

interface EncryptedVaultFile {
  version: number;
  secrets: Partial<Record<ManagedProviderId, EncryptedSecretPayload>>;
}

interface ProviderRuntimeMetrics {
  enabled: boolean;
  selectedModel: string;
  lastCheckedAt: string | null;
  lastConnectionStatus: 'untested' | 'connected' | 'error';
  lastErrorCategory: AIErrorCategory | null;
  lastErrorMessage: string | null;
  quotaInfo: ProviderQuotaInfo | null;
  requestCount: number;
  successCount: number;
  failureCount: number;
}

interface NonSecretProviderStateFile {
  providers: Record<ManagedProviderId, ProviderRuntimeMetrics>;
  priority: FailoverPrioritySettings;
  auditLogs: ProviderAuditLogEntry[];
  pausedTasks: PausedTaskRecord[];
  pipelineRuns: PipelineRunState[];
}

export const PROVIDER_MODELS: Record<
  ManagedProviderId,
  { id: string; label: string; tier: 'speed' | 'balanced' | 'quality' }[]
> = {
  gemini: [
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (سريع ومتوازن — AI Studio)', tier: 'balanced' },
    { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite (سرعة وتكلفة منخفضة)', tier: 'speed' },
    { id: 'gemini-4-neon', label: 'Gemini 4 Neon (جودة واستنتاج متقدم — Paid)', tier: 'quality' },
  ],
  openai: [
    { id: 'gpt-4o-mini', label: 'GPT-4o Mini (سريع واقتصادي ويدعم JSON)', tier: 'speed' },
    { id: 'gpt-4o', label: 'GPT-4o (متوازن للسيناريو والتحليل)', tier: 'balanced' },
    { id: 'gpt-4.1', label: 'GPT-4.1 (جودة كتابة وبرمجة عالية)', tier: 'quality' },
  ],
};

const PROVIDER_DISPLAY_NAMES: Record<ManagedProviderId, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI ChatGPT',
};

export function maskSecretKey(rawKey: string): string {
  const clean = rawKey.trim();
  if (!clean) return '';
  if (clean.length <= 8) return `${clean.slice(0, 2)}••••`;
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

function getDerivedAesKey(): Buffer {
  const { appSessionSecret } = getEnvConfig();
  return crypto.scryptSync(appSessionSecret, 'hikaya-studio-v5-provider-vault', 32);
}

function encryptSecret(plaintext: string): EncryptedSecretPayload {
  const key = getDerivedAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext: encrypted.toString('hex'),
    maskedKey: maskSecretKey(plaintext),
    updatedAt: new Date().toISOString(),
  };
}

function decryptSecret(payload: EncryptedSecretPayload): string | null {
  try {
    const key = getDerivedAesKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(payload.iv, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(payload.tag, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(payload.ciphertext, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export class ProviderVaultManager {
  private readonly vaultPath: string;
  private readonly statePath: string;
  private vaultData: EncryptedVaultFile = { version: 1, secrets: {} };
  private state: NonSecretProviderStateFile;
  private readonly runtimeKeysCache = new Map<ManagedProviderId, string>();

  constructor(
    vaultPath = path.join('data', '.hikaya_vault.enc.json'),
    statePath = path.join('data', 'studio_providers_state.json'),
  ) {
    this.vaultPath = path.resolve(vaultPath);
    this.statePath = path.resolve(statePath);
    this.state = this.buildDefaultState();
    this.load();
  }

  private buildDefaultState(): NonSecretProviderStateFile {
    const env = getEnvConfig();
    return {
      providers: {
        gemini: {
          enabled: true,
          selectedModel: env.geminiTextModel,
          lastCheckedAt: null,
          lastConnectionStatus: 'untested',
          lastErrorCategory: null,
          lastErrorMessage: null,
          quotaInfo: null,
          requestCount: 0,
          successCount: 0,
          failureCount: 0,
        },
        openai: {
          enabled: true,
          selectedModel: env.openaiModel,
          lastCheckedAt: null,
          lastConnectionStatus: 'untested',
          lastErrorCategory: null,
          lastErrorMessage: null,
          quotaInfo: null,
          requestCount: 0,
          successCount: 0,
          failureCount: 0,
        },
      },
      priority: {
        primaryProvider: 'gemini',
        fallbackProvider: 'openai',
        optimizationMode: 'quality',
        autoFailoverEnabled: true,
        maxTransientRetries: 1,
      },
      auditLogs: [],
      pausedTasks: [],
      pipelineRuns: [],
    };
  }

  private load(): void {
    try {
      if (fs.existsSync(this.statePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.statePath, 'utf-8'));
        const defaults = this.buildDefaultState();
        const rawPrimary = parsed.priority?.primaryProvider;
        const primaryProvider: ManagedProviderId =
          rawPrimary === 'openai' ? 'openai' : 'gemini';
        const fallbackProvider: ManagedProviderId =
          primaryProvider === 'gemini' ? 'openai' : 'gemini';

        this.state = {
          providers: {
            gemini: { ...defaults.providers.gemini, ...(parsed.providers?.gemini ?? {}) },
            openai: { ...defaults.providers.openai, ...(parsed.providers?.openai ?? {}) },
          },
          priority: {
            ...defaults.priority,
            ...(parsed.priority ?? {}),
            primaryProvider,
            fallbackProvider,
          },
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          pausedTasks: Array.isArray(parsed.pausedTasks) ? parsed.pausedTasks : [],
          pipelineRuns: Array.isArray(parsed.pipelineRuns) ? parsed.pipelineRuns : [],
        };
      }
    } catch {
      this.state = this.buildDefaultState();
    }

    try {
      if (fs.existsSync(this.vaultPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.vaultPath, 'utf-8')) as EncryptedVaultFile;
        if (parsed && typeof parsed.secrets === 'object') {
          this.vaultData = parsed;
          for (const id of ['gemini', 'openai'] as ManagedProviderId[]) {
            const entry = parsed.secrets[id];
            if (entry) {
              const plain = decryptSecret(entry);
              if (plain) {
                this.runtimeKeysCache.set(id, plain);
              }
            }
          }
        }
      }
    } catch {
      this.vaultData = { version: 1, secrets: {} };
    }
  }

  private persistState(): void {
    try {
      fs.mkdirSync(path.dirname(this.statePath), { recursive: true });
      fs.writeFileSync(this.statePath, JSON.stringify(this.state, null, 2), 'utf-8');
    } catch {
      // Ignore write failures in read-only filesystem
    }
  }

  private persistVault(): void {
    try {
      fs.mkdirSync(path.dirname(this.vaultPath), { recursive: true });
      fs.writeFileSync(this.vaultPath, JSON.stringify(this.vaultData, null, 2), {
        encoding: 'utf-8',
        mode: 0o600,
      });
    } catch {
      // Ignore write failures in read-only filesystem
    }
  }

  setProviderKey(providerId: ManagedProviderId, rawApiKey: string): ManagedProviderSummary {
    const clean = rawApiKey.trim();
    if (!clean || clean.length < 8) {
      throw new Error('مفتاح API غير مكتمل. يرجى إدخال مفتاح صحيح.');
    }
    this.runtimeKeysCache.set(providerId, clean);
    this.vaultData.secrets[providerId] = encryptSecret(clean);
    this.state.providers[providerId].lastConnectionStatus = 'untested';
    this.state.providers[providerId].lastErrorCategory = null;
    this.state.providers[providerId].lastErrorMessage = null;
    this.persistVault();
    this.persistState();
    return this.getProviderSummary(providerId);
  }

  deleteProviderKey(providerId: ManagedProviderId): ManagedProviderSummary {
    this.runtimeKeysCache.delete(providerId);
    delete this.vaultData.secrets[providerId];
    this.state.providers[providerId].lastConnectionStatus = 'untested';
    this.state.providers[providerId].lastErrorCategory = null;
    this.state.providers[providerId].lastErrorMessage = null;
    this.state.providers[providerId].quotaInfo = null;
    this.persistVault();
    this.persistState();
    return this.getProviderSummary(providerId);
  }

  getResolvedApiKey(providerId: ManagedProviderId): { key: string; source: 'vault' | 'env' | 'none' } {
    const cached = this.runtimeKeysCache.get(providerId);
    if (cached) return { key: cached, source: 'vault' };

    const encrypted = this.vaultData.secrets[providerId];
    if (encrypted) {
      const decrypted = decryptSecret(encrypted);
      if (decrypted) {
        this.runtimeKeysCache.set(providerId, decrypted);
        return { key: decrypted, source: 'vault' };
      }
    }

    const env = getEnvConfig();
    const envKey = providerId === 'gemini' ? env.geminiApiKey : env.openaiApiKey;
    if (envKey) return { key: envKey, source: 'env' };
    return { key: '', source: 'none' };
  }

  updateProviderConfig(
    providerId: ManagedProviderId,
    updates: { enabled?: boolean; selectedModel?: string },
  ): ManagedProviderSummary {
    const entry = this.state.providers[providerId];
    if (typeof updates.enabled === 'boolean') {
      entry.enabled = updates.enabled;
    }
    if (typeof updates.selectedModel === 'string' && updates.selectedModel.trim()) {
      entry.selectedModel = updates.selectedModel.trim();
    }
    this.persistState();
    return this.getProviderSummary(providerId);
  }

  recordAttemptOutcome(
    providerId: ManagedProviderId,
    outcome: {
      ok: boolean;
      errorCategory?: AIErrorCategory;
      errorMessage?: string;
      quotaInfo?: ProviderQuotaInfo | null;
    },
  ): void {
    const entry = this.state.providers[providerId];
    entry.requestCount += 1;
    entry.lastCheckedAt = new Date().toISOString();
    if (outcome.ok) {
      entry.successCount += 1;
      entry.lastConnectionStatus = 'connected';
      entry.lastErrorCategory = null;
      entry.lastErrorMessage = null;
    } else {
      entry.failureCount += 1;
      entry.lastConnectionStatus = 'error';
      entry.lastErrorCategory = outcome.errorCategory ?? 'unknown';
      entry.lastErrorMessage = outcome.errorMessage ?? 'تعذر الاتصال بالمزود.';
    }
    if (outcome.quotaInfo) {
      entry.quotaInfo = outcome.quotaInfo;
    }
    this.persistState();
  }

  getProviderSummary(providerId: ManagedProviderId): ManagedProviderSummary {
    const metrics = this.state.providers[providerId];
    const resolved = this.getResolvedApiKey(providerId);
    const hasUnreadableVaultEntry =
      resolved.source === 'none' && Boolean(this.vaultData.secrets[providerId]);

    return {
      id: providerId,
      displayName: PROVIDER_DISPLAY_NAMES[providerId],
      enabled: metrics.enabled,
      configured: resolved.key.length > 0,
      keySource: resolved.source,
      maskedKey:
        resolved.source === 'vault'
          ? this.vaultData.secrets[providerId]?.maskedKey ?? maskSecretKey(resolved.key)
          : resolved.source === 'env'
            ? maskSecretKey(resolved.key)
            : null,
      selectedModel: metrics.selectedModel,
      availableModels: PROVIDER_MODELS[providerId],
      lastCheckedAt: metrics.lastCheckedAt,
      lastConnectionStatus: metrics.lastConnectionStatus,
      lastErrorCategory: metrics.lastErrorCategory,
      lastErrorMessage: hasUnreadableVaultEntry
        ? 'تعذر فك تشفير المفتاح المحفوظ بعد إعادة تشغيل الخادم لعدم ثبات HIKAYA_VAULT_KEY؛ يرجى إعادة إدخال المفتاح أو ضبط HIKAYA_VAULT_KEY.'
        : metrics.lastErrorMessage,
      quotaInfo: metrics.quotaInfo,
      requestCount: metrics.requestCount,
      successCount: metrics.successCount,
      failureCount: metrics.failureCount,
    };
  }

  listProviderSummaries(): ManagedProviderSummary[] {
    return (['gemini', 'openai'] as ManagedProviderId[]).map((id) =>
      this.getProviderSummary(id),
    );
  }

  getPrioritySettings(): FailoverPrioritySettings {
    return { ...this.state.priority };
  }

  updatePrioritySettings(
    patch: Partial<FailoverPrioritySettings>,
  ): FailoverPrioritySettings {
    const validIds = new Set<ManagedProviderId>(['gemini', 'openai']);
    const next = { ...this.state.priority };

    if (patch.primaryProvider && validIds.has(patch.primaryProvider)) {
      next.primaryProvider = patch.primaryProvider;
      if (!patch.fallbackProvider || patch.fallbackProvider === next.primaryProvider) {
        next.fallbackProvider = next.primaryProvider === 'gemini' ? 'openai' : 'gemini';
      }
    }
    if (patch.fallbackProvider && validIds.has(patch.fallbackProvider)) {
      next.fallbackProvider = patch.fallbackProvider;
    }
    if (
      patch.optimizationMode === 'quality' ||
      patch.optimizationMode === 'speed' ||
      patch.optimizationMode === 'cost'
    ) {
      next.optimizationMode = patch.optimizationMode;
    }
    if (typeof patch.autoFailoverEnabled === 'boolean') {
      next.autoFailoverEnabled = patch.autoFailoverEnabled;
    }
    if (typeof patch.maxTransientRetries === 'number') {
      next.maxTransientRetries = Math.max(0, Math.min(3, Math.floor(patch.maxTransientRetries)));
    }

    this.state.priority = next;
    this.persistState();
    return this.getPrioritySettings();
  }

  addAuditLog(entry: Omit<ProviderAuditLogEntry, 'id' | 'timestamp'>): ProviderAuditLogEntry {
    const item: ProviderAuditLogEntry = {
      id: `audit-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.state.auditLogs.unshift(item);
    this.state.auditLogs = this.state.auditLogs.slice(0, 100);
    this.persistState();
    return item;
  }

  listAuditLogs(): ProviderAuditLogEntry[] {
    return this.state.auditLogs;
  }

  savePausedTask(task: PausedTaskRecord): PausedTaskRecord {
    const existingIdx = this.state.pausedTasks.findIndex(
      (t) => t.id === task.id || t.idempotencyKey === task.idempotencyKey,
    );
    if (existingIdx >= 0) {
      this.state.pausedTasks[existingIdx] = task;
    } else {
      this.state.pausedTasks.unshift(task);
    }
    this.state.pausedTasks = this.state.pausedTasks.slice(0, 50);
    this.persistState();
    return task;
  }

  getPausedTask(id: string): PausedTaskRecord | undefined {
    return this.state.pausedTasks.find((t) => t.id === id);
  }

  markPausedTaskResumed(id: string): void {
    const target = this.state.pausedTasks.find((t) => t.id === id);
    if (target) {
      target.status = 'resumed';
      target.updatedAt = new Date().toISOString();
      this.persistState();
    }
  }

  listPausedTasks(): PausedTaskRecord[] {
    return this.state.pausedTasks;
  }

  savePipelineRun(run: PipelineRunState): PipelineRunState {
    const idx = this.state.pipelineRuns.findIndex((r) => r.id === run.id);
    if (idx >= 0) {
      this.state.pipelineRuns[idx] = run;
    } else {
      this.state.pipelineRuns.unshift(run);
    }
    this.state.pipelineRuns = this.state.pipelineRuns.slice(0, 30);
    this.persistState();
    return run;
  }

  getPipelineRun(runId: string): PipelineRunState | undefined {
    return this.state.pipelineRuns.find((r) => r.id === runId);
  }

  listPipelineRuns(): PipelineRunState[] {
    return this.state.pipelineRuns;
  }
}

export const providerVault = new ProviderVaultManager();
