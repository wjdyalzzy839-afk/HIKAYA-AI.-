export type StudioSectionId =
  | 'dashboard'
  | 'new-project'
  | 'story'
  | 'characters'
  | 'world'
  | 'screenplay'
  | 'storyboard'
  | 'image'
  | 'animation'
  | 'voice'
  | 'audio'
  | 'editing'
  | 'subtitles'
  | 'qc'
  | 'export'
  | 'library'
  | 'ai-providers'
  | 'settings';

export type ManagedProviderId = 'gemini' | 'openai';

export type AIErrorCategory =
  | 'missing_key'
  | 'invalid_key'
  | 'billing'
  | 'quota_exceeded'
  | 'budget_exceeded'
  | 'network'
  | 'transient'
  | 'unknown';

export type OptimizationPriorityMode = 'quality' | 'speed' | 'cost';

export interface ProviderQuotaInfo {
  requestsRemaining?: string;
  requestsLimit?: string;
  tokensRemaining?: string;
  tokensLimit?: string;
  resetAt?: string;
  note?: string;
}

export interface ManagedProviderSummary {
  id: ManagedProviderId;
  displayName: string;
  enabled: boolean;
  configured: boolean;
  keySource: 'vault' | 'memory_ephemeral' | 'env' | 'none';
  ephemeralWarning?: string | null;
  maskedKey: string | null;
  selectedModel: string;
  availableModels: { id: string; label: string; tier: 'speed' | 'balanced' | 'quality' }[];
  lastCheckedAt: string | null;
  lastConnectionStatus: 'untested' | 'connected' | 'error';
  lastErrorCategory: AIErrorCategory | null;
  lastErrorMessage: string | null;
  quotaInfo: ProviderQuotaInfo | null;
  requestCount: number;
  successCount: number;
  failureCount: number;
}

export interface ProjectBudgetConfig {
  maxEstimatedUsd: number;
  warnAtRatio: number;
  blockWhenExceeded: boolean;
}

export interface UsageLedgerEntry {
  id: string;
  timestamp: string;
  provider: ManagedProviderId;
  operation: 'text' | 'image' | 'voice' | 'test';
  model: string;
  projectId?: string;
  episodeId?: string;
  success: boolean;
  estimatedUsd: number;
  promptTokens?: number;
  completionTokens?: number;
}

export interface UsageAggregateBucket {
  geminiRequests: number;
  openaiRequests: number;
  imagesGenerated: number;
  voiceRequests: number;
  errorsCount: number;
  estimatedUsd: number;
}

export interface UsageSummaryReport {
  isEstimateOnly: true;
  disclaimer: string;
  totals: UsageAggregateBucket;
  byProject: Record<string, UsageAggregateBucket>;
  byEpisode: Record<string, UsageAggregateBucket>;
  recentEntries: UsageLedgerEntry[];
}

export interface FailoverPrioritySettings {
  primaryProvider: ManagedProviderId;
  fallbackProvider: ManagedProviderId;
  optimizationMode: OptimizationPriorityMode;
  autoFailoverEnabled: boolean;
  maxTransientRetries: number;
}

export interface ProviderAuditLogEntry {
  id: string;
  timestamp: string;
  task: string;
  stage?: string;
  requestedProvider: string;
  usedProvider: ManagedProviderId | 'none';
  model: string;
  failoverUsed: boolean;
  attemptsCount: number;
  success: boolean;
  errorCategory?: AIErrorCategory;
  message: string;
  latencyMs: number;
  idempotencyKey?: string;
}

export interface PausedTaskRecord {
  id: string;
  idempotencyKey: string;
  task: string;
  prompt: string;
  data?: unknown;
  systemInstruction?: string;
  preferredProvider: string;
  pauseReason: string;
  errorCategory: AIErrorCategory;
  attempts: {
    provider: ManagedProviderId;
    model: string;
    errorCategory: AIErrorCategory;
    error: string;
  }[];
  status: 'paused' | 'resumed';
  createdAt: string;
  updatedAt: string;
}

