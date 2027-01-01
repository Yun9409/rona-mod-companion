import type { AvatarPackRecord, AvatarType, CompanionStageSettings } from '../types/companion.ts';

export interface AvatarMountContext {
  readBlobBytes: (blobKey: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>;
  readCubismCoreBytes: () => Promise<Uint8Array | null>;
  settings: CompanionStageSettings;
  onStatusChange?: (status: AvatarRuntimeStatus) => void;
}

export interface AvatarRuntimeStatus {
  mode: 'ready' | 'fallback-thumbnail' | 'reserved' | 'empty' | 'error';
  needsCubismCore?: boolean;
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
  setAutoBlink(enabled: boolean): void;
  setLookAt(x: number, y: number): void;
  setIdleEyeMovement(enabled: boolean): void;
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
    supported: false,
    stageNotice: 'Spine 아바타 형식은 3단계 업데이트에서 지원될 예정입니다.',
  },
  vrm: {
    type: 'vrm',
    label: 'VRM 3D',
    supported: false,
    stageNotice: 'VRM 3D 아바타 형식은 3단계 업데이트에서 지원될 예정입니다.',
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
}
