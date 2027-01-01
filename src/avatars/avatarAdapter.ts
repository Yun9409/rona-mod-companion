import type {
  AvatarHitRegion,
  AvatarPackRecord,
  AvatarType,
  AvatarViewerTransform,
  CompanionStageSettings,
  Live2dMoodBinding,
  MoodKey,
} from '../types/companion.ts';

export type AvatarTouchZone = 'head' | 'center' | 'lower';

export type TouchReactionMood = 'happy' | 'shy' | 'surprised';

export type ExtendedReactionMood = TouchReactionMood | 'angry';

export type AvatarGestureKind = 'single-tap' | 'double-tap' | 'rapid-tap' | 'pet-drag';

export interface AvatarHitAreaMatch {
  id: string;
  name: string;
  region: AvatarHitRegion;
}

export interface AvatarHitTarget {
  region: AvatarHitRegion;
  fallbackZone: AvatarTouchZone;
  source: 'hit-area' | 'zone-fallback';
  hitAreaId?: string;
  hitAreaName?: string;
}

export interface AvatarTouchReaction {
  zone: AvatarTouchZone;
  region?: AvatarHitRegion;
  gesture?: AvatarGestureKind;
  zoneLabel: string;
  action: 'pat' | 'poke' | 'nudge' | 'startle' | 'pout' | 'pet';
  mood: ExtendedReactionMood;
  intensity?: number;
  line: string;
  durationMs: number;
  hitSource?: 'hit-area' | 'zone-fallback';
}

export interface TouchInteractionEvaluation {
  allowed: boolean;
  remainingCooldownMs: number;
  reaction?: AvatarTouchReaction;
  nextLastTouchAt: number;
}

export interface GestureInteractionEvaluation {
  allowed: boolean;
  remainingCooldownMs: number;
  gesture: AvatarGestureKind;
  hitTarget: AvatarHitTarget;
  reaction?: AvatarTouchReaction;
  nextLastTouchAt: number;
  nextTapTimestamps: number[];
}

export const DEFAULT_TOUCH_COOLDOWN_MS = 1800;
export const DEFAULT_DOUBLE_TAP_COOLDOWN_MS = 850;
export const DEFAULT_RAPID_TAP_WINDOW_MS = 2400;
export const DEFAULT_RAPID_TAP_THRESHOLD = 4;
export const DEFAULT_RAPID_TAP_COOLDOWN_MS = 2200;
export const DEFAULT_TOUCH_REVERT_MS = 2800;

export const MIN_VIEWER_SCALE = 0.6;
export const MAX_VIEWER_SCALE = 2.4;
export const MAX_VIEWER_OFFSET = 0.8;

const TOUCH_REACTION_PRESETS: Record<
  AvatarTouchZone,
  {
    zoneLabel: string;
    action: 'pat' | 'poke' | 'nudge';
    mood: TouchReactionMood;
    lines: readonly string[];
  }
> = {
  head: {
    zoneLabel: '머리 쓰다듬기',
    action: 'pat',
    mood: 'happy',
    lines: [
      '으응, 머리 쓰다듬어 주니까 기분이 한결 좋아져요.',
      '따뜻한 손길이네요. 조금 더 곁에 있어도 괜찮아요.',
      '기분 좋은 쓰다듬기예요. 고마워요!',
    ],
  },
  center: {
    zoneLabel: '가볍게 톡',
    action: 'poke',
    mood: 'shy',
    lines: [
      '어, 갑자기 톡 건드리면 살짝 부끄러워요...',
      '저 부르셨나요? 가까이 오시니까 괜히 두근거리네요.',
      '에헤헤, 그렇게 장난스럽게 부르시면 부끄럽잖아요.',
    ],
  },
  lower: {
    zoneLabel: '살짝 건드리기',
    action: 'nudge',
    mood: 'surprised',
    lines: [
      '앗, 깜짝이야! 갑자기 건드리시면 놀라잖아요.',
      '어라, 방금 톡 치셨죠? 깜짝 놀랐어요!',
      '후앗! 예고 없이 건드리시면 심장이 철렁해요.',
    ],
  },
};

const HIT_REGION_PRESETS: Record<
  AvatarHitRegion,
  {
    zoneLabel: string;
    action: AvatarTouchReaction['action'];
    mood: TouchReactionMood;
    lines: readonly string[];
  }
