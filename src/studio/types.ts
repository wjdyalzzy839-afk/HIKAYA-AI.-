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
  | 'qc'
  | 'export'
  | 'library'
  | 'settings';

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
  audioBase64?: string;
  audioMimeType?: string;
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
    | 'historical_fact';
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

export interface QCCheckItem {
  code: string;
  label: string;
  passed: boolean;
  score: number;
  details: string;
  affectedSceneIds: string[];
}

export interface QCReport {
  episodeId: string;
  generatedAt: string;
  overallScore: number;
  approved: boolean;
  checks: QCCheckItem[];
  scenesNeedingRepair: string[];
}

export interface Episode {
  id: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  synopsis: string;
  scenes: Scene[];
  qcReport?: QCReport;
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

export interface AnimeProject {
  id: string;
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
  createdAt: string;
  updatedAt: string;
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
