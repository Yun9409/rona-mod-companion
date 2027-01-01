import type { AvatarPackRecord } from '../types/companion.ts';
import type { AvatarAdapter, AvatarMountContext, AvatarRuntimeStatus } from './avatarAdapter.ts';

const CROSSFADE_MS = 220;

export class StaticAvatarAdapter implements AvatarAdapter {
  readonly type = 'static' as const;

  private container: HTMLElement | null = null;
  private stageWrap: HTMLDivElement | null = null;
  private layerA: HTMLImageElement | null = null;
  private layerB: HTMLImageElement | null = null;
  private activeLayerIndex: 0 | 1 = 0;

  private objectUrlByMood = new Map<string, string>();
  private currentMood = 'neutral';
  private isPaused = false;
  private isDocumentHidden = false;
  private speaking = false;
  private lipLevel = 0;
  private lookX = 0;
  private lookY = 0;
  private autoBlinkEnabled = true;
  private idleEyeEnabled = true;

  private rafId: number | null = null;
  private lastTickAt = 0;
  private smoothLookX = 0;
  private smoothLookY = 0;
  private disposed = false;

  private readonly handleVisibilityChange = () => {
    this.isDocumentHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    this.syncAnimationLoop();
  };

  async mount(
    container: HTMLElement,
    pack: AvatarPackRecord,
    context: AvatarMountContext
  ): Promise<AvatarRuntimeStatus> {
    this.dispose();
    this.disposed = false;
    this.container = container;
    this.autoBlinkEnabled = context.settings.autoBlink;
    this.idleEyeEnabled = context.settings.idleEyeMovement;

    container.innerHTML = '';

    const expressions = pack.expressions ?? {};
    const entries = Object.entries(expressions);
    for (const [moodKey, asset] of entries) {
      const loaded = await context.readBlobBytes(asset.blobKey);
      if (!loaded || this.disposed) continue;
      const blob = new Blob([loaded.bytes.slice()], { type: loaded.mimeType || asset.mimeType || 'image/png' });
      const url = URL.createObjectURL(blob);
      this.objectUrlByMood.set(moodKey.toLowerCase(), url);
    }

    if (this.disposed) {
      this.revokeUrls();
      return { mode: 'empty' };
    }

    if (this.objectUrlByMood.size === 0) {
      return {
        mode: 'empty',
        message: '아직 등록된 표정 이미지가 없습니다. 아바타 관리에서 표정을 추가해 주세요.',
      };
    }

    const wrap = document.createElement('div');
    wrap.className = 'relative flex h-full w-full items-end justify-center overflow-hidden select-none';
    wrap.style.pointerEvents = 'none';

    const makeImg = (): HTMLImageElement => {
      const img = document.createElement('img');
      img.alt = pack.name;
      img.draggable = false;
      img.style.position = 'absolute';
      img.style.bottom = '0';
      img.style.maxHeight = '92%';
      img.style.maxWidth = '92%';
      img.style.objectFit = 'contain';
      img.style.transition = `opacity ${CROSSFADE_MS}ms ease`;
      img.style.opacity = '0';
      img.style.willChange = 'opacity, transform';
      img.style.filter = 'drop-shadow(0 18px 34px rgba(15, 23, 42, 0.24))';
      return img;
    };

    this.layerA = makeImg();
    this.layerB = makeImg();
    wrap.appendChild(this.layerA);
    wrap.appendChild(this.layerB);
    container.appendChild(wrap);
    this.stageWrap = wrap;

    this.isDocumentHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    this.applyMoodImage(this.currentMood, true);
    this.syncAnimationLoop();

    return { mode: 'ready' };
  }

  private resolveUrlForMood(moodKey: string): string | null {
    const normalized = moodKey.trim().toLowerCase();
    return (
      this.objectUrlByMood.get(normalized) ??
      this.objectUrlByMood.get('neutral') ??
      this.objectUrlByMood.values().next().value ??
      null
    );
  }