export type AnimePipelineStageId =
  | 'story_intelligence'
  | 'character_profiles'
  | 'continuity_check'
  | 'screenplay'
  | 'storyboard'
  | 'world_environment'
  | 'image_generation'
  | 'animation'
  | 'voice_tts'
  | 'audio_mix'
  | 'lip_sync'
  | 'editing_render'
  | 'subtitles_gen'
  | 'quality_control'
  | 'final_export';

export interface PipelineStageResult {
  stage: AnimePipelineStageId;
  label: string;
  engineName: string;
  status: 'pending' | 'running' | 'completed' | 'paused' | 'skipped_unavailable';
  usedProvider?: ManagedProviderId | 'local';
  model?: string;
  failoverUsed?: boolean;
  summary?: string;
  error?: string;
  errorCategory?: AIErrorCategory;
  completedAt?: string;
}

export interface RenderedVideoArtifact {
  id: string;
  scope: 'scene' | 'episode';
  sceneId?: string;
  episodeId: string;
  subtitleLang: 'ar' | 'en' | 'ja' | 'none';
  fileName: string;
  videoUrl: string;
  durationSec: number;
  width: number;
  height: number;
  fileSizeBytes: number;
  hasAudioTrack: boolean;
  usesRealAiImages: boolean;
  renderKind?: 'animatic' | 'neural';
  renderer: 'ffmpeg-animatic-v1';
  createdAt: string;
}

