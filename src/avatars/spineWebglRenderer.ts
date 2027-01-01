import type { SpineMoodBinding, SpinePackMetadata } from '../types/companion.ts';
import type { AvatarTouchZone, TouchReactionMood } from './avatarAdapter.ts';

interface SpineRuntimeLike {
  webgl?: Record<string, unknown>;
  [key: string]: unknown;
}

declare global {
  interface Window {
    spine?: SpineRuntimeLike;
  }
}

interface SpineBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SpineDynamicSkeleton {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  data?: {
    animations?: Array<{ name: string }>;
    skins?: Array<{ name: string }>;
    defaultSkin?: unknown;
  };
  setToSetupPose?: () => void;
  setSkinByName?: (skinName: string) => void;
  setSlotsToSetupPose?: () => void;
  updateWorldTransform?: (physics?: unknown) => void;
  getBounds?: (offset: { x: number; y: number }, size: { x: number; y: number }, temp?: number[]) => void;
  findBone?: (name: string) => { rotation: number; x: number; y: number; data?: { rotation?: number; y?: number } } | null;
}

interface SpineDynamicAnimationState {
  setAnimation: (trackIndex: number, animationName: string, loop: boolean) => unknown;
  addAnimation?: (trackIndex: number, animationName: string, loop: boolean, delay: number) => unknown;
  update: (delta: number) => void;
  apply: (skeleton: SpineDynamicSkeleton) => void;
}

let spineRuntimeLoadPromise: Promise<SpineRuntimeLike> | null = null;

function resolveSpineNamespace(raw: SpineRuntimeLike): Record<string, unknown> {
  if (raw.webgl && typeof raw.webgl === 'object') {
    return { ...raw, ...raw.webgl };
  }
  return raw;
}

export function isValidSpineRuntimeScript(bytes: Uint8Array): boolean {
  if (!bytes || bytes.byteLength < 1024) return false;
  const head = new TextDecoder('utf-8').decode(bytes.subarray(0, Math.min(bytes.byteLength, 24576)));
  const tail = new TextDecoder('utf-8').decode(bytes.subarray(Math.max(0, bytes.byteLength - 16384)));
  const combined = `${head}\n${tail}`;
  return (
    combined.includes('SkeletonJson') ||
    combined.includes('TextureAtlas') ||
    combined.includes('SceneRenderer') ||
    combined.includes('SkeletonRenderer') ||
    /\bspine\b/i.test(combined)
  );
}

export async function ensureSpineRuntimeLoaded(
  readRuntimeBytes: () => Promise<Uint8Array | null>
): Promise<SpineRuntimeLike | null> {
  if (typeof window === 'undefined') return null;
  if (window.spine) return window.spine;

  const bytes = await readRuntimeBytes();
  if (!bytes || bytes.byteLength === 0) {
    return null;
  }

  if (!spineRuntimeLoadPromise) {
    spineRuntimeLoadPromise = new Promise<SpineRuntimeLike>((resolve, reject) => {
      const blob = new Blob([bytes.slice()], { type: 'text/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      const script = document.createElement('script');
      script.src = blobUrl;
      script.async = true;
      script.onload = () => {
        URL.revokeObjectURL(blobUrl);
        if (window.spine) {
          resolve(window.spine);
        } else {
          spineRuntimeLoadPromise = null;
          reject(new Error('등록된 스크립트에서 Spine 웹 런타임 전역 객체를 찾을 수 없습니다.'));
        }
      };
      script.onerror = () => {
        URL.revokeObjectURL(blobUrl);
        spineRuntimeLoadPromise = null;
        reject(new Error('Spine 웹 런타임 스크립트를 실행하지 못했습니다.'));
      };
      document.head.appendChild(script);
    });
  }

  return spineRuntimeLoadPromise;
}

function loadBitmapFromBytes(bytes: Uint8Array, mimeType: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([bytes.slice()], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Spine 아틀라스 텍스처 디코딩에 실패했습니다.'));
    };
    img.src = url;
  });
}

function guessMimeFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'image/png';
}

function findMatchingTexturePath(texturePaths: string[], pageName: string): string | null {
  const lowerPage = pageName.replace(/\\/g, '/').toLowerCase();
  const basePage = lowerPage.split('/').pop() ?? lowerPage;
  for (const path of texturePaths) {
    const lowerPath = path.toLowerCase();
    if (lowerPath === lowerPage || lowerPath.endsWith(`/${lowerPage}`)) {
      return path;
    }
  }
  for (const path of texturePaths) {
    const basePath = path.toLowerCase().split('/').pop();
    if (basePath === basePage) {
      return path;
    }
  }
  return texturePaths[0] ?? null;
}