  private applyMoodImage(moodKey: string, immediate = false): void {
    const url = this.resolveUrlForMood(moodKey);
    if (!url || !this.layerA || !this.layerB) return;

    const currentLayer = this.activeLayerIndex === 0 ? this.layerA : this.layerB;
    const nextLayer = this.activeLayerIndex === 0 ? this.layerB : this.layerA;

    if (currentLayer.src === url && currentLayer.style.opacity === '1') {
      return;
    }

    if (immediate) {
      currentLayer.style.transition = 'none';
      currentLayer.src = url;
      currentLayer.style.opacity = '1';
      nextLayer.style.opacity = '0';
      // Restore 220ms crossfade after initial frame
      requestAnimationFrame(() => {
        if (currentLayer) currentLayer.style.transition = `opacity ${CROSSFADE_MS}ms ease`;
      });
      return;
    }

    nextLayer.src = url;
    nextLayer.style.zIndex = '2';
    currentLayer.style.zIndex = '1';
    nextLayer.style.opacity = '1';
    currentLayer.style.opacity = '0';
    this.activeLayerIndex = this.activeLayerIndex === 0 ? 1 : 0;
  }

  private syncAnimationLoop(): void {
    const shouldRun = !this.disposed && !this.isPaused && !this.isDocumentHidden && Boolean(this.stageWrap);
    if (!shouldRun) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      return;
    }
    if (this.rafId === null) {
      this.lastTickAt = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  private readonly tick = (now: number) => {
    if (this.disposed || this.isPaused || this.isDocumentHidden) {
      this.rafId = null;
      return;
    }

    // Throttle static breathing transform to ~30fps to save power
    if (now - this.lastTickAt >= 32) {
      this.lastTickAt = now;
      const t = now * 0.001;
      const breathY = Math.sin(t * 1.45) * 3.2;
      const breathScale = 1 + Math.sin(t * 1.45) * 0.009;
      const speakBoost = this.speaking ? Math.abs(Math.sin(t * 11)) * 2.2 + this.lipLevel * 3 : 0;

      const idleDriftX = this.idleEyeEnabled ? Math.sin(t * 0.65) * 2.4 : 0;
      const targetX = this.lookX * 6 + idleDriftX;
      const targetY = this.lookY * 3.5;
      this.smoothLookX += (targetX - this.smoothLookX) * 0.14;
      this.smoothLookY += (targetY - this.smoothLookY) * 0.14;

      const transform = `translate3d(${this.smoothLookX.toFixed(2)}px, ${(breathY + this.smoothLookY - speakBoost).toFixed(2)}px, 0) scale(${breathScale.toFixed(4)})`;
      if (this.layerA) this.layerA.style.transform = transform;
      if (this.layerB) this.layerB.style.transform = transform;

      // Subtle brightness pulse if blink is enabled (non-intrusive liveliness cue)
      if (this.stageWrap && !this.autoBlinkEnabled) {
        this.stageWrap.dataset.blink = 'off';
      } else if (this.stageWrap) {
        this.stageWrap.dataset.blink = 'on';
      }
    }

    this.rafId = requestAnimationFrame(this.tick);
  };

  setMood(moodKey: string): void {
    this.currentMood = moodKey.trim().toLowerCase() || 'neutral';
    this.applyMoodImage(this.currentMood, false);
  }

  setSpeaking(active: boolean): void {
    this.speaking = active;
  }

  setAudioLipSyncLevel(level: number): void {
    this.lipLevel = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0));
  }

  setAutoBlink(enabled: boolean): void {
    this.autoBlinkEnabled = enabled;
  }

  setLookAt(x: number, y: number): void {
    this.lookX = Math.max(-1, Math.min(1, Number.isFinite(x) ? x : 0));
    this.lookY = Math.max(-1, Math.min(1, Number.isFinite(y) ? y : 0));
  }

  setIdleEyeMovement(enabled: boolean): void {
    this.idleEyeEnabled = enabled;
  }

  pause(): void {
    this.isPaused = true;
    this.syncAnimationLoop();
  }

  resume(): void {
    this.isPaused = false;
    this.syncAnimationLoop();
  }

  private revokeUrls(): void {
    for (const url of this.objectUrlByMood.values()) {
      URL.revokeObjectURL(url);
    }
    this.objectUrlByMood.clear();
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.revokeUrls();
    if (this.container) {
      this.container.innerHTML = '';
    }
    this.container = null;
    this.stageWrap = null;
    this.layerA = null;
    this.layerB = null;
  }
}
