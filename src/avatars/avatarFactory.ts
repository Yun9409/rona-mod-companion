import type { AvatarType } from '../types/companion.ts';
import { ReservedAvatarAdapter, type AvatarAdapter } from './avatarAdapter.ts';
import { Live2dAvatarAdapter } from './live2dAvatarAdapter.ts';
import { StaticAvatarAdapter } from './staticAvatarAdapter.ts';

export function createAvatarAdapter(avatarType: AvatarType): AvatarAdapter {
  switch (avatarType) {
    case 'static':
      return new StaticAvatarAdapter();
    case 'live2d':
      return new Live2dAvatarAdapter();
    case 'spine':
      return new ReservedAvatarAdapter('spine');
    case 'vrm':
      return new ReservedAvatarAdapter('vrm');
  }
}