export class SpineWebglRenderer {
  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext;
  private readonly ns: Record<string, unknown>;
  private readonly skeleton: SpineDynamicSkeleton;
  private readonly animationState: SpineDynamicAnimationState;
  private readonly sceneRenderer: {
    begin?: () => void;
    end?: () => void;
    drawSkeleton?: (skeleton: SpineDynamicSkeleton, premultipliedAlpha?: boolean) => void;
    resize?: (mode?: unknown) => void;
    camera?: {
      position?: { x: number; y: number; set?: (x: number, y: number, z?: number) => void };
      viewportWidth?: number;
      viewportHeight?: number;
      zoom?: number;
      update?: () => void;
    };
    dispose?: () => void;
  };
  private readonly disposables: Array<{ dispose?: () => void }> = [];
  private readonly moodBindings: Record<string, SpineMoodBinding>;
  private readonly availableAnimations: string[];
  private readonly bounds: SpineBounds;
  private readonly headBone: ReturnType<NonNullable<SpineDynamicSkeleton['findBone']>> | null;
  private readonly baseHeadRotation: number;

  private activeMood = 'neutral';
  private activeAnimation: string | null = null;
  private speaking = false;
  private lipSyncLevel = 0;
  private lookX = 0;
  private lookY = 0;
  private smoothLookX = 0;
  private smoothLookY = 0;
  private idleEyeMovement = true;
  private nextIdleAt = 0;
  private idleTargetX = 0;
  private idleTargetY = 0;
  private interactionPulse: {
    zone: AvatarTouchZone;
    mood: TouchReactionMood;
    startedAt: number;
    durationMs: number;
  } | null = null;

  private powerSave30Fps = true;
  private maxDpr = 1.5;
  private paused = false;
  private disposed = false;
  private rafId: number | null = null;
  private lastRenderAt = 0;
  private lastFrameAt = 0;
  private resizeObserver: ResizeObserver | null = null;
  private readonly onContextLostCallback?: () => void;

  private readonly handleContextLost = (e: Event) => {
    e.preventDefault();
    this.pause();
    this.onContextLostCallback?.();
  };

  private constructor(params: {
    container: HTMLElement;
    canvas: HTMLCanvasElement;
    gl: WebGLRenderingContext;
    ns: Record<string, unknown>;
    skeleton: SpineDynamicSkeleton;
    animationState: SpineDynamicAnimationState;
    sceneRenderer: SpineWebglRenderer['sceneRenderer'];
    disposables: Array<{ dispose?: () => void }>;
    moodBindings: Record<string, SpineMoodBinding>;
    availableAnimations: string[];
    bounds: SpineBounds;
    onContextLost?: () => void;
  }) {
    this.container = params.container;
    this.canvas = params.canvas;
    this.gl = params.gl;
    this.ns = params.ns;
    this.skeleton = params.skeleton;
    this.animationState = params.animationState;
    this.sceneRenderer = params.sceneRenderer;
    this.disposables = params.disposables;
    this.moodBindings = params.moodBindings;
    this.availableAnimations = params.availableAnimations;
    this.bounds = params.bounds;
    this.onContextLostCallback = params.onContextLost;

    this.headBone =
      this.skeleton.findBone?.('head') ??
      this.skeleton.findBone?.('Head') ??
      this.skeleton.findBone?.('HEAD') ??
      null;
    this.baseHeadRotation = this.headBone?.data?.rotation ?? this.headBone?.rotation ?? 0;

    const now = performance.now();
    this.nextIdleAt = now + 2000 + Math.random() * 2400;
    this.lastFrameAt = now;
  }

