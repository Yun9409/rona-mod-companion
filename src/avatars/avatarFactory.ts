import type { AvatarType } from '../types/companion.ts';
import type { AvatarAdapter } from './avatarAdapter.ts';
import { Live2dAvatarAdapter } from './live2dAvatarAdapter.ts';
import { SpineAvatarAdapter } from './spineAvatarAdapter.ts';
import { StaticAvatarAdapter } from './staticAvatarAdapter.ts';
import { VrmAvatarAdapter } from './vrmAvatarAdapter.ts';

export function createAvatarAdapter(avatarType: AvatarType): AvatarAdapter {
  switch (avatarType) {
    case 'static':
      return new StaticAvatarAdapter();
    case 'live2d':
      return new Live2dAvatarAdapter();
    case 'spine':
      return new SpineAvatarAdapter();
    case 'vrm':
      return new VrmAvatarAdapter();
  }
}
