import type { Live2dMoodBinding, Live2dPackMetadata } from '../types/companion.ts';
import type { AvatarTouchZone, TouchReactionMood } from './avatarAdapter.ts';

interface CubismCoreParameters {
  count: number;
  ids: string[];
  minimumValues: Float32Array;
  maximumValues: Float32Array;
  defaultValues: Float32Array;
  values: Float32Array;
}

interface CubismCoreDrawables {
  count: number;
  ids: string[];
  constantFlags: Uint8Array;
  dynamicFlags: Uint8Array;
  textureIndices: Int32Array;
  drawOrders: Int32Array;
  renderOrders: Int32Array;
  opacities: Float32Array;
  maskCounts: Int32Array;
  masks: Int32Array[];
  vertexCounts: Int32Array;
  vertexPositions: Float32Array[];
  vertexUvs: Float32Array[];
  indexCounts: Int32Array;
  indices: Uint16Array[];
  multiplyColors?: Float32Array;
  screenColors?: Float32Array;
}

interface CubismCoreCanvasInfo {
  CanvasWidth: number;
  CanvasHeight: number;
  CanvasOriginX: number;
  CanvasOriginY: number;
  PixelsPerUnit: number;
}

interface CubismCoreMoc {
  release?: () => void;
}

interface CubismCoreModel {
  parameters: CubismCoreParameters;
  drawables: CubismCoreDrawables;
  canvasinfo: CubismCoreCanvasInfo;
  update: () => void;
  release?: () => void;
}

interface CubismCoreGlobal {
  Moc: {
    fromArrayBuffer: (buffer: ArrayBuffer) => CubismCoreMoc | null;
  };
  Model: {
    fromMoc: (moc: CubismCoreMoc) => CubismCoreModel | null;
  };
}

declare global {
  interface Window {
    Live2DCubismCore?: CubismCoreGlobal;
  }
}

interface ExpressionParamTarget {
  id: string;
  value: number;
  blend: 'Add' | 'Multiply' | 'Overwrite';
}

interface MotionCurve {
  id: string;
  segments: number[];
}

interface ParsedMotion {
  duration: number;
  curves: MotionCurve[];
}

let cubismLoadPromise: Promise<CubismCoreGlobal> | null = null;