> = {
  head: {
    zoneLabel: '머리 쓰다듬기',
    action: 'pat',
    mood: 'happy',
    lines: [
      '으응, 머리를 다정하게 쓰다듬어 주시네요. 기분이 좋아요!',
      '따뜻한 손길이 느껴져서 마음이 편안해져요.',
      '에헤헤, 조금 더 쓰다듬어 주셔도 괜찮아요.',
    ],
  },
  face: {
    zoneLabel: '볼 톡톡',
    action: 'poke',
    mood: 'shy',
    lines: [
      '어앗, 볼을 콕 찌르시면 얼굴이 빨개지잖아요...',
      '볼이 말랑한지 확인하시는 거예요? 살짝 부끄러워요.',
      '우으, 그렇게 가까이서 볼을 건드리시면 두근거려요.',
    ],
  },
  eyes: {
    zoneLabel: '눈가 조심',
    action: 'nudge',
    mood: 'surprised',
    lines: [
      '앗, 눈은 간지러워요! 깜짝 놀랐잖아요.',
      '우와, 눈 바로 앞이라 깜빡여 버렸어요!',
      '눈가는 조심해 주세요, 살짝 놀랐어요.',
    ],
  },
  mouth: {
    zoneLabel: '입가 톡',
    action: 'poke',
    mood: 'shy',
    lines: [
      '음? 입가에 뭐라도 묻었나요? 괜히 신경 쓰이네요.',
      '말하려는 참이었는데 톡 건드리셔서 부끄러워요...',
      '에헤, 간식 주시려는 건가요?',
    ],
  },
  body: {
    zoneLabel: '어깨 톡톡',
    action: 'poke',
    mood: 'shy',
    lines: [
      '저 부르셨나요? 가까이 오시니까 괜히 두근거리네요.',
      '어라, 장난스럽게 톡 치셨죠? 무슨 일이신가요?',
      '네네, 여기 있어요! 무엇이든 말씀해 주세요.',
    ],
  },
  accessory: {
    zoneLabel: '장식 살펴보기',
    action: 'pat',
    mood: 'happy',
    lines: [
      '이 장식이 마음에 드시나요? 신경 써서 고른 포인트예요!',
      '반짝이는 장식을 알아봐 주셔서 기뻐요.',
      '잘 어울린다고 해 주시면 하루 종일 기분 좋을 것 같아요!',
    ],
  },
};

const DOUBLE_TAP_LINES: readonly string[] = [
  '으악! 갑자기 두 번이나 톡톡 치셔서 깜짝 놀랐어요!',
  '후앗, 심장이 철렁했어요! 급한 일이라도 있으신가요?',
  '깜짝이야! 예고 없이 톡톡 부르시면 정말 놀란다고요!',
];

const RAPID_TAP_REACTIONS: ReadonlyArray<{
  zoneLabel: string;
  mood: ExtendedReactionMood;
  line: string;
}> = [
  {
    zoneLabel: '연속 장난에 삐짐',
    mood: 'angry',
    line: '흥! 자꾸 그렇게 연속으로 콕콕 찌르시면 진짜 삐질 거예요!',
  },
  {
    zoneLabel: '연속 연타에 당황',
    mood: 'surprised',
    line: '잠, 잠깐만요! 너무 빠르게 누르셔서 어지러워요!',
  },
  {
    zoneLabel: '장난 그만',
    mood: 'angry',
    line: '으으, 장난이 너무 심하시잖아요! 조금만 살살 대해 주세요.',
  },
];

const PET_DRAG_LINES: readonly string[] = [
  '으응... 천천히 쓰다듬어 주시니까 볼이 따뜻해지고 기분이 포근해요.',
  '에헤헤... 손길을 따라가게 되네요. 계속 곁에 있어 주세요.',
  '조금 부끄럽지만... 이렇게 다정하게 쓰다듬어 주시면 마음이 녹아요.',
];

