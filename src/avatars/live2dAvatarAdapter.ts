import type {
  AvatarHitRegion,
  AvatarPackRecord,
  AvatarViewerTransform,
  Live2dMoodBinding,
  MoodKey,
} from '../types/companion.ts';
import {
  clampViewerTransform,
  type AvatarAdapter,
  type AvatarGestureKind,
  type AvatarHitAreaMatch,
  type AvatarMountContext,
  type AvatarRuntimeStatus,
  type AvatarTouchZone,
  type TouchReactionMood,
} from './avatarAdapter.ts';
import { parseLive2dZipBytes } from './live2dPackParser.ts';
import type { Live2dWebglRenderer } from './live2dWebglRenderer.ts';

export class Live2dAvatarAdapter implements AvatarAdapter {
  readonly type = 'live2d' as const;

  private container: HTMLElement | null = null;
  private renderer: Live2dWebglRenderer | null = null;
  private pack: AvatarPackRecord | null = null;
  private fallbackObjectUrl: string | null = null;
  private fallbackWrap: HTMLDivElement | null = null;
  private fallbackImg: HTMLImageElement | null = null;
  private viewerTransform: AvatarViewerTransform = { scale: 1, offsetX: 0, offsetY: 0 };
  private topSafeInsetRatio = 0;
  private lookX = 0;
  private lookY = 0;
  private manualPaused = false;
  private disposed = false;

  private readonly handleVisibilityChange = () => {
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (hidden) {
      this.renderer?.pause();
      if (this.fallbackImg) this.fallbackImg.classList.add('companion-breathe-paused');
    } else if (!this.manualPaused) {
      this.renderer?.resume();
      if (this.fallbackImg) this.fallbackImg.classList.remove('companion-breathe-paused');
    }
  };

