import type {
  AvatarHitRegion,
  AvatarPackRecord,
  AvatarViewerTransform,
  MoodKey,
} from '../types/companion.ts';
import {
  clampViewerTransform,
  type AvatarAdapter,
  type AvatarGestureKind,
  type AvatarMountContext,
  type AvatarRuntimeStatus,
  type AvatarTouchZone,
  type TouchReactionMood,
} from './avatarAdapter.ts';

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
  private moodIntensity = 0.7;
  private viewerTransform: AvatarViewerTransform = { scale: 1, offsetX: 0, offsetY: 0 };
  private isPaused = false;
  private isDocumentHidden = false;
  private speaking = false;
  private lipLevel = 0;
  private smoothLipLevel = 0;
  private lookX = 0;
  private lookY = 0;
  private pettingActive = false;
  private pettingBlend = 0;
  private autoBlinkEnabled = true;
  private idleEyeEnabled = true;

  private rafId: number | null = null;
  private lastTickAt = 0;
  private smoothLookX = 0;
  private smoothLookY = 0;
  private interactionPulse: {
    zone: AvatarTouchZone;
    gesture: AvatarGestureKind;
    mood: MoodKey;
    startedAt: number;
    durationMs: number;
  } | null = null;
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
    this.viewerTransform = clampViewerTransform(pack.viewerTransform);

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

    if (now - this.lastTickAt >= 32) {
      this.lastTickAt = now;
      const t = now * 0.001;
      const breathY = Math.sin(t * 1.45) * 3.2;
      const breathScale = 1 + Math.sin(t * 1.45) * 0.009;
      const targetLip = this.lipLevel > 0.01
        ? this.lipLevel
        : this.speaking
          ? Math.abs(Math.sin(t * 11)) * 0.45
          : 0;
      this.smoothLipLevel += (targetLip - this.smoothLipLevel) * 0.34;
      if (this.smoothLipLevel < 0.004 && targetLip === 0) {
        this.smoothLipLevel = 0;
      }
      const speakBoost = this.smoothLipLevel * 5.2;
      const lipScaleX = 1 + this.smoothLipLevel * 0.008;
      const lipScaleY = 1 + this.smoothLipLevel * 0.015;

      const idleDriftX = this.idleEyeEnabled ? Math.sin(t * 0.65) * 2.4 : 0;
      const targetX = this.lookX * 6 + idleDriftX;
      const targetY = this.lookY * 3.5;
      this.smoothLookX += (targetX - this.smoothLookX) * 0.14;
      this.smoothLookY += (targetY - this.smoothLookY) * 0.14;

      const petTarget = this.pettingActive ? 1 : 0;
      this.pettingBlend += (petTarget - this.pettingBlend) * 0.2;
      const petTilt = Math.sin(t * 4.5) * 1.8 * this.pettingBlend;
      const petSquashY = 1 - 0.014 * this.pettingBlend;

      const intensityScale = 0.65 + this.moodIntensity * 0.55;
      let pulseX = 0;
      let pulseY = 0;
      let pulseRotateDeg = petTilt;
      let pulseScaleX = 1;
      let pulseScaleY = petSquashY;

      if (this.interactionPulse) {
        const elapsed = now - this.interactionPulse.startedAt;
        if (elapsed >= this.interactionPulse.durationMs) {
          this.interactionPulse = null;
        } else {
          const progress = Math.max(0, Math.min(1, elapsed / this.interactionPulse.durationMs));
          const env = Math.sin(progress * Math.PI) * intensityScale;
          if (this.interactionPulse.gesture === 'double-tap') {
            pulseY = -14 * env;
            pulseScaleX = 1 + 0.02 * env;
            pulseScaleY = 1 + 0.02 * env;
          } else if (this.interactionPulse.gesture === 'rapid-tap') {
            pulseX = Math.sin(progress * Math.PI * 5) * 7.5 * env;
            pulseRotateDeg += Math.sin(progress * Math.PI * 5) * 2.6 * env;
          } else if (this.interactionPulse.zone === 'head') {
            pulseY = 4.5 * env;
            pulseScaleX = 1 + 0.012 * env;
            pulseScaleY *= 1 - 0.018 * env;
            pulseRotateDeg += Math.sin(progress * Math.PI * 2) * 1.5;
          } else if (this.interactionPulse.zone === 'center') {
            pulseX = Math.sin(progress * Math.PI * 2) * 4.5;
            pulseRotateDeg += Math.sin(progress * Math.PI * 2) * 1.8;
            pulseScaleX = 1 + 0.012 * env;
            pulseScaleY *= 1 + 0.012 * env;
          } else {
            pulseY = -10.5 * env * (1 - progress * 0.35);
            pulseRotateDeg += Math.sin(progress * Math.PI * 3) * 2.2;
          }
        }
      }

      const viewOffsetPxX = this.viewerTransform.offsetX * 180;
      const viewOffsetPxY = this.viewerTransform.offsetY * 180;
      const finalX = this.smoothLookX + pulseX + viewOffsetPxX;
      const finalY = breathY + this.smoothLookY - speakBoost + pulseY + viewOffsetPxY;
      const finalScaleX = breathScale * pulseScaleX * lipScaleX * this.viewerTransform.scale;
      const finalScaleY = breathScale * pulseScaleY * lipScaleY * this.viewerTransform.scale;
      const transform = `translate3d(${finalX.toFixed(2)}px, ${finalY.toFixed(2)}px, 0) rotate(${pulseRotateDeg.toFixed(2)}deg) scale(${finalScaleX.toFixed(4)}, ${finalScaleY.toFixed(4)})`;
      const glowAlpha = (0.24 + this.smoothLipLevel * 0.18).toFixed(2);
      const glowBlur = (34 + this.smoothLipLevel * 10).toFixed(1);
      const filterStr = `drop-shadow(0 18px ${glowBlur}px rgba(15, 23, 42, ${glowAlpha}))`;
      if (this.layerA) {
        this.layerA.style.transform = transform;
        this.layerA.style.filter = filterStr;
      }
      if (this.layerB) {
        this.layerB.style.transform = transform;
        this.layerB.style.filter = filterStr;
      }

      if (this.stageWrap) {
        this.stageWrap.dataset.blink = this.autoBlinkEnabled ? 'on' : 'off';
        this.stageWrap.dataset.speaking = this.speaking || this.smoothLipLevel > 0.02 ? 'on' : 'off';
        this.stageWrap.dataset.lipLevel = this.smoothLipLevel.toFixed(2);
      }
    }

    this.rafId = requestAnimationFrame(this.tick);
  };

  setMood(moodKey: string): void {
    this.currentMood = moodKey.trim().toLowerCase() || 'neutral';
    this.applyMoodImage(this.currentMood, false);
  }

  setMoodIntensity(intensity: number): void {
    this.moodIntensity = Number.isFinite(intensity) ? Math.max(0, Math.min(1, intensity)) : 0.7;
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

  setViewerTransform(transform: AvatarViewerTransform): void {
    this.viewerTransform = clampViewerTransform(transform);
  }

  setPettingState(active: boolean, x = 0, y = 0): void {
    this.pettingActive = active;
    if (active) {
      this.setLookAt(x, y);
    }
  }

  triggerInteractionPulse(zone: AvatarTouchZone, mood: TouchReactionMood): void {
    this.interactionPulse = {
      zone,
      gesture: 'single-tap',
      mood,
      startedAt: performance.now(),
      durationMs: 680,
    };
  }

  triggerGestureReaction(gesture: AvatarGestureKind, region: AvatarHitRegion, mood: MoodKey): void {
    const zone: AvatarTouchZone =
      region === 'head' || region === 'face' || region === 'eyes' || region === 'mouth'
        ? 'head'
        : 'center';
    this.interactionPulse = {
      zone,
      gesture,
      mood,
      startedAt: performance.now(),
      durationMs: gesture === 'rapid-tap' ? 840 : 680,
    };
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
    this.interactionPulse = null;
  }
}