export async function ensureCubismCoreLoaded(
  readCoreBytes: () => Promise<Uint8Array | null>
): Promise<CubismCoreGlobal | null> {
  if (typeof window === 'undefined') return null;
  if (window.Live2DCubismCore) return window.Live2DCubismCore;

  const bytes = await readCoreBytes();
  if (!bytes || bytes.byteLength === 0) {
    return null;
  }

  if (!cubismLoadPromise) {
    cubismLoadPromise = new Promise<CubismCoreGlobal>((resolve, reject) => {
      const blob = new Blob([bytes.slice()], { type: 'text/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      const script = document.createElement('script');
      script.src = blobUrl;
      script.async = true;
      script.onload = () => {
        URL.revokeObjectURL(blobUrl);
        if (window.Live2DCubismCore) {
          resolve(window.Live2DCubismCore);
        } else {
          cubismLoadPromise = null;
          reject(new Error('등록된 파일에서 Live2DCubismCore 런타임을 찾을 수 없습니다.'));
        }
      };
      script.onerror = () => {
        URL.revokeObjectURL(blobUrl);
        cubismLoadPromise = null;
        reject(new Error('Live2D 코어 스크립트를 실행하지 못했습니다.'));
      };
      document.head.appendChild(script);
    });
  }

  return cubismLoadPromise;
}

const VERTEX_SHADER_SRC = `
  attribute vec2 aPosition;
  attribute vec2 aUv;
  uniform vec2 uScale;
  uniform vec2 uOffset;
  varying vec2 vUv;
  void main() {
    vec2 pos = aPosition * uScale + uOffset;
    gl_Position = vec4(pos, 0.0, 1.0);
    vUv = vec2(aUv.x, 1.0 - aUv.y);
  }
`;

const FRAGMENT_SHADER_SRC = `
  precision mediump float;
  uniform sampler2D uTexture;
  uniform float uOpacity;
  uniform float uMaskMode;
  varying vec2 vUv;
  void main() {
    vec4 tex = texture2D(uTexture, vUv);
    if (uMaskMode > 0.5) {
      if (tex.a < 0.05) discard;
      gl_FragColor = vec4(1.0);
      return;
    }
    gl_FragColor = tex * uOpacity;
  }
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL 셰이더 생성에 실패했습니다.');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'Shader compile error';
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function createProgram(gl: WebGLRenderingContext): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
  const program = gl.createProgram();
  if (!program) throw new Error('WebGL 프로그램 생성에 실패했습니다.');
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || 'Program link error';
    gl.deleteProgram(program);
    throw new Error(log);
  }
  return program;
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
      reject(new Error('Live2D 텍스처 디코딩에 실패했습니다.'));
    };
    img.src = url;
  });
}

function evaluateMotionCurve(segments: number[], time: number): number | null {
  if (!Array.isArray(segments) || segments.length < 2) return null;
  let i = 0;
  let prevTime = segments[0];
  let prevValue = segments[1];
  if (time <= prevTime) return prevValue;
  i = 2;

  while (i < segments.length) {
    const segType = segments[i++];
    if (segType === 0) {
      // Linear: t1, v1
      const t1 = segments[i++];
      const v1 = segments[i++];
      if (time <= t1) {
        const span = Math.max(0.0001, t1 - prevTime);
        const u = Math.max(0, Math.min(1, (time - prevTime) / span));
        return prevValue + (v1 - prevValue) * u;
      }
      prevTime = t1;
      prevValue = v1;
    } else if (segType === 1) {
      // Cubic Bezier: c1t, c1v, c2t, c2v, t1, v1
      const c1v = segments[i + 1];
      const c2v = segments[i + 3];
      const t1 = segments[i + 4];
      const v1 = segments[i + 5];
      i += 6;
      if (time <= t1) {
        const span = Math.max(0.0001, t1 - prevTime);
        const u = Math.max(0, Math.min(1, (time - prevTime) / span));
        const inv = 1 - u;
        return (
          inv * inv * inv * prevValue +
          3 * inv * inv * u * c1v +
          3 * inv * u * u * c2v +
          u * u * u * v1
        );
      }
      prevTime = t1;
      prevValue = v1;
    } else if (segType === 2) {
      // Stepped: t1, v1
      const t1 = segments[i++];
      const v1 = segments[i++];
      if (time < t1) return prevValue;
      prevTime = t1;
      prevValue = v1;
    } else if (segType === 3) {
      // InverseStepped: t1, v1
      const t1 = segments[i++];
      const v1 = segments[i++];
      if (time <= t1) return v1;
      prevTime = t1;
      prevValue = v1;
    } else {
      break;
    }
  }
  return prevValue;
}

export class Live2dWebglRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext;
  private program: WebGLProgram;
  private moc: CubismCoreMoc;
  private model: CubismCoreModel;
  private textures: WebGLTexture[] = [];
  private posBuffer: WebGLBuffer;
  private uvBuffer: WebGLBuffer;
  private indexBuffer: WebGLBuffer;
  private paramIndexMap = new Map<string, number>();

  private aPosition: number;
  private aUv: number;
  private uScale: WebGLUniformLocation | null;
  private uOffset: WebGLUniformLocation | null;
  private uTexture: WebGLUniformLocation | null;
  private uOpacity: WebGLUniformLocation | null;
  private uMaskMode: WebGLUniformLocation | null;

  private expressionsByName = new Map<string, ExpressionParamTarget[]>();
  private motionsByPath = new Map<string, ParsedMotion>();
  private moodBindings: Record<string, Live2dMoodBinding>;

  private activeExpressionName: string | null = null;
  private activeMotion: { motion: ParsedMotion; startedAt: number } | null = null;

  private autoBlink = true;
  private idleEyeMovement = true;
  private speaking = false;
  private lipSyncLevel = 0;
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
  private resizeObserver: ResizeObserver | null = null;

  private constructor(
    canvas: HTMLCanvasElement,
    gl: WebGLRenderingContext,
    program: WebGLProgram,
    moc: CubismCoreMoc,
    model: CubismCoreModel,
    textures: WebGLTexture[],
    moodBindings: Record<string, Live2dMoodBinding>
  ) {
    this.canvas = canvas;
    this.gl = gl;
    this.program = program;
    this.moc = moc;
    this.model = model;
    this.textures = textures;
    this.moodBindings = moodBindings;

    const posBuf = gl.createBuffer();
    const uvBuf = gl.createBuffer();
    const idxBuf = gl.createBuffer();
    if (!posBuf || !uvBuf || !idxBuf) {
      throw new Error('WebGL 버퍼 생성에 실패했습니다.');
    }
    this.posBuffer = posBuf;
    this.uvBuffer = uvBuf;
    this.indexBuffer = idxBuf;

    this.aPosition = gl.getAttribLocation(program, 'aPosition');
    this.aUv = gl.getAttribLocation(program, 'aUv');
    this.uScale = gl.getUniformLocation(program, 'uScale');
    this.uOffset = gl.getUniformLocation(program, 'uOffset');
    this.uTexture = gl.getUniformLocation(program, 'uTexture');
    this.uOpacity = gl.getUniformLocation(program, 'uOpacity');
    this.uMaskMode = gl.getUniformLocation(program, 'uMaskMode');

    for (let i = 0; i < model.parameters.count; i++) {
      this.paramIndexMap.set(model.parameters.ids[i], i);
    }

    const now = performance.now();
    this.nextBlinkAt = now + 2200 + Math.random() * 2400;
    this.nextIdleEyeAt = now + 1800 + Math.random() * 2200;
  }

  static async create(params: {
    container: HTMLElement;
    core: CubismCoreGlobal;
    files: Map<string, Uint8Array>;
    metadata: Live2dPackMetadata;
    moodBindings: Record<string, Live2dMoodBinding>;
    powerSave30Fps: boolean;
    maxDpr: number;
    autoBlink: boolean;
    idleEyeMovement: boolean;
  }): Promise<Live2dWebglRenderer> {
    const mocBytes = params.files.get(params.metadata.moc3Path);
    if (!mocBytes) {
      throw new Error('Live2D 모델 바이너리(.moc3)를 읽지 못했습니다.');
    }
    const mocBuffer = mocBytes.slice().buffer;
    const moc = params.core.Moc.fromArrayBuffer(mocBuffer);
    if (!moc) {
      throw new Error('Live2D .moc3 버전을 해석하지 못했습니다. 최신 Cubism 코어 파일을 확인해 주세요.');
    }
    const model = params.core.Model.fromMoc(moc);
    if (!model) {
      moc.release?.();
      throw new Error('Live2D 모델 인스턴스 생성에 실패했습니다.');
    }

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.pointerEvents = 'none';
    params.container.innerHTML = '';
    params.container.appendChild(canvas);

    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      stencil: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      model.release?.();
      moc.release?.();
      throw new Error('WebGL 렌더링 컨텍스트를 열 수 없습니다.');
    }

    const program = createProgram(gl);
    const textures: WebGLTexture[] = [];

    for (const texPath of params.metadata.texturePaths) {
      const texBytes = params.files.get(texPath);
      if (!texBytes) continue;
      const mime = texPath.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/png';
      const img = await loadBitmapFromBytes(texBytes, mime);
      const tex = gl.createTexture();
      if (!tex) continue;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      textures.push(tex);
    }

    const renderer = new Live2dWebglRenderer(
      canvas,
      gl,
      program,
      moc,
      model,
      textures,
      params.moodBindings
    );
    renderer.powerSave30Fps = params.powerSave30Fps;
    renderer.maxDpr = Math.max(1.5, Math.min(2.0, params.maxDpr));
    renderer.autoBlink = params.autoBlink;
    renderer.idleEyeMovement = params.idleEyeMovement;

    // Parse expressions (.exp3.json)
    const decoder = new TextDecoder('utf-8');
    for (const expr of params.metadata.expressions) {
      const raw = params.files.get(expr.file);
      if (!raw) continue;
      try {
        const json = JSON.parse(decoder.decode(raw)) as {
          Parameters?: Array<{ Id?: string; Value?: number; Blend?: string }>;
        };
        const targets: ExpressionParamTarget[] = [];
        for (const p of json.Parameters ?? []) {
          if (typeof p.Id === 'string' && typeof p.Value === 'number') {
            const blend =
              p.Blend === 'Multiply' || p.Blend === 'Overwrite' ? p.Blend : 'Add';
            targets.push({ id: p.Id, value: p.Value, blend });
          }
        }
        renderer.expressionsByName.set(expr.name, targets);
      } catch {
        // Ignore malformed optional expression file
      }
    }

    // Parse motions (.motion3.json)
    for (const paths of Object.values(params.metadata.motionGroups)) {
      for (const motionPath of paths) {
        if (renderer.motionsByPath.has(motionPath)) continue;
        const raw = params.files.get(motionPath);
        if (!raw) continue;
        try {
          const json = JSON.parse(decoder.decode(raw)) as {
            Meta?: { Duration?: number };
            Curves?: Array<{ Target?: string; Id?: string; Segments?: number[] }>;
          };
          const curves: MotionCurve[] = [];
          for (const c of json.Curves ?? []) {
            if (c.Target === 'Parameter' && typeof c.Id === 'string' && Array.isArray(c.Segments)) {
              curves.push({ id: c.Id, segments: c.Segments });
            }
          }
          renderer.motionsByPath.set(motionPath, {
            duration: typeof json.Meta?.Duration === 'number' && json.Meta.Duration > 0 ? json.Meta.Duration : 2.5,
            curves,
          });
        } catch {
          // Ignore malformed optional motion file
        }
      }
    }

    renderer.syncCanvasSize();
    if (typeof ResizeObserver !== 'undefined') {
      renderer.resizeObserver = new ResizeObserver(() => renderer.syncCanvasSize());
      renderer.resizeObserver.observe(params.container);
    }

    renderer.startLoop();
    return renderer;
  }

  private syncCanvasSize(): void {
    if (this.disposed) return;
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width));
    const cssH = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, Math.max(1.5, Math.min(2.0, this.maxDpr)));
    const nextW = Math.max(1, Math.round(cssW * dpr));
    const nextH = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== nextW || this.canvas.height !== nextH) {
      this.canvas.width = nextW;
      this.canvas.height = nextH;
      this.gl.viewport(0, 0, nextW, nextH);
    }
  }

  private setParamSafe(id: string, value: number, mode: 'set' | 'add' | 'mul' = 'set'): void {
    const idx = this.paramIndexMap.get(id);
    if (idx === undefined) return;
    const params = this.model.parameters;
    let next = value;
    if (mode === 'add') next = params.values[idx] + value;
    else if (mode === 'mul') next = params.values[idx] * value;
    const min = params.minimumValues[idx];
    const max = params.maximumValues[idx];
    params.values[idx] = Math.max(min, Math.min(max, next));
  }

  private startLoop(): void {
    if (this.disposed || this.paused || this.rafId !== null) return;
    this.lastRenderAt = 0;
    this.rafId = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number) => {
    if (this.disposed || this.paused) {
      this.rafId = null;
      return;
    }
    const minIntervalMs = this.powerSave30Fps ? 33.3 : 16.0;
    if (this.lastRenderAt === 0 || now - this.lastRenderAt >= minIntervalMs) {
      this.lastRenderAt = now;
      this.updateParameters(now);
      this.render();
    }
    this.rafId = requestAnimationFrame(this.frame);
  };

  private updateParameters(now: number): void {
    const params = this.model.parameters;
    for (let i = 0; i < params.count; i++) {
      params.values[i] = params.defaultValues[i];
    }

    const t = now * 0.001;

    // Breathing
    this.setParamSafe('ParamBreath', (Math.sin(t * 1.65) + 1) * 0.5, 'set');

    // Active motion curve evaluation
    if (this.activeMotion) {
      const elapsed = (now - this.activeMotion.startedAt) * 0.001;
      if (elapsed > this.activeMotion.motion.duration) {
        this.activeMotion = null;
      } else {
        for (const curve of this.activeMotion.motion.curves) {
          const val = evaluateMotionCurve(curve.segments, elapsed);
          if (val !== null) {
            this.setParamSafe(curve.id, val, 'set');
          }
        }
      }
    }

    // Active expression targets
    if (this.activeExpressionName) {
      const exprTargets = this.expressionsByName.get(this.activeExpressionName);
      if (exprTargets) {
        for (const target of exprTargets) {
          if (target.blend === 'Add') {
            this.setParamSafe(target.id, target.value, 'add');
          } else if (target.blend === 'Multiply') {
            this.setParamSafe(target.id, target.value, 'mul');
          } else {
            this.setParamSafe(target.id, target.value, 'set');
          }
        }
      }
    }

    // Idle eye saccades + pointer look-at
    if (this.idleEyeMovement && now >= this.nextIdleEyeAt) {
      this.nextIdleEyeAt = now + 2200 + Math.random() * 2800;
      this.idleTargetX = (Math.random() - 0.5) * 0.45;
      this.idleTargetY = (Math.random() - 0.5) * 0.25;
    }
    const desiredX = Math.max(-1, Math.min(1, this.lookX + (this.idleEyeMovement ? this.idleTargetX : 0)));
    const desiredY = Math.max(-1, Math.min(1, this.lookY + (this.idleEyeMovement ? this.idleTargetY : 0)));
    this.smoothLookX += (desiredX - this.smoothLookX) * 0.12;
    this.smoothLookY += (desiredY - this.smoothLookY) * 0.12;

    this.setParamSafe('ParamAngleX', this.smoothLookX * 26, 'add');
    this.setParamSafe('ParamAngleY', -this.smoothLookY * 22, 'add');
    this.setParamSafe('ParamAngleZ', this.smoothLookX * -8, 'add');
    this.setParamSafe('ParamBodyAngleX', this.smoothLookX * 8, 'add');
    this.setParamSafe('ParamEyeBallX', this.smoothLookX * 0.85, 'add');
    this.setParamSafe('ParamEyeBallY', -this.smoothLookY * 0.75, 'add');

    // Auto blink
    if (this.autoBlink) {
      let blinkOpen = 1;
      if (this.blinkPhaseStart === 0 && now >= this.nextBlinkAt) {
        this.blinkPhaseStart = now;
      }
      if (this.blinkPhaseStart > 0) {
        const dt = now - this.blinkPhaseStart;
        const duration = 180;
        if (dt >= duration) {
          this.blinkPhaseStart = 0;
          this.nextBlinkAt = now + 2600 + Math.random() * 3200;
        } else {
          const half = duration * 0.5;
          blinkOpen = dt < half ? 1 - dt / half : (dt - half) / half;
        }
      }
      this.setParamSafe('ParamEyeLOpen', blinkOpen, 'mul');
      this.setParamSafe('ParamEyeROpen', blinkOpen, 'mul');
    }

    // Speaking lip-sync oscillation + audio level
    if (this.speaking || this.lipSyncLevel > 0.01) {
      const osc = this.speaking
        ? 0.25 + 0.55 * Math.abs(Math.sin(t * 14.5)) * (0.65 + 0.35 * Math.sin(t * 5.2))
        : 0;
      const mouthOpen = Math.max(osc, this.lipSyncLevel);
      this.setParamSafe('ParamMouthOpenY', mouthOpen, 'set');
    }

    // Touch interaction procedural micro-motion pulse
    if (this.interactionPulse) {
      const elapsed = now - this.interactionPulse.startedAt;
      if (elapsed >= this.interactionPulse.durationMs) {
        this.interactionPulse = null;
      } else {
        const progress = Math.max(0, Math.min(1, elapsed / this.interactionPulse.durationMs));
        const env = Math.sin(progress * Math.PI);
        if (this.interactionPulse.zone === 'head') {
          this.setParamSafe('ParamAngleY', -8 * env, 'add');
          this.setParamSafe('ParamAngleZ', Math.sin(progress * Math.PI * 2) * 7, 'add');
          this.setParamSafe('ParamEyeLSmile', 0.65 * env, 'add');
          this.setParamSafe('ParamEyeRSmile', 0.65 * env, 'add');
          this.setParamSafe('ParamCheek', 0.4 * env, 'add');
        } else if (this.interactionPulse.zone === 'center') {
          this.setParamSafe('ParamAngleZ', 9 * env, 'add');
          this.setParamSafe('ParamAngleX', -6 * env, 'add');
          this.setParamSafe('ParamBodyAngleX', -4 * env, 'add');
          this.setParamSafe('ParamCheek', 0.85 * env, 'add');
        } else {
          this.setParamSafe('ParamAngleY', 11 * env, 'add');
          this.setParamSafe('ParamBodyAngleY', 5 * env, 'add');
          this.setParamSafe('ParamMouthOpenY', Math.max(this.lipSyncLevel, 0.35 * env), 'set');
        }
      }
    }

    this.model.update();
  }

  private drawMesh(drawableIndex: number, maskMode: boolean): void {
    const gl = this.gl;
    const drawables = this.model.drawables;
    const positions = drawables.vertexPositions[drawableIndex];
    const uvs = drawables.vertexUvs[drawableIndex];
    const indices = drawables.indices[drawableIndex];
    const texIndex = drawables.textureIndices[drawableIndex];
    const texture = this.textures[texIndex];
    if (!positions || !uvs || !indices || !texture || indices.length === 0) return;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.uTexture, 0);
    gl.uniform1f(this.uOpacity, drawables.opacities[drawableIndex]);
    gl.uniform1f(this.uMaskMode, maskMode ? 1.0 : 0.0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.aPosition);
    gl.vertexAttribPointer(this.aPosition, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.aUv);
    gl.vertexAttribPointer(this.aUv, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.DYNAMIC_DRAW);
    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
  }

  private render(): void {
    const gl = this.gl;
    const drawables = this.model.drawables;
    const info = this.model.canvasinfo;

    gl.clearColor(0, 0, 0, 0);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.useProgram(this.program);

    const ppu = info?.PixelsPerUnit || 1;
    const modelW = (info?.CanvasWidth || 2) / ppu;
    const modelH = (info?.CanvasHeight || 2) / ppu;
    const aspect = this.canvas.width / Math.max(1, this.canvas.height);

    // Fit portrait neatly with slight head-room bias
    const scaleY = (2 / Math.max(0.01, modelH)) * 0.94;
    const scaleX = Math.min(scaleY / aspect, (2 / Math.max(0.01, modelW)) * 0.94);
    const finalScaleY = scaleX * aspect;
    gl.uniform2f(this.uScale, scaleX, finalScaleY);
    gl.uniform2f(this.uOffset, 0, -0.04);

    // Sort drawables by renderOrder ascending
    const sorted = Array.from({ length: drawables.count }, (_, idx) => idx);
    sorted.sort((a, b) => drawables.renderOrders[a] - drawables.renderOrders[b]);

    gl.enable(gl.BLEND);

    for (const idx of sorted) {
      const visible = (drawables.dynamicFlags[idx] & 0x01) !== 0;
      if (!visible || drawables.opacities[idx] <= 0.001) continue;

      const constantFlags = drawables.constantFlags[idx];
      const isDoubleSided = (constantFlags & 0x04) !== 0;
      const isAdditive = (constantFlags & 0x01) !== 0;
      const isMultiplicative = (constantFlags & 0x02) !== 0;
      const isInvertedMask = (constantFlags & 0x08) !== 0;

      if (isDoubleSided) {
        gl.disable(gl.CULL_FACE);
      } else {
        gl.enable(gl.CULL_FACE);
        gl.frontFace(gl.CCW);
        gl.cullFace(gl.BACK);
      }

      const maskCount = drawables.maskCounts[idx];
      if (maskCount > 0 && drawables.masks[idx]) {
        gl.enable(gl.STENCIL_TEST);
        gl.clearStencil(0);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);

        const maskList = drawables.masks[idx];
        for (let m = 0; m < maskCount; m++) {
          this.drawMesh(maskList[m], true);
        }

        gl.colorMask(true, true, true, true);
        gl.stencilFunc(isInvertedMask ? gl.EQUAL : gl.NOTEQUAL, 0, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      } else {
        gl.disable(gl.STENCIL_TEST);
      }

      if (isAdditive) {
        gl.blendFunc(gl.ONE, gl.ONE);
      } else if (isMultiplicative) {
        gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
      } else {
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }

      this.drawMesh(idx, false);
    }

    gl.disable(gl.STENCIL_TEST);
  }

  setMood(moodKey: string, motionGroups: Record<string, string[]>): void {
    const normalized = moodKey.trim().toLowerCase();
    const binding = this.moodBindings[normalized] ?? this.moodBindings.neutral;
    this.activeExpressionName = binding?.expressionName ?? null;
    if (binding?.motionGroup) {
      const paths = motionGroups[binding.motionGroup];
      const idx = binding.motionIndex ?? 0;
      const targetPath = paths?.[idx] ?? paths?.[0];
      const parsed = targetPath ? this.motionsByPath.get(targetPath) : undefined;
      if (parsed) {
        this.activeMotion = { motion: parsed, startedAt: performance.now() };
      }
    }
  }

  setSpeaking(active: boolean): void {
    this.speaking = active;
  }

  setAudioLipSyncLevel(level: number): void {
    this.lipSyncLevel = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0));
  }

  setAutoBlink(enabled: boolean): void {
    this.autoBlink = enabled;
    if (!enabled) {
      this.blinkPhaseStart = 0;
    }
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
      durationMs: 720,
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
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    const gl = this.gl;
    for (const tex of this.textures) {
      gl.deleteTexture(tex);
    }
    this.textures = [];
    gl.deleteBuffer(this.posBuffer);
    gl.deleteBuffer(this.uvBuffer);
    gl.deleteBuffer(this.indexBuffer);
    gl.deleteProgram(this.program);

    this.model.release?.();
    this.moc.release?.();
  }
}