  static async create(params: {
    container: HTMLElement;
    runtime: SpineRuntimeLike;
    files: Map<string, Uint8Array>;
    metadata: SpinePackMetadata;
    moodBindings: Record<string, SpineMoodBinding>;
    powerSave30Fps: boolean;
    maxDpr: number;
    idleEyeMovement: boolean;
    preserveDrawingBuffer?: boolean;
    onContextLost?: () => void;
  }): Promise<SpineWebglRenderer> {
    const ns = resolveSpineNamespace(params.runtime);
    const TextureAtlasCtor = ns.TextureAtlas as (new (...args: unknown[]) => unknown) | undefined;
    const GLTextureCtor = ns.GLTexture as (new (gl: unknown, img: HTMLImageElement) => { dispose?: () => void }) | undefined;
    const AtlasAttachmentLoaderCtor = ns.AtlasAttachmentLoader as (new (atlas: unknown) => unknown) | undefined;
    const SkeletonCtor = ns.Skeleton as (new (data: unknown) => SpineDynamicSkeleton) | undefined;
    const AnimationStateDataCtor = ns.AnimationStateData as (new (data: unknown) => { defaultMix?: number }) | undefined;
    const AnimationStateCtor = ns.AnimationState as (new (stateData: unknown) => SpineDynamicAnimationState) | undefined;
    const SceneRendererCtor = ns.SceneRenderer as
      | (new (canvas: HTMLCanvasElement, gl: unknown) => SpineWebglRenderer['sceneRenderer'])
      | undefined;

    if (
      !TextureAtlasCtor ||
      !GLTextureCtor ||
      !AtlasAttachmentLoaderCtor ||
      !SkeletonCtor ||
      !AnimationStateDataCtor ||
      !AnimationStateCtor ||
      !SceneRendererCtor
    ) {
      throw new Error('등록된 Spine 런타임에서 WebGL 렌더러 인터페이스를 찾을 수 없습니다.');
    }

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.pointerEvents = 'none';

    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: Boolean(params.preserveDrawingBuffer),
    });
    if (!gl) {
      throw new Error('WebGL 렌더링 컨텍스트를 생성할 수 없습니다.');
    }

    const ManagedContextCtor = ns.ManagedWebGLRenderingContext as (new (canvasOrGl: unknown, config?: unknown) => unknown) | undefined;
    const glContextArg = ManagedContextCtor ? new ManagedContextCtor(gl) : gl;

    // Load all atlas textures from memory via Blob URL (revoked immediately on decode)
    const decodedImages = new Map<string, HTMLImageElement>();
    for (const texPath of params.metadata.texturePaths) {
      const texBytes = params.files.get(texPath);
      if (!texBytes || texBytes.byteLength === 0) continue;
      const img = await loadBitmapFromBytes(texBytes, guessMimeFromPath(texPath));
      decodedImages.set(texPath, img);
    }

    const atlasBytes = params.files.get(params.metadata.atlasPath);
    if (!atlasBytes) {
      throw new Error('Spine 아틀라스 파일을 읽지 못했습니다.');
    }
    const atlasText = new TextDecoder('utf-8').decode(atlasBytes);

    const disposables: Array<{ dispose?: () => void }> = [];
    const glTextureByPath = new Map<string, { dispose?: () => void }>();

    const getOrCreateGlTexture = (pageName: string): { dispose?: () => void } => {
      const matchedPath = findMatchingTexturePath(params.metadata.texturePaths, pageName);
      if (!matchedPath) {
        throw new Error(`아틀라스 텍스처를 찾을 수 없습니다: ${pageName}`);
      }
      const existing = glTextureByPath.get(matchedPath);
      if (existing) return existing;
      const img = decodedImages.get(matchedPath);
      if (!img) {
        throw new Error(`텍스처 이미지 디코딩 결과를 찾을 수 없습니다: ${pageName}`);
      }
      const glTex = new GLTextureCtor(glContextArg, img);
      glTextureByPath.set(matchedPath, glTex);
      disposables.push(glTex);
      return glTex;
    };

    // Support both Spine 3.8 (2-arg callback) and Spine 4.x (1-arg + page.setTexture)
    let atlas: { pages?: Array<{ name?: string; setTexture?: (tex: unknown) => void }>; dispose?: () => void };
    if (TextureAtlasCtor.length >= 2) {
      atlas = new TextureAtlasCtor(atlasText, (line: string) => getOrCreateGlTexture(line)) as typeof atlas;
    } else {
      atlas = new TextureAtlasCtor(atlasText) as typeof atlas;
      for (const page of atlas.pages ?? []) {
        if (page && typeof page.setTexture === 'function') {
          page.setTexture(getOrCreateGlTexture(page.name ?? ''));
        }
      }
    }
    disposables.push(atlas);

    const attachmentLoader = new AtlasAttachmentLoaderCtor(atlas);
    const skeletonBytes = params.files.get(params.metadata.skeletonPath);
    if (!skeletonBytes) {
      throw new Error('Spine 스켈레톤 데이터를 읽지 못했습니다.');
    }

    let skeletonData: unknown;
    if (params.metadata.skeletonFormat === 'skel') {
      const SkeletonBinaryCtor = ns.SkeletonBinary as
        | (new (loader: unknown) => { readSkeletonData: (data: Uint8Array) => unknown })
        | undefined;
      if (!SkeletonBinaryCtor) {
        throw new Error('등록된 Spine 런타임이 바이너리 .skel 로더를 지원하지 않습니다.');
      }
      const binaryReader = new SkeletonBinaryCtor(attachmentLoader);
      skeletonData = binaryReader.readSkeletonData(skeletonBytes.slice());
    } else {
      const SkeletonJsonCtor = ns.SkeletonJson as
        | (new (loader: unknown) => { readSkeletonData: (data: unknown) => unknown })
        | undefined;
      if (!SkeletonJsonCtor) {
        throw new Error('등록된 Spine 런타임이 JSON 스켈레톤 로더를 지원하지 않습니다.');
      }
      const jsonReader = new SkeletonJsonCtor(attachmentLoader);
      const rawJson = JSON.parse(new TextDecoder('utf-8').decode(skeletonBytes));
      skeletonData = jsonReader.readSkeletonData(rawJson);
    }

    const skeleton = new SkeletonCtor(skeletonData);
    skeleton.setToSetupPose?.();
    skeleton.updateWorldTransform?.();

    const stateData = new AnimationStateDataCtor(skeletonData);
    stateData.defaultMix = 0.2;
    const animationState = new AnimationStateCtor(stateData);

    const availableAnimations =
      Array.isArray(skeleton.data?.animations) && skeleton.data.animations.length > 0
        ? skeleton.data.animations.map((a) => a.name).filter(Boolean)
        : params.metadata.animations;

    const sceneRenderer = new SceneRendererCtor(canvas, glContextArg);
    disposables.push(sceneRenderer);

    // Measure skeleton bounds for framing
    const offsetVec = { x: 0, y: 0 };
    const sizeVec = { x: 0, y: 0 };
    const Vector2Ctor = ns.Vector2 as (new () => { x: number; y: number }) | undefined;
    const offObj = Vector2Ctor ? new Vector2Ctor() : offsetVec;
    const sizeObj = Vector2Ctor ? new Vector2Ctor() : sizeVec;
    try {
      skeleton.getBounds?.(offObj, sizeObj, []);
    } catch {
      offObj.x = -200;
      offObj.y = 0;
      sizeObj.x = 400;
      sizeObj.y = 600;
    }

    const bounds: SpineBounds = {
      x: Number.isFinite(offObj.x) ? offObj.x : -200,
      y: Number.isFinite(offObj.y) ? offObj.y : 0,
      width: Number.isFinite(sizeObj.x) && sizeObj.x > 10 ? sizeObj.x : 400,
      height: Number.isFinite(sizeObj.y) && sizeObj.y > 10 ? sizeObj.y : 600,
    };

    params.container.innerHTML = '';
    params.container.appendChild(canvas);

    const instance = new SpineWebglRenderer({
      container: params.container,
      canvas,
      gl,
      ns,
      skeleton,
      animationState,
      sceneRenderer,
      disposables,
      moodBindings: params.moodBindings,
      availableAnimations,
      bounds,
      onContextLost: params.onContextLost,
    });

    instance.powerSave30Fps = params.powerSave30Fps;
    instance.maxDpr = Math.max(1.5, Math.min(2.0, params.maxDpr));
    instance.idleEyeMovement = params.idleEyeMovement;

    canvas.addEventListener('webglcontextlost', instance.handleContextLost, false);
    instance.syncCanvasSize();
    if (typeof ResizeObserver !== 'undefined') {
      instance.resizeObserver = new ResizeObserver(() => instance.syncCanvasSize());
      instance.resizeObserver.observe(params.container);
    }

    instance.setMood('neutral');
    instance.startLoop();
    return instance;
  }

  private syncCanvasSize(): void {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width));
    const cssH = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, Math.max(1.5, Math.min(2.0, this.maxDpr)));
    const nextW = Math.max(1, Math.round(cssW * dpr));
    const nextH = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== nextW || this.canvas.height !== nextH) {
      this.canvas.width = nextW;
      this.canvas.height = nextH;
    }
    this.gl.viewport(0, 0, nextW, nextH);

    const cam = this.sceneRenderer.camera;
    if (cam) {
      const centerX = this.bounds.x + this.bounds.width * 0.5;
      const centerY = this.bounds.y + this.bounds.height * 0.48;
      if (cam.position?.set) {
        cam.position.set(centerX, centerY, 0);
      } else if (cam.position) {
        cam.position.x = centerX;
        cam.position.y = centerY;
      }
      const paddedW = this.bounds.width * 1.18;
      const paddedH = this.bounds.height * 1.14;
      const canvasAspect = nextW / Math.max(1, nextH);
      const modelAspect = paddedW / Math.max(1, paddedH);
      if (canvasAspect > modelAspect) {
        cam.viewportHeight = paddedH;
        cam.viewportWidth = paddedH * canvasAspect;
      } else {
        cam.viewportWidth = paddedW;
        cam.viewportHeight = paddedW / Math.max(0.01, canvasAspect);
      }
      cam.update?.();
    } else {
      const resizeModeEnum = this.ns.ResizeMode as { Fit?: unknown } | undefined;
      this.sceneRenderer.resize?.(resizeModeEnum?.Fit ?? 0);
    }
  }

  private startLoop(): void {
    if (this.disposed || this.paused || this.rafId !== null) return;
    this.lastRenderAt = 0;
    this.lastFrameAt = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number) => {
    if (this.disposed || this.paused) {
      this.rafId = null;
      return;
    }
    const minIntervalMs = this.powerSave30Fps ? 33.3 : 16.0;
    if (this.lastRenderAt === 0 || now - this.lastRenderAt >= minIntervalMs) {
      const deltaSec = Math.min(0.1, Math.max(0.001, (now - this.lastFrameAt) * 0.001));
      this.lastRenderAt = now;
      this.lastFrameAt = now;
      this.updateAndRender(now, deltaSec);
    }
    this.rafId = requestAnimationFrame(this.frame);
  };

  private updateAndRender(now: number, deltaSec: number): void {
    const t = now * 0.001;

    if (this.idleEyeMovement && now >= this.nextIdleAt) {
      this.nextIdleAt = now + 2200 + Math.random() * 2600;
      this.idleTargetX = (Math.random() - 0.5) * 0.35;
      this.idleTargetY = (Math.random() - 0.5) * 0.2;
    }
    const desiredX = Math.max(-1, Math.min(1, this.lookX + (this.idleEyeMovement ? this.idleTargetX : 0)));
    const desiredY = Math.max(-1, Math.min(1, this.lookY + (this.idleEyeMovement ? this.idleTargetY : 0)));
    this.smoothLookX += (desiredX - this.smoothLookX) * 0.14;
    this.smoothLookY += (desiredY - this.smoothLookY) * 0.14;

    let pulseX = 0;
    let pulseY = 0;
    let pulseRotDeg = 0;
    let pulseScale = 1;
    if (this.interactionPulse) {
      const elapsed = now - this.interactionPulse.startedAt;
      if (elapsed >= this.interactionPulse.durationMs) {
        this.interactionPulse = null;
      } else {
        const progress = Math.max(0, Math.min(1, elapsed / this.interactionPulse.durationMs));
        const env = Math.sin(progress * Math.PI);
        if (this.interactionPulse.zone === 'head') {
          pulseY = -this.bounds.height * 0.012 * env;
          pulseRotDeg = Math.sin(progress * Math.PI * 2) * 5;
        } else if (this.interactionPulse.zone === 'center') {
          pulseX = Math.sin(progress * Math.PI * 2) * this.bounds.width * 0.018;
          pulseRotDeg = Math.sin(progress * Math.PI * 2) * 4;
        } else {
          pulseY = this.bounds.height * 0.03 * env;
          pulseScale = 1 + 0.018 * env;
        }
      }
    }

    const lipBoost = this.lipSyncLevel > 0.01
      ? this.lipSyncLevel
      : this.speaking
        ? 0.2 + 0.35 * Math.abs(Math.sin(t * 13))
        : 0;

    this.animationState.update(deltaSec);
    this.animationState.apply(this.skeleton);

    this.skeleton.x = this.smoothLookX * this.bounds.width * 0.025 + pulseX;
    this.skeleton.y = -this.smoothLookY * this.bounds.height * 0.012 + pulseY + lipBoost * this.bounds.height * 0.008;
    const scaleBoost = pulseScale * (1 + lipBoost * 0.012);
    this.skeleton.scaleX = scaleBoost;
    this.skeleton.scaleY = scaleBoost;

    if (this.headBone) {
      this.headBone.rotation = this.baseHeadRotation - this.smoothLookX * 4 + pulseRotDeg;
    }

    const PhysicsEnum = this.ns.Physics as { update?: unknown } | undefined;
    if (PhysicsEnum && 'update' in PhysicsEnum) {
      this.skeleton.updateWorldTransform?.(PhysicsEnum.update);
    } else {
      this.skeleton.updateWorldTransform?.();
    }

    const gl = this.gl;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.sceneRenderer.begin?.();
    this.sceneRenderer.drawSkeleton?.(this.skeleton, true);
    this.sceneRenderer.end?.();
  }

  setMood(moodKey: string): void {
    const normalized = moodKey.trim().toLowerCase() || 'neutral';
    this.activeMood = normalized;
    const binding = this.moodBindings[normalized] ?? this.moodBindings.neutral;

    if (binding?.skinName) {
      try {
        this.skeleton.setSkinByName?.(binding.skinName);
        this.skeleton.setSlotsToSetupPose?.();
      } catch {
        // Ignore unknown skin
      }
    }

    const targetAnim =
      binding?.animationName ??
      this.availableAnimations.find((name) => name.toLowerCase().includes(normalized)) ??
      this.availableAnimations[0];

    if (targetAnim && targetAnim !== this.activeAnimation) {
      try {
        const shouldLoop = binding?.loop ?? true;
        this.animationState.setAnimation(0, targetAnim, shouldLoop);
        if (!shouldLoop) {
          const fallbackIdle = this.moodBindings.neutral?.animationName ?? this.availableAnimations[0];
          if (fallbackIdle && fallbackIdle !== targetAnim) {
            this.animationState.addAnimation?.(0, fallbackIdle, true, 0);
          }
        }
        this.activeAnimation = targetAnim;
      } catch {
        // Ignore missing animation name
      }
    }
  }

  setSpeaking(active: boolean): void {
    this.speaking = active;
  }

  setAudioLipSyncLevel(level: number): void {
    this.lipSyncLevel = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0));
  }

  setLookAt(x: number, y: number): void {
    this.lookX = Math.max(-1, Math.min(1, Number.isFinite(x) ? x : 0));
    this.lookY = Math.max(-1, Math.min(1, Number.isFinite(y) ? y : 0));
  }

  setIdleEyeMovement(enabled: boolean): void {
    this.idleEyeMovement = enabled;
    if (!enabled) {
      this.idleTargetX = 0;
      this.idleTargetY = 0;
    }
  }

  triggerInteractionPulse(zone: AvatarTouchZone, mood: TouchReactionMood): void {
    this.interactionPulse = {
      zone,
      mood,
      startedAt: performance.now(),
      durationMs: 700,
    };
    const binding = this.moodBindings[mood];
    if (binding?.animationName && binding.animationName !== this.activeAnimation) {
      this.setMood(mood);
    }
  }

  updateRenderOptions(opts: { powerSave30Fps?: boolean; maxDpr?: number }): void {
    if (typeof opts.powerSave30Fps === 'boolean') {
      this.powerSave30Fps = opts.powerSave30Fps;
    }
    if (typeof opts.maxDpr === 'number' && Number.isFinite(opts.maxDpr)) {
      this.maxDpr = Math.max(1.5, Math.min(2.0, opts.maxDpr));
      this.syncCanvasSize();
    }
  }

  pause(): void {
    this.paused = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  resume(): void {
    if (this.disposed) return;
    this.paused = false;
    this.startLoop();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost, false);

    for (const item of this.disposables) {
      try {
        item.dispose?.();
      } catch {
        // Ignore teardown errors
      }
    }
    this.disposables.length = 0;

    try {
      const loseExt = this.gl.getExtension('WEBGL_lose_context');
      loseExt?.loseContext();
    } catch {
      // Ignore context loss errors
    }

    if (this.canvas.parentElement === this.container) {
      this.container.removeChild(this.canvas);
    }
    void this.activeMood;
  }
}
