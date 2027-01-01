export type AvatarType = 'static' | 'live2d' | 'spine' | 'vrm';

export type BuiltInMoodKey = 'neutral' | 'happy' | 'shy' | 'surprised' | 'sad' | 'angry';

export type MoodKey = BuiltInMoodKey | (string & {});

export type StageDisplayMode = 'bubble' | 'visual-novel';

export type CompanionLlmRuntime = 'auto' | 'llama' | 'litert' | 'aicore' | 'api' | 'server';

export type IdleOutreachIntervalMinutes = 5 | 15 | 30;

export const BUILT_IN_MOODS: ReadonlyArray<{ key: BuiltInMoodKey; label: string; promptHint: string }> = [
  { key: 'neutral', label: '기본', promptHint: 'calm gentle expression, neutral look, facing viewer' },
  { key: 'happy', label: '기쁨', promptHint: 'warm cheerful smile, bright happy eyes, joyful expression' },
  { key: 'shy', label: '수줍음', promptHint: 'light blush on cheeks, shy timid smile, slightly averted gaze' },
  { key: 'surprised', label: '놀람', promptHint: 'wide surprised eyes, slightly open mouth, astonished expression' },
  { key: 'sad', label: '슬픔', promptHint: 'melancholic downcast eyes, gentle sad expression, furrowed brows' },
  { key: 'angry', label: '화남', promptHint: 'pouting or stern brows, annoyed angry expression, sharp gaze' },
];

export const BUILT_IN_MOOD_LABELS: Record<BuiltInMoodKey, string> = {
  neutral: '기본',
  happy: '기쁨',
  shy: '수줍음',
  surprised: '놀람',
  sad: '슬픔',
  angry: '화남',
};

export const AVATAR_PACK_OVERSIZE_BYTES = 40 * 1024 * 1024;

export interface StaticExpressionAsset {
  moodKey: string;
  label: string;
  blobKey: string;
  mimeType: string;
  byteLength: number;
  width?: number;
  height?: number;
  source: 'gallery' | 'upload' | 'generated';
  updatedAt: string;
}

export interface Live2dExpressionEntry {
  name: string;
  file: string;
}

export interface Live2dMoodBinding {
  expressionName?: string;
  motionGroup?: string;
  motionIndex?: number;
}

export interface Live2dPackMetadata {
  modelJsonPath: string;
  moc3Path: string;
  texturePaths: string[];
  physicsPath?: string;
  posePath?: string;
  expressions: Live2dExpressionEntry[];
  motionGroups: Record<string, string[]>;
  warnings: string[];
  fileCount: number;
}

export interface SpineMoodBinding {
  animationName?: string;
  skinName?: string;
  loop?: boolean;
}

export interface SpinePackMetadata {
  skeletonPath: string;
  skeletonFormat: 'json' | 'skel';
  atlasPath: string;
  texturePaths: string[];
  spineVersion?: string;
  skins: string[];
  animations: string[];
  warnings: string[];
  fileCount: number;
}

export interface VrmMoodBinding {
  expressionName?: string;
  weight?: number;
}

export interface VrmPackMetadata {
  vrmVersion: '0.x' | '1.0';
  title?: string;
  authors?: string[];
  sourceFormat: 'vrm' | 'zip';
  entryPath: string;
  expressions: string[];
  hasLookAt: boolean;
  hasHumanoid: boolean;
  byteLength: number;
  warnings: string[];
}

export interface AvatarPackRecord {
  id: string;
  name: string;
  avatarType: AvatarType;
  createdAt: string;
  updatedAt: string;
  thumbnailBlobKey?: string;
  thumbnailByteLength?: number;
  thumbnailMimeType?: string;
  totalBytes: number;
  oversizeWarning: boolean;
  /** Static expression avatar fields */
  expressions?: Record<string, StaticExpressionAsset>;
  customMoodLabels?: Record<string, string>;
  basePrompt?: string;
  fixedSeed?: number;
  /** Archive-backed avatar fields (Live2D zip, Spine zip, VRM single binary) */
  archiveBlobKey?: string;
  archiveByteLength?: number;
  archiveFileName?: string;
  live2dMeta?: Live2dPackMetadata;
  moodBindings?: Record<string, Live2dMoodBinding>;
  spineMeta?: SpinePackMetadata;
  spineMoodBindings?: Record<string, SpineMoodBinding>;
  vrmMeta?: VrmPackMetadata;
  vrmMoodBindings?: Record<string, VrmMoodBinding>;
}

