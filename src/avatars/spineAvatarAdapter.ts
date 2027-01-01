import type { AvatarPackRecord } from '../types/companion.ts';
import type {
  AvatarAdapter,
  AvatarMountContext,
  AvatarRuntimeStatus,
  AvatarTouchZone,
  TouchReactionMood,
} from './avatarAdapter.ts';
import { parseSpineZipBytes } from './spinePackParser.ts';
import type { SpineWebglRenderer } from './spineWebglRenderer.ts';

export class SpineAvatarAdapter implements AvatarAdapter {
  readonly type = 'spine' as const;

  private container: HTMLElement | null = null;
  private renderer: SpineWebglRenderer | null = null;
  private pack: AvatarPackRecord | null = null;
  private mountContext: AvatarMountContext | null = null;
  private fallbackObjectUrl: string | null = null;
  private fallbackWrap: HTMLDivElement | null = null;
  private fallbackImg: HTMLImageElement | null = null;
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
    this.mountContext = context;
    container.innerHTML = '';

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    const runtimeBytes = context.readSpineRuntimeBytes ? await context.readSpineRuntimeBytes() : null;
    if (this.disposed) return { mode: 'empty' };

    if (!runtimeBytes || runtimeBytes.byteLength === 0) {
      await this.mountThumbnailFallback(container, pack, context);
      return {
        mode: 'fallback-thumbnail',
        needsSpineRuntime: true,
        message:
          'Spine 웹 런타임이 등록되지 않아 썸네일로 표시 중입니다. 설정에서 준비한 Spine 웹 런타임 JS 파일을 1회 등록해 주세요.',
      };
    }

    if (!pack.archiveBlobKey) {
      await this.mountThumbnailFallback(container, pack, context);
      return {
        mode: 'error',
        message: 'Spine 압축 팩 데이터를 찾을 수 없습니다.',
      };
    }

    const archiveRec = await context.readBlobBytes(pack.archiveBlobKey);
    if (!archiveRec || this.disposed) {
      if (this.disposed) return { mode: 'empty' };
      await this.mountThumbnailFallback(container, pack, context);
      return {
        mode: 'error',
        message: 'Spine 아바타 팩을 불러오지 못했습니다.',
      };
    }

    try {
      const parsed = parseSpineZipBytes(archiveRec.bytes);
      const webglModule = await import('./spineWebglRenderer.ts');
      const runtime = await webglModule.ensureSpineRuntimeLoaded(async () => runtimeBytes);
      if (!runtime || this.disposed) {
        if (this.disposed) return { mode: 'empty' };
        await this.mountThumbnailFallback(container, pack, context);
        return {
          mode: 'fallback-thumbnail',
          needsSpineRuntime: true,
          message: 'Spine 웹 런타임을 불러오지 못해 썸네일로 표시 중입니다.',
        };
      }

      this.renderer = await webglModule.SpineWebglRenderer.create({
        container,
        runtime,
        files: parsed.files,
        metadata: parsed.metadata,
        moodBindings: pack.spineMoodBindings ?? parsed.suggestedMoodBindings,
        powerSave30Fps: context.settings.powerSave30Fps,
        maxDpr: context.settings.maxDpr,
        idleEyeMovement: context.settings.idleEyeMovement,
        preserveDrawingBuffer: context.preserveDrawingBuffer,
        onContextLost: () => {
          if (this.disposed || !this.container || !this.pack || !this.mountContext) return;
          this.renderer?.dispose();
          this.renderer = null;
          void this.mountThumbnailFallback(this.container, this.pack, this.mountContext).then(() => {
            this.mountContext?.onStatusChange?.({
              mode: 'fallback-thumbnail',
              message: 'WebGL 컨텍스트가 중단되어 썸네일 표시로 전환했습니다.',
            });
          });
        },
      });

      if (this.disposed) {
        this.renderer.dispose();
        this.renderer = null;
        return { mode: 'empty' };
      }

      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        this.renderer.pause();
      }

      return { mode: 'ready' };
    } catch (err) {
      if (this.disposed) return { mode: 'empty' };
      await this.mountThumbnailFallback(container, pack, context);
      return {
        mode: 'fallback-thumbnail',
        message:
          err instanceof Error
            ? `실시간 렌더링 대신 썸네일로 표시합니다: ${err.message}`
            : '실시간 렌더링 대신 썸네일로 표시합니다.',
      };
    }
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
  }

  setMood(moodKey: string): void {
    this.renderer?.setMood(moodKey);
  }

  setSpeaking(active: boolean): void {
    this.renderer?.setSpeaking(active);
  }

  setAudioLipSyncLevel(level: number): void {
    this.renderer?.setAudioLipSyncLevel(level);
  }

  setAutoBlink(): void {
    // Spine models control eye blinks through skeleton animations
  }

  setLookAt(x: number, y: number): void {
    const safeX = Math.max(-1, Math.min(1, Number.isFinite(x) ? x : 0));
    const safeY = Math.max(-1, Math.min(1, Number.isFinite(y) ? y : 0));
    this.renderer?.setLookAt(safeX, safeY);
    if (!this.renderer && this.fallbackWrap) {
      this.fallbackWrap.style.transform = `translate3d(${(safeX * 6).toFixed(1)}px, ${(safeY * 3.5).toFixed(1)}px, 0)`;
    }
  }

  setIdleEyeMovement(enabled: boolean): void {
    this.renderer?.setIdleEyeMovement(enabled);
  }

  triggerInteractionPulse(zone: AvatarTouchZone, mood: TouchReactionMood): void {
    this.renderer?.triggerInteractionPulse(zone, mood);
    if (!this.renderer && this.fallbackImg && typeof this.fallbackImg.animate === 'function') {
      const keyframes: Keyframe[] =
        zone === 'head'
          ? [
              { transform: 'translate3d(0, 0, 0) scale(1, 1) rotate(0deg)' },
              { transform: 'translate3d(0, 5px, 0) scale(1.015, 0.98) rotate(1.5deg)' },
              { transform: 'translate3d(0, 0, 0) scale(1, 1) rotate(-1deg)' },
              { transform: 'translate3d(0, 0, 0) scale(1, 1) rotate(0deg)' },
            ]
          : zone === 'center'
            ? [
                { transform: 'translate3d(0, 0, 0) rotate(0deg)' },
                { transform: 'translate3d(5px, 0, 0) rotate(1.8deg)' },
                { transform: 'translate3d(-4px, 0, 0) rotate(-1.5deg)' },
                { transform: 'translate3d(0, 0, 0) rotate(0deg)' },
              ]
            : [
                { transform: 'translate3d(0, 0, 0) rotate(0deg)' },
                { transform: 'translate3d(0, -10px, 0) rotate(2deg)' },
                { transform: 'translate3d(0, -3px, 0) rotate(-1.6deg)' },
                { transform: 'translate3d(0, 0, 0) rotate(0deg)' },
              ];
      this.fallbackImg.animate(keyframes, { duration: 640, easing: 'ease-out' });
    }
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
    this.mountContext = null;
  }
}
