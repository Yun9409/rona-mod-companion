import {
  AmbientLight,
  Box3,
  DirectionalLight,
  HemisphereLight,
  Material,
  MathUtils,
  Mesh,
  Object3D,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  Texture,
  Vector3,
  WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import type { VrmMoodBinding } from '../types/companion.ts';
import type { AvatarTouchZone, LipSyncVisemeWeights, TouchReactionMood } from './avatarAdapter.ts';

const DEFAULT_MOOD_EXPRESSION_FALLBACKS: Record<string, string[]> = {
  neutral: ['neutral'],
  happy: ['happy', 'relaxed'],
  shy: ['relaxed', 'happy'],
  surprised: ['surprised'],
  sad: ['sad'],
  angry: ['angry'],
};

const VRM0_NAME_ALIASES: Record<string, string> = {
  joy: 'happy',
  sorrow: 'sad',
  fun: 'relaxed',
  a: 'aa',
  i: 'ih',
  u: 'ou',
  e: 'ee',
  o: 'oh',
  blink_l: 'blinkLeft',
  blink_r: 'blinkRight',
};

function disposeMaterialAndTextures(material: Material): void {
  const matRecord = material as unknown as Record<string, unknown>;
  for (const value of Object.values(matRecord)) {
    if (value instanceof Texture) {
      value.dispose();
    }
  }
  const uniforms = matRecord.uniforms as Record<string, { value?: unknown }> | undefined;
  if (uniforms && typeof uniforms === 'object') {
    for (const uniform of Object.values(uniforms)) {
      if (uniform && uniform.value instanceof Texture) {
        uniform.value.dispose();
      }
    }
  }
  material.dispose();
}

export class VrmWebglRenderer {
  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly camera: PerspectiveCamera;
  private readonly vrm: VRM;
  private readonly lookAtTarget: Object3D;
  private readonly moodBindings: Record<string, VrmMoodBinding>;

  private readonly baseHeadY: number;
  private readonly baseCameraZ: number;
  private readonly baseSceneY: number;

  private activeMood = 'neutral';
  private activeExpressionTargets = new Map<string, number>();
  private currentExpressionWeights = new Map<string, number>();

  private autoBlink = true;
  private idleEyeMovement = true;
  private speaking = false;
  private lipSyncLevel = 0;
  private visemeTargets: LipSyncVisemeWeights | null = null;
  private smoothAa = 0;
  private smoothIh = 0;
  private smoothOu = 0;

  private lookX = 0;
  private lookY = 0;
  private smoothLookX = 0;
  private smoothLookY = 0;
  private nextBlinkAt = 0;
  private blinkPhaseStart = 0;
  private nextIdleEyeAt = 0;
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
    renderer: WebGLRenderer;
    scene: Scene;
    camera: PerspectiveCamera;
    vrm: VRM;
    lookAtTarget: Object3D;
    moodBindings: Record<string, VrmMoodBinding>;
    baseHeadY: number;
    baseCameraZ: number;
    baseSceneY: number;
    onContextLost?: () => void;
  }) {
    this.container = params.container;
    this.canvas = params.canvas;
    this.renderer = params.renderer;
    this.scene = params.scene;
    this.camera = params.camera;
    this.vrm = params.vrm;
    this.lookAtTarget = params.lookAtTarget;
    this.moodBindings = params.moodBindings;
    this.baseHeadY = params.baseHeadY;
    this.baseCameraZ = params.baseCameraZ;
    this.baseSceneY = params.baseSceneY;
    this.onContextLostCallback = params.onContextLost;

    const now = performance.now();
    this.nextBlinkAt = now + 2200 + Math.random() * 2600;
    this.nextIdleEyeAt = now + 1800 + Math.random() * 2400;
    this.lastFrameAt = now;
  }

  static async create(params: {
    container: HTMLElement;
    vrmBytes: Uint8Array;
    moodBindings: Record<string, VrmMoodBinding>;
    powerSave30Fps: boolean;
    maxDpr: number;
    autoBlink: boolean;
    idleEyeMovement: boolean;
    preserveDrawingBuffer?: boolean;
    onContextLost?: () => void;
  }): Promise<VrmWebglRenderer> {
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.pointerEvents = 'none';

    const glProbe =
      canvas.getContext('webgl2', {
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        powerPreference: 'default',
        preserveDrawingBuffer: Boolean(params.preserveDrawingBuffer),
      }) ||
      canvas.getContext('webgl', {
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        powerPreference: 'default',
        preserveDrawingBuffer: Boolean(params.preserveDrawingBuffer),
      });

    if (!glProbe) {
      throw new Error('WebGL 렌더링 컨텍스트를 생성할 수 없습니다.');
    }

    const renderer = new WebGLRenderer({
      canvas,
      context: glProbe,
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: 'default',
      preserveDrawingBuffer: Boolean(params.preserveDrawingBuffer),
    });
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);

    const scene = new Scene();
    const hemiLight = new HemisphereLight(0xffffff, 0xcbd5e1, 1.05);
    scene.add(hemiLight);

    const keyLight = new DirectionalLight(0xffffff, 1.25);
    keyLight.position.set(1.2, 2.0, 2.4);
    scene.add(keyLight);

    const rimLight = new DirectionalLight(0xe0f2fe, 0.55);
    rimLight.position.set(-1.6, 1.4, -1.8);
    scene.add(rimLight);

    const ambientLight = new AmbientLight(0xffffff, 0.3);
    scene.add(ambientLight);

    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));

    let vrm: VRM | undefined;
    try {
      const arrayBuffer = params.vrmBytes.slice().buffer;
      const gltf = await loader.parseAsync(arrayBuffer, '');
      vrm = gltf.userData.vrm as VRM | undefined;
      if (!vrm) {
        throw new Error('VRM 모델 데이터를 해석할 수 없습니다.');
      }
      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.rotateVRM0(vrm);
      vrm.scene.traverse((obj) => {
        if (obj instanceof Mesh) {
          obj.frustumCulled = false;
        }
      });
    } catch (err) {
      renderer.renderLists.dispose();
      renderer.dispose();
      try {
        renderer.forceContextLoss();
      } catch {
        // Ignore context loss errors during failed init
      }
      throw err instanceof Error ? err : new Error('VRM 모델 로딩에 실패했습니다.');
    }

    scene.add(vrm.scene);

    // Apply natural relaxed arm pose so avatar does not stand in T-pose
    const leftUpperArm = vrm.humanoid?.getNormalizedBoneNode('leftUpperArm');
    const rightUpperArm = vrm.humanoid?.getNormalizedBoneNode('rightUpperArm');
    if (leftUpperArm) leftUpperArm.rotation.z = -1.16;
    if (rightUpperArm) rightUpperArm.rotation.z = 1.16;
    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);

    // Compute camera framing around upper body & face
    const bounds = new Box3().setFromObject(vrm.scene);
    const size = bounds.getSize(new Vector3());
    const center = bounds.getCenter(new Vector3());
    const modelHeight = Math.max(0.4, size.y || 1.5);

    const headNode = vrm.humanoid?.getNormalizedBoneNode('head');
    const chestNode =
      vrm.humanoid?.getNormalizedBoneNode('upperChest') ??
      vrm.humanoid?.getNormalizedBoneNode('chest');

    const headPos = new Vector3();
    if (headNode) {
      headNode.getWorldPosition(headPos);
    } else {
      headPos.set(center.x, bounds.min.y + modelHeight * 0.86, center.z);
    }

    const chestPos = new Vector3();
    if (chestNode) {
      chestNode.getWorldPosition(chestPos);
    } else {
      chestPos.set(center.x, bounds.min.y + modelHeight * 0.68, center.z);
    }

    const targetY = MathUtils.lerp(chestPos.y, headPos.y, 0.56);
    const cameraDistance = Math.max(1.05, modelHeight * 1.12);
    const camera = new PerspectiveCamera(28, 1, 0.1, 20);
    camera.position.set(center.x, targetY + modelHeight * 0.03, center.z + cameraDistance);
    camera.lookAt(center.x, targetY, center.z);

    const lookAtTarget = new Object3D();
    lookAtTarget.position.set(center.x, headPos.y, center.z + cameraDistance);
    scene.add(lookAtTarget);
    if (vrm.lookAt) {
      vrm.lookAt.target = lookAtTarget;
      vrm.lookAt.autoUpdate = true;
    }

    params.container.innerHTML = '';
    params.container.appendChild(canvas);

    const instance = new VrmWebglRenderer({
      container: params.container,
      canvas,
      renderer,
      scene,
      camera,
      vrm,
      lookAtTarget,
      moodBindings: params.moodBindings,
      baseHeadY: headPos.y,
      baseCameraZ: center.z + cameraDistance,
      baseSceneY: vrm.scene.position.y,
      onContextLost: params.onContextLost,
    });

    instance.powerSave30Fps = params.powerSave30Fps;
    instance.maxDpr = Math.max(1.5, Math.min(2.0, params.maxDpr));
    instance.autoBlink = params.autoBlink;
    instance.idleEyeMovement = params.idleEyeMovement;

    canvas.addEventListener('webglcontextlost', instance.handleContextLost, false);
    instance.syncCanvasSize();
    if (typeof ResizeObserver !== 'undefined') {
      instance.resizeObserver = new ResizeObserver(() => instance.syncCanvasSize());
      instance.resizeObserver.observe(params.container);
    }

    instance.startLoop();
    return instance;
  }

  private resolveExpressionName(rawName?: string): string | null {
    if (!rawName || !this.vrm.expressionManager) return null;
    if (this.vrm.expressionManager.getExpression(rawName)) {
      return rawName;
    }
    const lower = rawName.trim().toLowerCase();
    const alias = VRM0_NAME_ALIASES[lower];
    if (alias && this.vrm.expressionManager.getExpression(alias)) {
      return alias;
    }
    for (const key of Object.keys(this.vrm.expressionManager.expressionMap)) {
      if (key.toLowerCase() === lower) {
        return key;
      }
    }
    return null;
  }

  private setExpressionSafe(name: string, value: number): void {
    const em = this.vrm.expressionManager;
    if (!em) return;
    const resolved = this.resolveExpressionName(name);
    if (!resolved) return;
    em.setValue(resolved, MathUtils.clamp(value, 0, 1));
  }

  private syncCanvasSize(): void {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width));
    const cssH = Math.max(1, Math.round(rect.height));
    const cappedDpr = Math.min(window.devicePixelRatio || 1, Math.max(1.5, Math.min(2.0, this.maxDpr)));
    this.renderer.setPixelRatio(cappedDpr);
    this.renderer.setSize(cssW, cssH, false);
    this.camera.aspect = cssW / Math.max(1, cssH);
    this.camera.updateProjectionMatrix();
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
      this.updateFrame(now, deltaSec);
      this.renderer.render(this.scene, this.camera);
    }
    this.rafId = requestAnimationFrame(this.frame);
  };

  private updateFrame(now: number, deltaSec: number): void {
    const t = now * 0.001;

    // 1. Idle eye saccade + pointer look-at
    if (this.idleEyeMovement && now >= this.nextIdleEyeAt) {
      this.nextIdleEyeAt = now + 2200 + Math.random() * 2800;
      this.idleTargetX = (Math.random() - 0.5) * 0.38;
      this.idleTargetY = (Math.random() - 0.5) * 0.22;
    }
    const shyOffsetX = this.activeMood === 'shy' ? 0.22 : 0;
    const shyOffsetY = this.activeMood === 'shy' ? 0.14 : 0;
    const desiredX = MathUtils.clamp(
      this.lookX + (this.idleEyeMovement ? this.idleTargetX : 0) + shyOffsetX,
      -1,
      1
    );
    const desiredY = MathUtils.clamp(
      this.lookY + (this.idleEyeMovement ? this.idleTargetY : 0) + shyOffsetY,
      -1,
      1
    );
    const lookLerp = Math.min(1, deltaSec * 7.5);
    this.smoothLookX = MathUtils.lerp(this.smoothLookX, desiredX, lookLerp);
    this.smoothLookY = MathUtils.lerp(this.smoothLookY, desiredY, lookLerp);

    this.lookAtTarget.position.set(
      this.smoothLookX * 0.95,
      this.baseHeadY - this.smoothLookY * 0.55,
      this.baseCameraZ
    );

    // 2. Touch interaction procedural offsets
    let pulseHeadPitch = 0;
    let pulseHeadRoll = 0;
    let pulseHeadYaw = 0;
    let pulseBounceY = 0;
    let pulseMoodBoost = 0;
    let pulseZone: AvatarTouchZone | null = null;
    if (this.interactionPulse) {
      const elapsed = now - this.interactionPulse.startedAt;
      if (elapsed >= this.interactionPulse.durationMs) {
        this.interactionPulse = null;
      } else {
        const progress = MathUtils.clamp(elapsed / this.interactionPulse.durationMs, 0, 1);
        const env = Math.sin(progress * Math.PI);
        pulseZone = this.interactionPulse.zone;
        pulseMoodBoost = env;
        if (pulseZone === 'head') {
          pulseHeadPitch = 0.11 * env;
          pulseHeadRoll = Math.sin(progress * Math.PI * 2) * 0.12;
          pulseBounceY = -0.012 * env;
        } else if (pulseZone === 'center') {
          pulseHeadYaw = -0.14 * env;
          pulseHeadRoll = 0.12 * env;
        } else {
          pulseHeadPitch = -0.1 * env;
          pulseBounceY = 0.035 * env * (1 - progress * 0.35);
        }
      }
    }

    // 3. Subtle breathing, head/neck gaze tracking, and touch pulse
    const breath = Math.sin(t * 1.55);
    const spine = this.vrm.humanoid?.getNormalizedBoneNode('spine');
    const chest = this.vrm.humanoid?.getNormalizedBoneNode('chest');
    const neck = this.vrm.humanoid?.getNormalizedBoneNode('neck');
    const head = this.vrm.humanoid?.getNormalizedBoneNode('head');

    if (spine) {
      spine.rotation.x = breath * 0.018;
      spine.rotation.y = this.smoothLookX * 0.04;
    }
    if (chest) {
      chest.rotation.x = breath * 0.016;
    }
    if (neck) {
      neck.rotation.y = this.smoothLookX * 0.12 + pulseHeadYaw * 0.4;
      neck.rotation.x = this.smoothLookY * 0.08 + pulseHeadPitch * 0.4;
    }
    if (head) {
      head.rotation.y = this.smoothLookX * 0.18 + pulseHeadYaw * 0.6;
      head.rotation.x = this.smoothLookY * 0.12 + pulseHeadPitch * 0.6;
      head.rotation.z = -this.smoothLookX * 0.06 + pulseHeadRoll + (this.activeMood === 'shy' ? 0.06 : 0);
    }
    this.vrm.scene.position.y = this.baseSceneY + breath * 0.004 + pulseBounceY;

    // 4. Mood expression weights (smooth lerp)
    const em = this.vrm.expressionManager;
    if (em) {
      const exprLerp = Math.min(1, deltaSec * 9.5);
      const trackedKeys = new Set<string>([
        ...this.currentExpressionWeights.keys(),
        ...this.activeExpressionTargets.keys(),
      ]);
      for (const exprName of trackedKeys) {
        const target = this.activeExpressionTargets.get(exprName) ?? 0;
        const prev = this.currentExpressionWeights.get(exprName) ?? 0;
        const next = MathUtils.lerp(prev, target, exprLerp);
        if (Math.abs(next) < 0.002 && target === 0) {
          this.currentExpressionWeights.delete(exprName);
          this.setExpressionSafe(exprName, 0);
        } else {
          this.currentExpressionWeights.set(exprName, next);
          this.setExpressionSafe(exprName, next);
        }
      }

      if (pulseZone === 'lower' && pulseMoodBoost > 0.01) {
        this.setExpressionSafe('surprised', Math.max(this.currentExpressionWeights.get('surprised') ?? 0, pulseMoodBoost * 0.75));
      } else if (pulseZone === 'head' && pulseMoodBoost > 0.01) {
        this.setExpressionSafe('happy', Math.max(this.currentExpressionWeights.get('happy') ?? 0, pulseMoodBoost * 0.7));
      }

      // 5. Auto blink
      let blinkWeight = 0;
      if (this.autoBlink) {
        if (this.blinkPhaseStart === 0 && now >= this.nextBlinkAt) {
          this.blinkPhaseStart = now;
        }
        if (this.blinkPhaseStart > 0) {
          const dt = now - this.blinkPhaseStart;
          const duration = 170;
          if (dt >= duration) {
            this.blinkPhaseStart = 0;
            this.nextBlinkAt = now + 2600 + Math.random() * 3200;
          } else {
            const half = duration * 0.5;
            blinkWeight = dt < half ? dt / half : 1 - (dt - half) / half;
          }
        }
      }
      if (this.resolveExpressionName('blink')) {
        this.setExpressionSafe('blink', blinkWeight);
      } else {
        this.setExpressionSafe('blinkLeft', blinkWeight);
        this.setExpressionSafe('blinkRight', blinkWeight);
      }

      // 6. Lip-sync viseme blendshapes (aa, ih, ou)
      let targetAa = 0;
      let targetIh = 0;
      let targetOu = 0;

      if (this.visemeTargets && this.visemeTargets.level > 0.01) {
        targetAa = this.visemeTargets.aa;
        targetIh = this.visemeTargets.ih;
        targetOu = this.visemeTargets.ou;
      } else if (this.lipSyncLevel > 0.01 || this.speaking) {
        const base = Math.max(
          this.lipSyncLevel,
          this.speaking ? 0.22 + 0.42 * Math.abs(Math.sin(t * 13.5)) : 0
        );
        const modIh = 0.5 + 0.5 * Math.sin(t * 9.2);
        const modOu = 0.5 + 0.5 * Math.cos(t * 7.1 + 0.8);
        targetAa = MathUtils.clamp(base * 0.82, 0, 1);
        targetIh = MathUtils.clamp(base * 0.34 * modIh, 0, 0.75);
        targetOu = MathUtils.clamp(base * 0.42 * modOu, 0, 0.8);
      }

      const lipLerp = Math.min(1, deltaSec * 22);
      this.smoothAa = MathUtils.lerp(this.smoothAa, targetAa, lipLerp);
      this.smoothIh = MathUtils.lerp(this.smoothIh, targetIh, lipLerp);
      this.smoothOu = MathUtils.lerp(this.smoothOu, targetOu, lipLerp);

      if (this.smoothAa < 0.005) this.smoothAa = 0;
      if (this.smoothIh < 0.005) this.smoothIh = 0;
      if (this.smoothOu < 0.005) this.smoothOu = 0;

      this.setExpressionSafe('aa', this.smoothAa);
      this.setExpressionSafe('ih', this.smoothIh);
      this.setExpressionSafe('ou', this.smoothOu);
    }

    this.vrm.update(deltaSec);
  }

  setMood(moodKey: string): void {
    const normalized = moodKey.trim().toLowerCase() || 'neutral';
    this.activeMood = normalized;
    this.activeExpressionTargets.clear();

    const binding = this.moodBindings[normalized];
    if (binding?.expressionName) {
      const resolved = this.resolveExpressionName(binding.expressionName);
      if (resolved) {
        this.activeExpressionTargets.set(resolved, MathUtils.clamp(binding.weight ?? 0.85, 0, 1));
        return;
      }
    }

    const fallbacks = DEFAULT_MOOD_EXPRESSION_FALLBACKS[normalized] ?? [normalized];
    for (const candidate of fallbacks) {
      const resolved = this.resolveExpressionName(candidate);
      if (resolved) {
        const weight = normalized === 'neutral' ? 0 : normalized === 'shy' ? 0.55 : 0.85;
        if (weight > 0) {
          this.activeExpressionTargets.set(resolved, weight);
        }
        break;
      }
    }
  }

  setSpeaking(active: boolean): void {
    this.speaking = active;
    if (!active && this.lipSyncLevel <= 0.01) {
      this.visemeTargets = null;
    }
  }

  setAudioLipSyncLevel(level: number): void {
    const clamped = MathUtils.clamp(Number.isFinite(level) ? level : 0, 0, 1);
    this.lipSyncLevel = clamped;
    if (clamped <= 0.005) {
      this.visemeTargets = null;
    }
  }

  setLipSyncViseme(weights: LipSyncVisemeWeights): void {
    const level = MathUtils.clamp(Number.isFinite(weights.level) ? weights.level : 0, 0, 1);
    this.lipSyncLevel = level;
    if (level <= 0.005) {
      this.visemeTargets = null;
      return;
    }
    this.visemeTargets = {
      level,
      aa: MathUtils.clamp(weights.aa, 0, 1),
      ih: MathUtils.clamp(weights.ih, 0, 1),
      ou: MathUtils.clamp(weights.ou, 0, 1),
    };
  }

  setAutoBlink(enabled: boolean): void {
    this.autoBlink = enabled;
    if (!enabled) {
      this.blinkPhaseStart = 0;
    }
  }

  setLookAt(x: number, y: number): void {
    this.lookX = MathUtils.clamp(Number.isFinite(x) ? x : 0, -1, 1);
    this.lookY = MathUtils.clamp(Number.isFinite(y) ? y : 0, -1, 1);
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
      durationMs: 740,
    };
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

    if (this.vrm.lookAt) {
      this.vrm.lookAt.target = null;
    }

    this.vrm.scene.traverse((obj) => {
      if (obj instanceof Mesh) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) {
          for (const mat of obj.material) {
            disposeMaterialAndTextures(mat);
          }
        } else if (obj.material) {
          disposeMaterialAndTextures(obj.material);
        }
      }
    });

    try {
      VRMUtils.deepDispose(this.vrm.scene);
    } catch {
      // Ignore if already disposed
    }

    this.scene.clear();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    try {
      this.renderer.forceContextLoss();
    } catch {
      // Ignore context loss errors on teardown
    }

    if (this.canvas.parentElement === this.container) {
      this.container.removeChild(this.canvas);
    }
  }
}