export function clampViewerTransform(raw?: Partial<AvatarViewerTransform> | null): AvatarViewerTransform {
  const scale =
    typeof raw?.scale === 'number' && Number.isFinite(raw.scale)
      ? Math.max(MIN_VIEWER_SCALE, Math.min(MAX_VIEWER_SCALE, raw.scale))
      : 1;
  const offsetX =
    typeof raw?.offsetX === 'number' && Number.isFinite(raw.offsetX)
      ? Math.max(-MAX_VIEWER_OFFSET, Math.min(MAX_VIEWER_OFFSET, raw.offsetX))
      : 0;
  const offsetY =
    typeof raw?.offsetY === 'number' && Number.isFinite(raw.offsetY)
      ? Math.max(-MAX_VIEWER_OFFSET, Math.min(MAX_VIEWER_OFFSET, raw.offsetY))
      : 0;
  return {
    scale: Number(scale.toFixed(3)),
    offsetX: Number(offsetX.toFixed(4)),
    offsetY: Number(offsetY.toFixed(4)),
  };
}

export function resolveAvatarTouchZone(relativeY: number): AvatarTouchZone {
  const safeY = Number.isFinite(relativeY) ? Math.max(0, Math.min(1, relativeY)) : 0.5;
  if (safeY < 0.36) return 'head';
  if (safeY < 0.72) return 'center';
  return 'lower';
}

export function mapHitRegionToZone(region: AvatarHitRegion): AvatarTouchZone {
  switch (region) {
    case 'head':
    case 'face':
    case 'eyes':
    case 'mouth':
      return 'head';
    case 'accessory':
    case 'body':
      return 'center';
  }
}

export function resolveAvatarHitTarget(params: {
  hitAreaMatch?: AvatarHitAreaMatch | null;
  relativeY: number;
}): AvatarHitTarget {
  const fallbackZone = resolveAvatarTouchZone(params.relativeY);
  if (params.hitAreaMatch) {
    return {
      region: params.hitAreaMatch.region,
      fallbackZone: mapHitRegionToZone(params.hitAreaMatch.region),
      source: 'hit-area',
      hitAreaId: params.hitAreaMatch.id,
      hitAreaName: params.hitAreaMatch.name,
    };
  }
  const region: AvatarHitRegion =
    fallbackZone === 'head' ? 'head' : fallbackZone === 'center' ? 'body' : 'body';
  return {
    region,
    fallbackZone,
    source: 'zone-fallback',
  };
}

export function getTouchReactionForZone(zone: AvatarTouchZone, reactionIndex = 0): AvatarTouchReaction {
  const preset = TOUCH_REACTION_PRESETS[zone];
  const safeIdx = Number.isFinite(reactionIndex) ? Math.abs(Math.floor(reactionIndex)) : 0;
  const line = preset.lines[safeIdx % preset.lines.length] ?? preset.lines[0];
  return {
    zone,
    region: zone === 'head' ? 'head' : 'body',
    gesture: 'single-tap',
    zoneLabel: preset.zoneLabel,
    action: preset.action,
    mood: preset.mood,
    intensity: 0.72,
    line,
    durationMs: DEFAULT_TOUCH_REVERT_MS,
    hitSource: 'zone-fallback',
  };
}

export function evaluateAvatarTouchInteraction(params: {
  enabled: boolean;
  relativeY: number;
  nowMs: number;
  lastTouchAtMs: number;
  cooldownMs?: number;
  reactionIndex?: number;
}): TouchInteractionEvaluation {
  if (!params.enabled) {
    return {
      allowed: false,
      remainingCooldownMs: 0,
      nextLastTouchAt: params.lastTouchAtMs,
    };
  }
  const cooldownMs = Math.max(0, params.cooldownMs ?? DEFAULT_TOUCH_COOLDOWN_MS);
  const elapsed = params.nowMs - params.lastTouchAtMs;
  if (params.lastTouchAtMs > 0 && elapsed < cooldownMs) {
    return {
      allowed: false,
      remainingCooldownMs: Math.max(0, cooldownMs - elapsed),
      nextLastTouchAt: params.lastTouchAtMs,
    };
  }
  const zone = resolveAvatarTouchZone(params.relativeY);
  const reaction = getTouchReactionForZone(zone, params.reactionIndex ?? 0);
  return {
    allowed: true,
    remainingCooldownMs: 0,
    reaction,
    nextLastTouchAt: params.nowMs,
  };
}