export interface PipelineRunState {
  id: string;
  projectId: string;
  episodeId: string;
  projectTitle: string;
  premise: string;
  genre: string;
  status: 'running' | 'paused' | 'completed';
  currentStageIndex: number;
  completionPercent: number;
  pauseReason?: string;
  stages: PipelineStageResult[];
  artifacts: {
    storyBlueprint?: string;
    characterNotes?: string;
    continuitySummary?: string;
    screenplayNotes?: string;
    storyboardNotes?: string;
    worldNotes?: string;
    imagesSummary?: string;
    generatedImagesCount?: number;
    animationDirectives?: string;
    voiceSummary?: string;
    voiceLineCount?: number;
    audioDirectives?: string;
    lipSyncFramesCount?: number;
    renderedVideoUrl?: string;
    subtitlesSummary?: string;
    qcScore?: number;
    exportZipUrl?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export type ProviderRuntimeType =
  | 'google_free_api'
  | 'local_nodejs'
  | 'browser_engine'
  | 'paid_api_locked'
  | 'external_gpu_required';

export interface AIProviderInfo {
  id: string;
  name: string;
  capability:
    | 'story'
    | 'continuity'
    | 'screenplay'
    | 'voice_tts'
    | 'image'
    | 'animation'
    | 'lipsync'
    | 'audio_sfx'
    | 'editing_export'
    | 'knowledge';
  modelId: string;
  runtime: ProviderRuntimeType;
  available: boolean;
  requiresPaidApproval: boolean;
  requiresGpu: boolean;
  notes: string;
}

export interface CharacterRelationship {
  targetCharacterId: string;
  targetName: string;
  relation: string;
  trustLevel: number;
  notes: string;
}

export interface CharacterReferenceViews {
  frontPoseDesc: string;
  sidePoseDesc: string;
  backPoseDesc: string;
  expressions: string[];
  palette: {
    primary: string;
    secondary: string;
    hair: string;
    eyes: string;
    skin: string;
    accent: string;
  };
}

export interface CharacterIdentityProfile {
  id: string;
  name: string;
  japaneseName: string;
  role: 'protagonist' | 'antagonist' | 'supporting' | 'mentor';
  narrativeAge: string;
  speechDialect?: string;
  introducedInEpisode?: number;
  introducedInScene?: number;
  appearance: string;
  face: string;
  eyeColor: string;
  hair: string;
  outfit: string;
  relativeHeight: string;
  voiceProfile: {
    gender: 'male' | 'female';
    geminiVoiceName: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
    tone: string;
    pitchStyle: string;
  };
  personality: string;
  backstory: string;
  skills: string[];
  knownFacts: string[];
  participatedEvents: string[];
  evolutionNotes: string[];
  relationships: CharacterRelationship[];
  referenceSheet: CharacterReferenceViews;
  referenceImageUrl?: string;
}

export interface WorldBible {
  worldName: string;
  era: string;
  geography: string;
  history: string;
  internalRules: string[];
  locations: {
    id: string;
    name: string;
    type: string;
    description: string;
    lightingMood: string;
    atmosphereColor: string;
    referenceImageUrl?: string;
  }[];
  factions: string[];
}

export interface VisemeFrame {
  timeMs: number;
  durationMs: number;
  viseme: 'A' | 'I' | 'U' | 'E' | 'O' | 'M' | 'REST';
  openness: number;
  emotion: string;
}

export interface DubbedAudioTrack {
  language: 'ar' | 'en' | 'ja';
  audioBase64: string;
  mimeType: string;
  providerUsed: ManagedProviderId;
  modelUsed: string;
  createdAt: string;
}

export interface DialogueLine {
  id: string;
  characterId: string;
  characterName: string;
  japaneseText: string;
  romaji: string;
  arabicSubtitle: string;
  englishSubtitle: string;
  emotion: 'neutral' | 'angry' | 'sad' | 'happy' | 'fear' | 'whisper' | 'shout';
  durationSec: number;
  startSecOffset?: number;
  subtitlesApproved?: boolean;
  audioBase64?: string;
  audioMimeType?: string;
  dubbedTracks?: DubbedAudioTrack[];
  visemes: VisemeFrame[];
}

export interface StoryboardShot {
  id: string;
  shotNumber: number;
  shotType: 'wide' | 'medium' | 'close-up' | 'extreme-close-up' | 'over-shoulder';
  cameraMovement: 'static' | 'pan-left' | 'pan-right' | 'zoom-in' | 'zoom-out' | 'tracking';
  lighting: string;
  backgroundDesc: string;
  characterActions: string;
  facialExpression: string;
  sfx: string;
  bgmMood: string;
  durationSec: number;
  transition: 'cut' | 'fade' | 'dissolve' | 'wipe';
  imagePrompt: string;
  generatedImageUrl?: string;
}

export interface Scene {
  id: string;
  sceneNumber: number;
  title: string;
  locationId: string;
  locationName: string;
  timeOfDay: 'dawn' | 'day' | 'dusk' | 'night';
  summary: string;
  presentCharacterIds: string[];
  authorizedOutfitChanges?: string[];
  requiredKnowledgeFacts: string[];
  revealedFacts: string[];
  sfx: string[];
  bgmTrack: 'calm_koto' | 'tension_taiko' | 'epic_brass' | 'desert_wind' | 'mystery_ambience';
  shots: StoryboardShot[];
  dialogues: DialogueLine[];
  status: 'draft' | 'ready' | 'needs_repair' | 'approved';
}

export interface TimelineEvent {
  id: string;
  order: number;
  episodeNumber: number;
  sceneNumber: number;
  title: string;
  description: string;
  involvedCharacterIds: string[];
  locationName: string;
  factsEstablished: string[];
  dependencies: string[];
}

export interface ContinuityIssue {
  id: string;
  severity: 'error' | 'warning';
  category:
    | 'knowledge_leak'
    | 'timeline_conflict'
    | 'character_identity'
    | 'location_mismatch'
    | 'historical_fact'
    | 'duplicate_scene'
    | 'premature_appearance'
    | 'outfit_drift';
  sceneId?: string;
  characterId?: string;
  message: string;
}

export interface ContinuityDatabase {
  timeline: TimelineEvent[];
  characterKnowledge: Record<string, string[]>;
  sceneHistory: { sceneId: string; episodeNumber: number; summary: string }[];
  locationHistory: { locationName: string; episodeNumber: number; sceneNumber: number }[];
  eventDependencies: { eventId: string; dependsOnEventId: string }[];
  relationshipChanges: {
    episodeNumber: number;
    fromCharacter: string;
    toCharacter: string;
    change: string;
  }[];
  storyFacts: { id: string; fact: string; verifiedByHikaya: boolean }[];
}

export type QCCheckStatus = 'PASS' | 'FAIL' | 'WARNING';

export interface QCCheckItem {
  code: string;
  label: string;
  status: QCCheckStatus;
  critical?: boolean;
  passed: boolean;
  score: number;
  details: string;
  affectedSceneIds: string[];
  suggestions?: string[];
}

export interface QCReport {
  episodeId: string;
  generatedAt: string;
  overallScore: number;
  approved: boolean;
  criticalFailureCount: number;
  warningCount: number;
  checks: QCCheckItem[];
  scenesNeedingRepair: string[];
}

export interface Episode {
  id: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  synopsis: string;
  subtitlesApproved?: boolean;
  rtlSubtitles?: boolean;
  scenes: Scene[];
  qcReport?: QCReport;
  renderedVideos?: RenderedVideoArtifact[];
  status: 'planning' | 'scripted' | 'in_production' | 'qc_passed';
}

export interface ProductionJob {
  id: string;
  projectId: string;
  stage: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  runtimeMode: 'local' | 'gemini_api' | 'browser';
  message: string;
  createdAt: string;
  updatedAt: string;
}

export interface VisualAssetRecord {
  id: string;
  targetType: 'character' | 'location' | 'shot';
  targetId: string;
  episodeId?: string;
  sceneId?: string;
  fileName: string;
  imageUrl: string;
  mimeType: string;
  sha256: string;
  fileSizeBytes: number;
  providerUsed: ManagedProviderId;
  modelUsed: string;
  prompt: string;
  approved: boolean;
  createdAt: string;
}

export interface ProjectVersionSnapshot {
  id: string;
  label: string;
  createdAt: string;
  summary: string;
  projectJsonSnapshot: string;
}

export interface ProjectRevisionEntry {
  id: string;
  timestamp: string;
  action: string;
  details: string;
}

export interface AnimeProject {
  id: string;
  ownerWorkspaceId?: string;
  version: string;
  title: string;
  japaneseTitle: string;
  genre: string;
  premise: string;
  mainPlot: string;
  subPlots: string[];
  themes: string[];
  world: WorldBible;
  characters: CharacterIdentityProfile[];
  continuity: ContinuityDatabase;
  episodes: Episode[];
  visualAssets?: VisualAssetRecord[];
  snapshots?: ProjectVersionSnapshot[];
  revisions?: ProjectRevisionEntry[];
  budgetConfig?: ProjectBudgetConfig;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectBackupEnvelope {
  format: 'HIKAYA-PROJECT-BACKUP-V1';
  exportedAt: string;
  secretsExcluded: true;
  sha256: string;
  project: AnimeProject;
}

export interface EncryptedProjectBackupEnvelope {
  format: 'HIKAYA-ENCRYPTED-BACKUP-V2';
  cipher: 'aes-256-gcm';
  kdf: 'scrypt';
  exportedAt: string;
  secretsExcluded: true;
  projectId: string;
  sha256: string;
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface ExportManifestEntry {
  path: string;
  kind: 'json' | 'subtitle' | 'image' | 'audio' | 'video' | 'report';
  sizeBytes: number;
  sha256: string;
}

export interface ExportManifestReport {
  projectId: string;
  generatedAt: string;
  totalFiles: number;
  totalBytes: number;
  qcBlocked: boolean;
  blockingFailures: string[];
  entries: ExportManifestEntry[];
}

export interface ArtDirectorFinding {
  severity: 'info' | 'warning' | 'critical';
  targetType: 'character' | 'location' | 'shot' | 'palette';
  targetId: string;
  message: string;
  recommendation: string;
}

export interface ArtDirectorReview {
  projectId: string;
  episodeId?: string;
  reviewedAt: string;
  visualScore: number;
  nonDestructive: true;
  mode: 'local_deterministic' | 'hybrid_ai';
  usedProvider?: ManagedProviderId | 'local';
  findings: ArtDirectorFinding[];
  colorHarmonyNotes: string[];
  recommendations: string[];
  aiCritique?: string;
}

export interface ScriptReviewFinding {
  severity: 'info' | 'warning' | 'critical';
  category: 'continuity' | 'pacing' | 'dialogue' | 'character_arc' | 'subtitles' | 'plot_hole' | 'weak_scene';
  sceneId?: string;
  message: string;
  recommendation: string;
}

export interface ScriptReviewReport {
  projectId: string;
  episodeId: string;
  reviewedAt: string;
  scriptScore: number;
  nonDestructive: true;
  mode: 'local_deterministic' | 'hybrid_ai';
  usedProvider?: ManagedProviderId | 'local';
  strengths: string[];
  issues: ScriptReviewFinding[];
  pacingSummary: string;
  recommendations: string[];
  aiCritique?: string;
}

export interface LocalModelStatus {
  modelFileExists: boolean;
  modelFilePath: string;
  modelSizeBytes: number;
  modelSha256: string | null;
  tokenizerExists: boolean;
  vocabSize: number;
  trainingLinesCount: number;
  pythonAvailable: boolean;
  pythonVersion: string | null;
  torchAvailable: boolean;
  torchVersion: string | null;
  inferenceMode: 'pytorch_runtime' | 'local_retrieval_and_tokenizer_fallback';
  weightsProtected: true;
}

export interface LocalModelInferenceResult {
  prompt: string;
  tokens: string[];
  tokenIds: number[];
  mode: 'pytorch_runtime' | 'local_retrieval_and_tokenizer_fallback';
  torchAvailable: boolean;
  outputText: string;
  knowledgeHits: { id: string; fact: string; status: string; score: number }[];
  warning?: string;
}

export interface LocalModelBenchmarkResult {
  testedAt: string;
  totalCases: number;
  passedCases: number;
  avgEvaluationScore: number;
  vocabCoveragePct: number;
  inferenceMode: 'pytorch_runtime' | 'local_retrieval_and_tokenizer_fallback';
  caseResults: {
    question: string;
    matchedFactId: string | null;
    evaluationScore: number;
    passed: boolean;
  }[];
  honestCapabilitySummary: string;
}

export interface SecurityAuditEvent {
  id: string;
  timestamp: string;
  action: string;
  outcome: 'allowed' | 'denied' | 'warning';
  actor: string;
  workspaceId?: string;
  targetId?: string;
  details: string;
  meta?: Record<string, string | number | boolean>;
}

export interface AuditModuleInfo {
  path: string;
  category: 'original_python' | 'original_data' | 'original_weights' | 'migrated_ts' | 'new_v5_studio';
  status: 'preserved' | 'operational' | 'partial_browser_only' | 'not_available_without_gpu';
  description: string;
}

export interface Phase1AuditReport {
  studioVersion: string;
  auditedAt: string;
  summary: {
    originalFilesPreserved: number;
    operationalModules: number;
    gpuOrPaidRequired: number;
  };
  findings: {
    existingInOriginalRepo: string[];
    actuallyWorkingNow: string[];
    fixedOrMigrated: string[];
    missingFromOriginalRepo: string[];
    reusedAssets: string[];
    externalOrPaidModelsNeeded: string[];
  };
  modules: AuditModuleInfo[];
}

export interface VideoCapabilities {
  ffmpegAvailable: boolean;
  ffmpegVersion: string | null;
  ffprobeAvailable: boolean;
  imageMagickAvailable: boolean;
  codecs: { libx264: boolean; aac: boolean };
  subtitlesFilterAvailable: boolean;
  arabicFontAvailable: boolean;
  arabicFontPath: string | null;
  renderKind: 'animatic';
  neuralVideoReady: boolean;
  honestNote: string;
  externalAnimationAdapters: { id: string; name: string; available: boolean; notes: string }[];
  externalWorkersHealth: {
    id: string;
    name: string;
    available: boolean;
    reachable: boolean;
    status: 'unconfigured' | 'online' | 'unreachable' | 'invalid_url';
    latencyMs?: number;
    notes: string;
  }[];
}