export interface CompanionCharacter {
  id: string;
  source: 'host' | 'local';
  hostCharacterId?: string;
  name: string;
  subtitle?: string;
  description: string;
  personality: string;
  scenario: string;
  firstMessage: string;
  systemPrompt?: string;
  tags: string[];
  avatarPackId?: string | null;
  portraitBlobKey?: string;
  portraitByteLength?: number;
  portraitDataUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DialogueMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  mood: MoodKey;
  innerThought?: string;
  segments?: string[];
  createdAt: string;
  model?: string;
  runtime?: string;
  aborted?: boolean;
}

export interface CompanionStageSettings {
  displayMode: StageDisplayMode;
  showInnerThought: boolean;
  typingSpeedMs: number;
  autoBlink: boolean;
  idleEyeMovement: boolean;
  pointerLookAt: boolean;
  touchReactionEnabled: boolean;
  lipSyncEnabled: boolean;
  compactMode: boolean;
  idleOutreachEnabled: boolean;
  idleOutreachIntervalMinutes: IdleOutreachIntervalMinutes;
  idleOutreachUseMemories: boolean;
  quietHoursEnabled: boolean;
  quietHoursStartHour: number;
  quietHoursEndHour: number;
  powerSave30Fps: boolean;
  maxDpr: number;
  memorySearchEnabled: boolean;
  llmRuntime: CompanionLlmRuntime;
  temperature: number;
  maxTokens: number;
  useStreaming: boolean;
}

export const DEFAULT_STAGE_SETTINGS: CompanionStageSettings = {
  displayMode: 'bubble',
  showInnerThought: true,
  typingSpeedMs: 24,
  autoBlink: true,
  idleEyeMovement: true,
  pointerLookAt: true,
  touchReactionEnabled: true,
  lipSyncEnabled: true,
  compactMode: false,
  idleOutreachEnabled: false,
  idleOutreachIntervalMinutes: 15,
  idleOutreachUseMemories: true,
  quietHoursEnabled: true,
  quietHoursStartHour: 23,
  quietHoursEndHour: 7,
  powerSave30Fps: true,
  maxDpr: 1.5,
  memorySearchEnabled: false,
  llmRuntime: 'auto',
  temperature: 0.75,
  maxTokens: 700,
  useStreaming: true,
};

export interface BlobManifestEntry {
  blobKey: string;
  byteLength: number;
  mimeType: string;
  ownerType:
    | 'avatar-archive'
    | 'avatar-expression'
    | 'avatar-thumb'
    | 'cubism-core'
    | 'spine-runtime'
    | 'character-portrait';
  ownerId: string;
  updatedAt: string;
}

export interface CubismCoreMeta {
  fileName: string;
  byteLength: number;
  installedAt: string;
}

export interface SpineRuntimeMeta {
  fileName: string;
  byteLength: number;
  installedAt: string;
}

export interface StorageUsageItem {
  id: string;
  name: string;
  kind: 'avatar' | 'cubism-core' | 'spine-runtime' | 'portrait' | 'orphan';
  avatarType?: AvatarType;
  bytes: number;
  oversizeWarning?: boolean;
}

export interface StorageUsageSummary {
  totalBytes: number;
  avatarBytes: number;
  cubismCoreBytes: number;
  spineRuntimeBytes: number;
  portraitBytes: number;
  orphanBytes: number;
  orphanCount: number;
  freelistCount: number;
  items: StorageUsageItem[];
}

export interface ActiveCompanionState {
  activeCharacterId: string | null;
  avatarByCharacterId: Record<string, string>;
}

export function getMoodLabel(moodKey: string, customLabels?: Record<string, string>): string {
  const normalized = moodKey.trim().toLowerCase();
  if (customLabels && customLabels[normalized]) {
    return customLabels[normalized];
  }
  if (normalized in BUILT_IN_MOOD_LABELS) {
    return BUILT_IN_MOOD_LABELS[normalized as BuiltInMoodKey];
  }
  return moodKey.trim() || '기본';
}

export function formatMegabytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
}