export function evaluateAvatarGesture(params: {
  enabled: boolean;
  gesture: AvatarGestureKind;
  relativeY: number;
  hitAreaMatch?: AvatarHitAreaMatch | null;
  nowMs: number;
  lastTouchAtMs: number;
  recentTapTimestamps?: number[];
  cooldownMs?: number;
  rapidTapWindowMs?: number;
  rapidTapThreshold?: number;
  reactionIndex?: number;
}): GestureInteractionEvaluation {
  const hitTarget = resolveAvatarHitTarget({
    hitAreaMatch: params.hitAreaMatch,
    relativeY: params.relativeY,
  });
  const rapidWindow = Math.max(600, params.rapidTapWindowMs ?? DEFAULT_RAPID_TAP_WINDOW_MS);
  const rapidThreshold = Math.max(3, params.rapidTapThreshold ?? DEFAULT_RAPID_TAP_THRESHOLD);
  const prunedTaps = (params.recentTapTimestamps ?? []).filter(
    (ts) => Number.isFinite(ts) && params.nowMs - ts <= rapidWindow
  );

  if (!params.enabled) {
    return {
      allowed: false,
      remainingCooldownMs: 0,
      gesture: params.gesture,
      hitTarget,
      nextLastTouchAt: params.lastTouchAtMs,
      nextTapTimestamps: prunedTaps,
    };
  }

  const safeIdx = Number.isFinite(params.reactionIndex)
    ? Math.abs(Math.floor(params.reactionIndex!))
    : 0;

  // Sustained long-press / drag petting
  if (params.gesture === 'pet-drag') {
    const isShyRegion = hitTarget.region === 'face' || hitTarget.region === 'mouth';
    const mood: ExtendedReactionMood = isShyRegion ? 'shy' : 'happy';
    const line = PET_DRAG_LINES[safeIdx % PET_DRAG_LINES.length] ?? PET_DRAG_LINES[0];
    return {
      allowed: true,
      remainingCooldownMs: 0,
      gesture: 'pet-drag',
      hitTarget,
      reaction: {
        zone: hitTarget.fallbackZone,
        region: hitTarget.region,
        gesture: 'pet-drag',
        zoneLabel: isShyRegion ? '다정하게 볼 쓰다듬기' : '머리 쓰다듬기',
        action: 'pet',
        mood,
        intensity: 0.88,
        line,
        durationMs: 3200,
        hitSource: hitTarget.source,
      },
      nextLastTouchAt: params.nowMs,
      nextTapTimestamps: [],
    };
  }

  // Record tap timestamp to detect rapid multi-tap streak
  const nextTapTimestamps = [...prunedTaps, params.nowMs];
  const isRapidStreak =
    params.gesture === 'rapid-tap' || nextTapTimestamps.length >= rapidThreshold;

  if (isRapidStreak) {
    const rapidCooldown = Math.max(0, params.cooldownMs ?? DEFAULT_RAPID_TAP_COOLDOWN_MS);
    const elapsed = params.nowMs - params.lastTouchAtMs;
    if (params.gesture === 'rapid-tap' && params.lastTouchAtMs > 0 && elapsed < rapidCooldown) {
      return {
        allowed: false,
        remainingCooldownMs: Math.max(0, rapidCooldown - elapsed),
        gesture: 'rapid-tap',
        hitTarget,
        nextLastTouchAt: params.lastTouchAtMs,
        nextTapTimestamps,
      };
    }
    const preset = RAPID_TAP_REACTIONS[safeIdx % RAPID_TAP_REACTIONS.length] ?? RAPID_TAP_REACTIONS[0];
    return {
      allowed: true,
      remainingCooldownMs: 0,
      gesture: 'rapid-tap',
      hitTarget,
      reaction: {
        zone: hitTarget.fallbackZone,
        region: hitTarget.region,
        gesture: 'rapid-tap',
        zoneLabel: preset.zoneLabel,
        action: 'pout',
        mood: preset.mood,
        intensity: 0.9,
        line: preset.line,
        durationMs: 3000,
        hitSource: hitTarget.source,
      },
      nextLastTouchAt: params.nowMs,
      nextTapTimestamps: [],
    };
  }

  if (params.gesture === 'double-tap') {
    const dblCooldown = Math.max(0, params.cooldownMs ?? DEFAULT_DOUBLE_TAP_COOLDOWN_MS);
    const elapsed = params.nowMs - params.lastTouchAtMs;
    if (params.lastTouchAtMs > 0 && elapsed < dblCooldown) {
      return {
        allowed: false,
        remainingCooldownMs: Math.max(0, dblCooldown - elapsed),
        gesture: 'double-tap',
        hitTarget,
        nextLastTouchAt: params.lastTouchAtMs,
        nextTapTimestamps,
      };
    }
    const line = DOUBLE_TAP_LINES[safeIdx % DOUBLE_TAP_LINES.length] ?? DOUBLE_TAP_LINES[0];
    return {
      allowed: true,
      remainingCooldownMs: 0,
      gesture: 'double-tap',
      hitTarget,
      reaction: {
        zone: hitTarget.fallbackZone,
        region: hitTarget.region,
        gesture: 'double-tap',
        zoneLabel: '깜짝 놀람',
        action: 'startle',
        mood: 'surprised',
        intensity: 0.92,
        line,
        durationMs: DEFAULT_TOUCH_REVERT_MS,
        hitSource: hitTarget.source,
      },
      nextLastTouchAt: params.nowMs,
      nextTapTimestamps,
    };
  }

  // Single tap
  const cooldownMs = Math.max(0, params.cooldownMs ?? DEFAULT_TOUCH_COOLDOWN_MS);
  const elapsed = params.nowMs - params.lastTouchAtMs;
  if (params.lastTouchAtMs > 0 && elapsed < cooldownMs) {
    return {
      allowed: false,
      remainingCooldownMs: Math.max(0, cooldownMs - elapsed),
      gesture: 'single-tap',
      hitTarget,
      nextLastTouchAt: params.lastTouchAtMs,
      nextTapTimestamps,
    };
  }

  if (hitTarget.source === 'hit-area') {
    const preset = HIT_REGION_PRESETS[hitTarget.region];
    const line = preset.lines[safeIdx % preset.lines.length] ?? preset.lines[0];
    return {
      allowed: true,
      remainingCooldownMs: 0,
      gesture: 'single-tap',
      hitTarget,
      reaction: {
        zone: hitTarget.fallbackZone,
        region: hitTarget.region,
        gesture: 'single-tap',
        zoneLabel: preset.zoneLabel,
        action: preset.action,
        mood: preset.mood,
        intensity: 0.75,
        line,
        durationMs: DEFAULT_TOUCH_REVERT_MS,
        hitSource: 'hit-area',
      },
      nextLastTouchAt: params.nowMs,
      nextTapTimestamps,
    };
  }

  const fallbackReaction = getTouchReactionForZone(hitTarget.fallbackZone, safeIdx);
  return {
    allowed: true,
    remainingCooldownMs: 0,
    gesture: 'single-tap',
    hitTarget,
    reaction: fallbackReaction,
    nextLastTouchAt: params.nowMs,
    nextTapTimestamps,
  };
}

