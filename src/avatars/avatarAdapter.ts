import type { AvatarPackRecord, AvatarType, CompanionStageSettings } from '../types/companion.ts';

export type AvatarTouchZone = 'head' | 'center' | 'lower';

export type TouchReactionMood = 'happy' | 'shy' | 'surprised';

export interface AvatarTouchReaction {
  zone: AvatarTouchZone;
  zoneLabel: string;
  action: 'pat' | 'poke' | 'nudge';
  mood: TouchReactionMood;
  line: string;
  durationMs: number;
}

export interface TouchInteractionEvaluation {
  allowed: boolean;
  remainingCooldownMs: number;
  reaction?: AvatarTouchReaction;
  nextLastTouchAt: number;
}

export const DEFAULT_TOUCH_COOLDOWN_MS = 1800;
export const DEFAULT_TOUCH_REVERT_MS = 2800;

const TOUCH_REACTION_PRESETS: Record<
  AvatarTouchZone,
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

export function resolveAvatarTouchZone(relativeY: number): AvatarTouchZone {
  const safeY = Number.isFinite(relativeY) ? Math.max(0, Math.min(1, relativeY)) : 0.5;
  if (safeY < 0.36) return 'head';
  if (safeY < 0.72) return 'center';
  return 'lower';
}

export function getTouchReactionForZone(zone: AvatarTouchZone, reactionIndex = 0): AvatarTouchReaction {
  const preset = TOUCH_REACTION_PRESETS[zone];
  const safeIdx = Number.isFinite(reactionIndex) ? Math.abs(Math.floor(reactionIndex)) : 0;
  const line = preset.lines[safeIdx % preset.lines.length] ?? preset.lines[0];
  return {
    zone,
    zoneLabel: preset.zoneLabel,
    action: preset.action,
    mood: preset.mood,
    line,
    durationMs: DEFAULT_TOUCH_REVERT_MS,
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
  onStatusChange?: (status: AvatarRuntimeStatus) => void;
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
  setSpeaking(active: boolean): void;
  setAudioLipSyncLevel(level: number): void;
  setLipSyncViseme?(weights: LipSyncVisemeWeights): void;
  setAutoBlink(enabled: boolean): void;
  setLookAt(x: number, y: number): void;
  setIdleEyeMovement(enabled: boolean): void;
  triggerInteractionPulse?(zone: AvatarTouchZone, mood: TouchReactionMood): void;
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
      message: info.stageNotice || '3단계 업데이트에서 지원될 예정입니다.',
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