  async mount(
    container: HTMLElement,
    pack: AvatarPackRecord,
    context: AvatarMountContext
  ): Promise<AvatarRuntimeStatus> {
    this.dispose();
    this.disposed = false;
    this.container = container;
    this.pack = pack;
    this.viewerTransform = clampViewerTransform(pack.viewerTransform);
    this.topSafeInsetRatio =
      typeof context.topSafeInsetRatio === 'number' && Number.isFinite(context.topSafeInsetRatio)
        ? Math.max(0, Math.min(0.42, context.topSafeInsetRatio))
        : 0;
    container.innerHTML = '';

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    // Check if user has registered local live2dcubismcore.min.js
    const coreBytes = await context.readCubismCoreBytes();
    if (this.disposed) return { mode: 'empty' };

    if (!coreBytes || coreBytes.byteLength === 0) {
      await this.mountThumbnailFallback(container, pack, context);
      return {
        mode: 'fallback-thumbnail',
        needsCubismCore: true,
        message:
          'Live2D 코어 파일이 아직 등록되지 않아 썸네일로 표시 중입니다. 설정에서 공식 웹 SDK의 live2dcubismcore.min.js를 1회 등록해 주세요.',
      };
    }

    if (!pack.archiveBlobKey) {
      await this.mountThumbnailFallback(container, pack, context);
      return {
        mode: 'error',
        message: 'Live2D 압축 팩 데이터를 찾을 수 없습니다.',
      };
    }

    const archiveRec = await context.readBlobBytes(pack.archiveBlobKey);
    if (!archiveRec || this.disposed) {
      await this.mountThumbnailFallback(container, pack, context);
      return {
        mode: 'error',
        message: 'Live2D 아바타 팩을 불러오지 못했습니다.',
      };
    }

    try {
      const parsed = parseLive2dZipBytes(archiveRec.bytes, {
        modelJsonPath: pack.live2dMeta?.modelJsonPath,
      });
      // Lazy-load WebGL renderer only when Live2D model actually mounts with Cubism Core
      const webglModule = await import('./live2dWebglRenderer.ts');
      const core = await webglModule.ensureCubismCoreLoaded(async () => coreBytes);
      if (!core || this.disposed) {
        await this.mountThumbnailFallback(container, pack, context);
        return {
          mode: 'fallback-thumbnail',
          needsCubismCore: true,
          message: 'Live2D 코어를 불러오지 못해 썸네일로 표시 중입니다.',
        };
      }

      this.renderer = await webglModule.Live2dWebglRenderer.create({
        container,
        core,
        files: parsed.files,
        metadata: parsed.metadata,
        moodBindings: pack.moodBindings ?? parsed.suggestedMoodBindings,
        viewerTransform: pack.viewerTransform
          ? this.viewerTransform
          : webglModule.normalizeVtsInitialViewerTransform(parsed.metadata.vtsMeta?.initialTransform),
        topSafeInsetRatio: this.topSafeInsetRatio,
        powerSave30Fps: context.settings.powerSave30Fps,
        maxDpr: context.settings.maxDpr,
        autoBlink: context.settings.autoBlink,
        idleEyeMovement: context.settings.idleEyeMovement,
        physicsEnabled: context.settings.physicsEnabled,
        preserveDrawingBuffer: context.preserveDrawingBuffer,
        onRuntimeIssue: (issueStatus) => {
          if (!this.disposed) {
            context.onStatusChange?.(issueStatus);
          }
        },
      });

      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        this.renderer.pause();
      }

      return { mode: 'ready' };
    } catch (err) {
      await this.mountThumbnailFallback(container, pack, context);
      const reason =
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : '알 수 없는 WebGL 초기화 오류';
      return {
        mode: 'fallback-thumbnail',
        message: `실시간 Live2D 렌더링 실패 · ${reason}`,
      };
    }
  }

  private applyFallbackTransform(): void {
    if (!this.fallbackWrap) return;
    const tx = this.lookX * 6 + this.viewerTransform.offsetX * 160;
    const ty = this.lookY * 3.5 + this.viewerTransform.offsetY * 160;
    this.fallbackWrap.style.paddingTop =
      this.topSafeInsetRatio > 0 ? `${Math.round(this.topSafeInsetRatio * 100)}%` : '0px';
    this.fallbackWrap.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${this.viewerTransform.scale.toFixed(3)})`;
  }

  private async mountThumbnailFallback(
    container: HTMLElement,
    pack: AvatarPackRecord,
    context: AvatarMountContext
  ): Promise<void> {
    if (this.disposed) return;
    container.innerHTML = '';

    let thumbBytes: Uint8Array | null = null;
    let thumbMime = pack.thumbnailMimeType || 'image/png';

    if (pack.thumbnailBlobKey) {
      const rec = await context.readBlobBytes(pack.thumbnailBlobKey);
      if (rec) {
        thumbBytes = rec.bytes;
        thumbMime = rec.mimeType || thumbMime;
      }
    }

    if (this.disposed) return;

    const wrap = document.createElement('div');
    wrap.className = 'relative flex h-full w-full items-end justify-center overflow-hidden select-none';
    wrap.style.pointerEvents = 'none';
    wrap.style.transition = 'transform 160ms ease-out';
    this.fallbackWrap = wrap;

    if (thumbBytes && thumbBytes.byteLength > 0) {
      const url = URL.createObjectURL(new Blob([thumbBytes.slice()], { type: thumbMime }));
      this.fallbackObjectUrl = url;
      const img = document.createElement('img');
      img.src = url;
      img.alt = pack.name;
      img.draggable = false;
      img.className = 'companion-breathe';
      img.style.maxHeight = '86%';
      img.style.maxWidth = '88%';
      img.style.objectFit = 'contain';
      img.style.borderRadius = '18px';
      img.style.filter = 'drop-shadow(0 18px 34px rgba(15, 23, 42, 0.28))';
      this.fallbackImg = img;
      wrap.appendChild(img);
    }

    container.appendChild(wrap);
    this.applyFallbackTransform();
  }

  setMood(moodKey: string): void {
    const motionGroups = this.pack?.live2dMeta?.motionGroups ?? {};
    this.renderer?.setMood(moodKey, motionGroups);
  }

  updateMoodBindings(moodBindings: Record<string, Live2dMoodBinding>): void {
    if (this.pack) {
      this.pack = { ...this.pack, moodBindings };
    }
    const motionGroups = this.pack?.live2dMeta?.motionGroups ?? {};
    this.renderer?.updateMoodBindings(moodBindings, motionGroups);
  }

  setMoodIntensity(intensity: number): void {
    this.renderer?.setMoodIntensity(intensity);
  }

  setSpeaking(active: boolean): void {
    this.renderer?.setSpeaking(active);
  }

  setAudioLipSyncLevel(level: number): void {
    this.renderer?.setAudioLipSyncLevel(level);
  }

  setAutoBlink(enabled: boolean): void {
    this.renderer?.setAutoBlink(enabled);
  }

  setLookAt(x: number, y: number): void {
    this.lookX = Math.max(-1, Math.min(1, Number.isFinite(x) ? x : 0));
    this.lookY = Math.max(-1, Math.min(1, Number.isFinite(y) ? y : 0));
    this.renderer?.setLookAt(this.lookX, this.lookY);
    if (!this.renderer) {
      this.applyFallbackTransform();
    }
  }

  setIdleEyeMovement(enabled: boolean): void {
    this.renderer?.setIdleEyeMovement(enabled);
  }

  setPhysicsEnabled(enabled: boolean): void {
    this.renderer?.setPhysicsEnabled(enabled);
  }

  setViewerTransform(transform: AvatarViewerTransform): void {
    this.viewerTransform = clampViewerTransform(transform);
    this.renderer?.setViewerTransform(this.viewerTransform);
    if (!this.renderer) {
      this.applyFallbackTransform();
    }
  }

  setTopSafeInsetRatio(ratio: number): void {
    this.topSafeInsetRatio = Number.isFinite(ratio) ? Math.max(0, Math.min(0.42, ratio)) : 0;
    this.renderer?.setTopSafeInsetRatio(this.topSafeInsetRatio);
    if (!this.renderer) {
      this.applyFallbackTransform();
    }
  }

  hitTest(normalizedX: number, normalizedY: number): AvatarHitAreaMatch | null {
    return this.renderer?.hitTest(normalizedX, normalizedY) ?? null;
  }

  setPettingState(active: boolean, x = 0, y = 0): void {
    this.renderer?.setPettingState(active, x, y);
    if (!this.renderer && active) {
      this.setLookAt(x, y);
    }
  }

  triggerInteractionPulse(zone: AvatarTouchZone, mood: TouchReactionMood): void {
    this.triggerGestureReaction('single-tap', zone === 'head' ? 'head' : 'body', mood);
  }

  triggerGestureReaction(gesture: AvatarGestureKind, region: AvatarHitRegion, mood: MoodKey): void {
    const zone: AvatarTouchZone = region === 'head' || region === 'face' || region === 'eyes' || region === 'mouth' ? 'head' : 'center';
    this.renderer?.triggerGestureReaction(gesture, region, mood, zone);
    if (!this.renderer && this.fallbackImg && typeof this.fallbackImg.animate === 'function') {
      const keyframes: Keyframe[] =
        gesture === 'double-tap'
          ? [
              { transform: 'translate3d(0, 0, 0) scale(1)' },
              { transform: 'translate3d(0, -14px, 0) scale(1.03)' },
              { transform: 'translate3d(0, 0, 0) scale(1)' },
            ]
          : gesture === 'rapid-tap'
            ? [
                { transform: 'translate3d(0, 0, 0) rotate(0deg)' },
                { transform: 'translate3d(-7px, 0, 0) rotate(-2.4deg)' },
                { transform: 'translate3d(7px, 0, 0) rotate(2.4deg)' },
                { transform: 'translate3d(-4px, 0, 0) rotate(-1.4deg)' },
                { transform: 'translate3d(0, 0, 0) rotate(0deg)' },
              ]
            : zone === 'head'
              ? [
                  { transform: 'translate3d(0, 0, 0) scale(1, 1) rotate(0deg)' },
                  { transform: 'translate3d(0, 5px, 0) scale(1.015, 0.98) rotate(1.5deg)' },
                  { transform: 'translate3d(0, 0, 0) scale(1, 1) rotate(-1deg)' },
                  { transform: 'translate3d(0, 0, 0) scale(1, 1) rotate(0deg)' },
                ]
              : [
                  { transform: 'translate3d(0, 0, 0) rotate(0deg)' },
                  { transform: 'translate3d(5px, 0, 0) rotate(1.8deg)' },
                  { transform: 'translate3d(-4px, 0, 0) rotate(-1.5deg)' },
                  { transform: 'translate3d(0, 0, 0) rotate(0deg)' },
                ];
      this.fallbackImg.animate(keyframes, { duration: 640, easing: 'ease-out' });
    }
  }

  setQuickActionExpression(expressionName: string, active: boolean): void {
    this.renderer?.setQuickActionExpression(expressionName, active);
  }

  triggerQuickActionMotion(motionFile?: string, motionGroup?: string): void {
    this.renderer?.triggerQuickActionMotion(motionFile, motionGroup);
  }

  setQuickActionParameter(parameterId: string, value: number | null): void {
    this.renderer?.setQuickActionParameter(parameterId, value);
  }

  toggleQuickActionParameter(parameterId: string, active: boolean): void {
    this.renderer?.toggleQuickActionParameter(parameterId, active);
  }

  updateRenderOptions(opts: { powerSave30Fps?: boolean; maxDpr?: number }): void {
    this.renderer?.updateRenderOptions(opts);
  }

  pause(): void {
    this.manualPaused = true;
    this.renderer?.pause();
    if (this.fallbackImg) this.fallbackImg.classList.add('companion-breathe-paused');
  }

  resume(): void {
    this.manualPaused = false;
    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
      this.renderer?.resume();
      if (this.fallbackImg) this.fallbackImg.classList.remove('companion-breathe-paused');
    }
  }

  dispose(): void {
    this.disposed = true;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.renderer?.dispose();
    this.renderer = null;
    if (this.fallbackObjectUrl) {
      URL.revokeObjectURL(this.fallbackObjectUrl);
      this.fallbackObjectUrl = null;
    }
    this.fallbackImg = null;
    this.fallbackWrap = null;
    if (this.container) {
      this.container.innerHTML = '';
      this.container = null;
    }
    this.pack = null;
  }
}