export function computeTypingLipSyncLevel(text: string, typedLength: number, speaking: boolean): number {
  if (!speaking) return 0;
  if (!text) return 0.35;
  const idx = Math.max(0, Math.min(text.length - 1, typedLength - 1));
  const ch = text[idx] ?? '';
  if (!ch || /[\s,.!?。！？…~·\-:;'"()[\]]/.test(ch)) {
    return 0.12;
  }
  const code = ch.charCodeAt(0);
  const wave = Math.abs(Math.sin((typedLength * 1.15) + (code % 7) * 0.45));
  return Number((0.42 + wave * 0.44).toFixed(3));
}

export interface LipSyncVisemeWeights {
  level: number;
  aa: number;
  ih: number;
  ou: number;
}

export interface AvatarMountContext {
  readBlobBytes: (blobKey: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>;
  readCubismCoreBytes: () => Promise<Uint8Array | null>;
  readSpineRuntimeBytes?: () => Promise<Uint8Array | null>;
  settings: CompanionStageSettings;
  topSafeInsetRatio?: number;
  preserveDrawingBuffer?: boolean;
  onStatusChange?: (status: AvatarRuntimeStatus) => void;
}

/**
 * Computes a stable adapter mount key that changes ONLY when actual avatar binary/path
 * or native runtime versions change (never on metadata/label/zoom/moodBinding edits).
 */
export function buildAvatarMountKey(
  pack: AvatarPackRecord | null | undefined,
  cubismCoreVersion: number,
  spineRuntimeVersion: number
): string {
  if (!pack) return `empty|${cubismCoreVersion}|${spineRuntimeVersion}`;
  if (pack.avatarType === 'static') {
    const exprSig = Object.entries(pack.expressions ?? {})
      .map(([k, v]) => `${k}:${v.blobKey}`)
      .sort()
      .join(',');
    return `static|${pack.id}|${exprSig}`;
  }
  const modelPath =
    pack.avatarType === 'live2d'
      ? (pack.live2dMeta?.modelJsonPath ?? '')
      : pack.avatarType === 'spine'
        ? (pack.spineMeta?.skeletonPath ?? '')
        : (pack.vrmMeta?.entryPath ?? '');
  return `${pack.avatarType}|${pack.id}|${pack.archiveBlobKey ?? ''}|${modelPath}|${cubismCoreVersion}|${spineRuntimeVersion}`;
}

export interface AvatarRuntimeStatus {
  mode: 'ready' | 'fallback-thumbnail' | 'reserved' | 'empty' | 'error';
  needsCubismCore?: boolean;
  needsSpineRuntime?: boolean;
  message?: string;
}

export interface AvatarAdapter {
  readonly type: AvatarType;
  mount(container: HTMLElement, pack: AvatarPackRecord, context: AvatarMountContext): Promise<AvatarRuntimeStatus>;
  pause(): void;
  resume(): void;
  dispose(): void;
  setMood(moodKey: string): void;
  setMoodIntensity?(intensity: number): void;
  updateMoodBindings?(moodBindings: Record<string, Live2dMoodBinding>): void;
  setSpeaking(active: boolean): void;
  setAudioLipSyncLevel(level: number): void;
  setLipSyncViseme?(weights: LipSyncVisemeWeights): void;
  setAutoBlink(enabled: boolean): void;
  setLookAt(x: number, y: number): void;
  setIdleEyeMovement(enabled: boolean): void;
  setPhysicsEnabled?(enabled: boolean): void;
  triggerInteractionPulse?(zone: AvatarTouchZone, mood: TouchReactionMood): void;
  triggerGestureReaction?(gesture: AvatarGestureKind, region: AvatarHitRegion, mood: MoodKey): void;
  setPettingState?(active: boolean, x?: number, y?: number): void;
  hitTest?(normalizedX: number, normalizedY: number): AvatarHitAreaMatch | null;
  setViewerTransform?(transform: AvatarViewerTransform): void;
  setTopSafeInsetRatio?(ratio: number): void;
  setQuickActionExpression?(expressionName: string, active: boolean): void;
  triggerQuickActionMotion?(motionFile?: string, motionGroup?: string): void;
  setQuickActionParameter?(parameterId: string, value: number | null): void;
  toggleQuickActionParameter?(parameterId: string, active: boolean): void;
  updateRenderOptions?(opts: { powerSave30Fps?: boolean; maxDpr?: number }): void;
}

export interface AvatarTypeSupportInfo {
  type: AvatarType;
  label: string;
  supported: boolean;
  stageNotice?: string;
}

export const AVATAR_TYPE_SUPPORT_MAP: Record<AvatarType, AvatarTypeSupportInfo> = {
  static: {
    type: 'static',
    label: '정적 표정 세트',
    supported: true,
  },
  live2d: {
    type: 'live2d',
    label: 'Live2D 모델',
    supported: true,
  },
  spine: {
    type: 'spine',
    label: 'Spine 2D',
    supported: true,
  },
  vrm: {
    type: 'vrm',
    label: 'VRM 3D',
    supported: true,
  },
};

export function getAvatarTypeSupportInfo(avatarType: AvatarType): AvatarTypeSupportInfo {
  return AVATAR_TYPE_SUPPORT_MAP[avatarType];
}

export class ReservedAvatarAdapter implements AvatarAdapter {
  readonly type: AvatarType;
  private container: HTMLElement | null = null;

  constructor(type: 'spine' | 'vrm') {
    this.type = type;
  }

  async mount(container: HTMLElement): Promise<AvatarRuntimeStatus> {
    this.container = container;
    this.container.innerHTML = '';
    const info = getAvatarTypeSupportInfo(this.type);
    return {
      mode: 'reserved',
      message: info.stageNotice || '준비 중인 아바타 형식입니다.',
    };
  }

  pause(): void {}
  resume(): void {}

  dispose(): void {
    if (this.container) {
      this.container.innerHTML = '';
      this.container = null;
    }
  }

  setMood(): void {}
  setSpeaking(): void {}
  setAudioLipSyncLevel(): void {}
  setAutoBlink(): void {}
  setLookAt(): void {}
  setIdleEyeMovement(): void {}
  triggerInteractionPulse(): void {}
}
