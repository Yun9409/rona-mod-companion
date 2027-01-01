import type {
  AvatarHitRegion,
  AvatarViewerTransform,
  Live2dHitAreaEntry,
  Live2dMoodBinding,
  Live2dPackMetadata,
  MoodKey,
} from '../types/companion.ts';
import {
  clampViewerTransform,
  type AvatarGestureKind,
  type AvatarHitAreaMatch,
  type AvatarTouchZone,
  type TouchReactionMood,
} from './avatarAdapter.ts';

export interface CubismCoreParameters {
  count: number;
  ids: string[];
  minimumValues: Float32Array;
  maximumValues: Float32Array;
  defaultValues: Float32Array;
  values: Float32Array;
}

export interface CubismCoreParts {
  count: number;
  ids: string[];
  opacities: Float32Array;
}

export interface CubismCoreDrawables {
  count: number;
  ids: string[];
  constantFlags: Uint8Array;
  dynamicFlags: Uint8Array;
  textureIndices: Int32Array;
  drawOrders: Int32Array;
  renderOrders?: Int32Array;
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

export interface CubismCoreCanvasInfo {
  CanvasWidth: number;
  CanvasHeight: number;
  CanvasOriginX: number;
  CanvasOriginY: number;
  PixelsPerUnit: number;
}

export interface CubismCoreMoc {
  _release?: () => void;
  release?: () => void;
}

export interface CubismCoreModel {
  parameters: CubismCoreParameters;
  parts?: CubismCoreParts;
  drawables: CubismCoreDrawables;
  canvasinfo: CubismCoreCanvasInfo;
  getRenderOrders?: () => Int32Array | number[];
  update: () => void;
  _release?: () => void;
  release?: () => void;
}

export interface CubismCoreGlobal {
  Moc: {
    fromArrayBuffer: (buffer: ArrayBuffer) => CubismCoreMoc | null;
    hasMocConsistency?: (buffer: ArrayBuffer) => boolean;
    prototype?: {
      hasMocConsistency?: (buffer: ArrayBuffer) => boolean;
    };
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
  target: 'Parameter' | 'PartOpacity';
  id: string;
  segments: number[];
}

interface ParsedMotion {
  path: string;
  duration: number;
  fadeInTime: number;
  fadeOutTime: number;
  curves: MotionCurve[];
}

interface QueuedMotionEntry {
  motion: ParsedMotion;
  channel: 'idle' | 'speak' | 'touch' | 'transition';
  priority: number;
  loop: boolean;
  startedAt: number;
}

interface PhysicsParticle {
  initialX: number;
  initialY: number;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  vx: number;
  vy: number;
  mobility: number;
  delay: number;
  acceleration: number;
  radius: number;
}

interface PhysicsInputEntry {
  paramId: string;
  weight: number;
  type: 'X' | 'Y' | 'Angle';
  reflect: boolean;
}

interface PhysicsOutputEntry {
  paramId: string;
  vertexIndex: number;
  scale: number;
  weight: number;
  type: 'X' | 'Y' | 'Angle';
  reflect: boolean;
}

interface PhysicsRigSetting {
  inputs: PhysicsInputEntry[];
  outputs: PhysicsOutputEntry[];
  particles: PhysicsParticle[];
  posMin: number;
  posMax: number;
  posDefault: number;
  angleMin: number;
  angleMax: number;
  angleDefault: number;
}

interface ParsedPhysicsRig {
  gravityX: number;
  gravityY: number;
  windX: number;
  windY: number;
  settings: PhysicsRigSetting[];
}

interface PosePartEntry {
  id: string;
  links: string[];
}

interface ParsedPoseConfig {
  fadeInTime: number;
  groups: PosePartEntry[][];
}

export interface Live2dProjectionParams {
  scaleX: number;
  scaleY: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Cubism 5 SDK for Web R5 (Core 6.x) compatibility helper:
 * Falls back to model.getRenderOrders?.() when drawables.renderOrders is undefined.
 */
export function resolveCubismRenderOrders(
  model: Pick<CubismCoreModel, 'drawables' | 'getRenderOrders'>
): ArrayLike<number> {
  const drawables = model.drawables;
  const orders = drawables.renderOrders ?? model.getRenderOrders?.() ?? drawables.drawOrders;
  if (orders && orders.length >= drawables.count) {
    return orders;
  }
  return Array.from({ length: drawables.count }, (_, idx) => idx);
}

/**
 * Releases Cubism Core native resources using actual `_release` method on Moc/Model
 * to prevent WASM heap leaks when switching or unmounting Live2D models.
 */
export function releaseCubismResources(
  model?: Pick<CubismCoreModel, '_release' | 'release'> | null,
  moc?: Pick<CubismCoreMoc, '_release' | 'release'> | null
): void {
  if (model) {
    if (typeof model._release === 'function') {
      model._release();
    } else if (typeof model.release === 'function') {
      model.release();
    }
  }
  if (moc) {
    if (typeof moc._release === 'function') {
      moc._release();
    } else if (typeof moc.release === 'function') {
      moc.release();
    }
  }
}

/**
 * Verifies `.moc3` binary consistency before invoking Moc.fromArrayBuffer.
 */
export function verifyMocConsistency(core: CubismCoreGlobal, mocBuffer: ArrayBuffer): boolean {
  const protoFn = core.Moc?.prototype?.hasMocConsistency;
  if (typeof protoFn === 'function') {
    return Boolean(protoFn.call(core.Moc.prototype, mocBuffer));
  }
  const staticFn = core.Moc?.hasMocConsistency;
  if (typeof staticFn === 'function') {
    return Boolean(staticFn.call(core.Moc, mocBuffer));
  }
  return true;
}

/**
 * Computes NDC scale/offset from Cubism CanvasInfo (including CanvasOriginX/Y)
 * combined with per-pack viewer zoom & pan transform.
 */
export function computeLive2dProjection(params: {
  canvasInfo?: Partial<CubismCoreCanvasInfo> | null;
  viewportWidth: number;
  viewportHeight: number;
  viewerTransform?: AvatarViewerTransform | null;
}): Live2dProjectionParams {
  const info = params.canvasInfo;
  const ppu = info?.PixelsPerUnit && info.PixelsPerUnit > 0 ? info.PixelsPerUnit : 1;
  const rawW = info?.CanvasWidth && info.CanvasWidth > 0 ? info.CanvasWidth : 2 * ppu;
  const rawH = info?.CanvasHeight && info.CanvasHeight > 0 ? info.CanvasHeight : 2 * ppu;
  const modelW = rawW / ppu;
  const modelH = rawH / ppu;

  const originX =
    typeof info?.CanvasOriginX === 'number' && Number.isFinite(info.CanvasOriginX)
      ? info.CanvasOriginX / ppu
      : modelW * 0.5;
  const originY =
    typeof info?.CanvasOriginY === 'number' && Number.isFinite(info.CanvasOriginY)
      ? info.CanvasOriginY / ppu
      : modelH * 0.5;

  const aspect = Math.max(1, params.viewportWidth) / Math.max(1, params.viewportHeight);
  const fitScaleY = (2 / Math.max(0.01, modelH)) * 0.94;
  const baseScaleX = Math.min(fitScaleY / aspect, (2 / Math.max(0.01, modelW)) * 0.94);
  const baseScaleY = baseScaleX * aspect;

  const vt = clampViewerTransform(params.viewerTransform);
  const scaleX = baseScaleX * vt.scale;
  const scaleY = baseScaleY * vt.scale;

  // Shift model coordinates so the canvas center (derived from CanvasOriginX/Y) aligns with NDC center
  const originShiftModelX = originX - modelW * 0.5;
  const originShiftModelY = modelH * 0.5 - originY;

  const offsetX = originShiftModelX * scaleX + vt.offsetX * 2;
  const offsetY = originShiftModelY * scaleY - 0.04 - vt.offsetY * 2;

  return { scaleX, scaleY, offsetX, offsetY };
}

/**
 * Computes auxiliary facial/head parameter deltas scaled by AI emotion intensity (0.0..1.0).
 * Missing parameters on a given Live2D model are safely ignored when applied via setParamSafe.
 */
export function computeEmotionIntensityParams(
  moodKey: string,
  rawIntensity: number
): Record<string, number> {
  const mood = moodKey.trim().toLowerCase();
  const intensity = Number.isFinite(rawIntensity) ? Math.max(0, Math.min(1, rawIntensity)) : 0.7;
  if (intensity <= 0.001 || mood === 'neutral') {
    return {};
  }

  switch (mood) {
    case 'happy':
      return {
        ParamEyeLSmile: 0.75 * intensity,
        ParamEyeRSmile: 0.75 * intensity,
        ParamCheek: 0.35 * intensity,
        ParamBlush: 0.35 * intensity,
        ParamBrowLY: 0.25 * intensity,
        ParamBrowRY: 0.25 * intensity,
        ParamMouthForm: 0.65 * intensity,
        ParamAngleZ: 4.5 * intensity,
      };
    case 'shy':
      return {
        ParamCheek: 0.92 * intensity,
        ParamBlush: 0.92 * intensity,
        ParamEyeLSmile: 0.35 * intensity,
        ParamEyeRSmile: 0.35 * intensity,
        ParamBrowLY: -0.18 * intensity,
        ParamBrowRY: -0.18 * intensity,
        ParamMouthForm: 0.2 * intensity,
        ParamAngleZ: 7.5 * intensity,
        ParamAngleY: -5.0 * intensity,
      };
    case 'surprised':
      return {
        ParamBrowLY: 0.75 * intensity,
        ParamBrowRY: 0.75 * intensity,
        ParamEyeBallForm: -0.45 * intensity,
        ParamPupilScale: -0.35 * intensity,
        ParamEyeLForm: 0.55 * intensity,
        ParamEyeRForm: 0.55 * intensity,
        ParamMouthForm: -0.15 * intensity,
        ParamAngleY: 6.5 * intensity,
      };
    case 'sad':
      return {
        ParamBrowLY: -0.58 * intensity,
        ParamBrowRY: -0.58 * intensity,
        ParamBrowLAngle: -0.55 * intensity,
        ParamBrowRAngle: -0.55 * intensity,
        ParamBrowLForm: -0.45 * intensity,
        ParamBrowRForm: -0.45 * intensity,
        ParamMouthForm: -0.62 * intensity,
        ParamAngleY: -8.0 * intensity,
        ParamAngleZ: -5.5 * intensity,
      };
    case 'angry':
      return {
        ParamBrowLY: -0.62 * intensity,
        ParamBrowRY: -0.62 * intensity,
        ParamBrowLAngle: 0.7 * intensity,
        ParamBrowRAngle: 0.7 * intensity,
        ParamBrowLForm: -0.55 * intensity,
        ParamBrowRForm: -0.55 * intensity,
        ParamCheek: 0.28 * intensity,
        ParamMouthForm: -0.7 * intensity,
        ParamAngleZ: -4.0 * intensity,
      };
    default:
      return {
        ParamCheek: 0.2 * intensity,
        ParamAngleZ: 3.0 * intensity,
      };
  }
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
  uniform vec4 uMultiplyColor;
  uniform vec4 uScreenColor;
  varying vec2 vUv;
  void main() {
    vec4 tex = texture2D(uTexture, vUv);
    if (uMaskMode > 0.5) {
      if (tex.a < 0.05) discard;
      gl_FragColor = vec4(1.0);
      return;
    }
    vec4 color = tex;
    color.rgb = color.rgb * uMultiplyColor.rgb;
    color.rgb = (color.rgb + uScreenColor.rgb * color.a) - (color.rgb * uScreenColor.rgb);
    gl_FragColor = color * uOpacity;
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
      const t1 = segments[i++];
      const v1 = segments[i++];
      if (time < t1) return prevValue;
      prevTime = t1;
      prevValue = v1;
    } else if (segType === 3) {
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

function parsePhysics3Json(rawBytes: Uint8Array): ParsedPhysicsRig | null {
  try {
    const json = JSON.parse(new TextDecoder('utf-8').decode(rawBytes)) as {
      Meta?: {
        EffectiveForces?: {
          Gravity?: { X?: number; Y?: number };
          Wind?: { X?: number; Y?: number };
        };
      };
      PhysicsSettings?: Array<{
        Input?: Array<{
          Source?: { Target?: string; Id?: string };
          Weight?: number;
          Type?: string;
          Reflect?: boolean;
        }>;
        Output?: Array<{
          Destination?: { Target?: string; Id?: string };
          VertexIndex?: number;
          Scale?: number;
          Weight?: number;
          Type?: string;
          Reflect?: boolean;
        }>;
        Vertices?: Array<{
          Position?: { X?: number; Y?: number };
          Mobility?: number;
          Delay?: number;
          Acceleration?: number;
          Radius?: number;
        }>;
        Normalization?: {
          Position?: { Minimum?: number; Default?: number; Maximum?: number };
          Angle?: { Minimum?: number; Default?: number; Maximum?: number };
        };
      }>;
    };

    const settings: PhysicsRigSetting[] = [];
    for (const rawSetting of json.PhysicsSettings ?? []) {
      const particles: PhysicsParticle[] = (rawSetting.Vertices ?? []).map((v) => {
        const px = typeof v.Position?.X === 'number' ? v.Position.X : 0;
        const py = typeof v.Position?.Y === 'number' ? v.Position.Y : 0;
        return {
          initialX: px,
          initialY: py,
          x: px,
          y: py,
          lastX: px,
          lastY: py,
          vx: 0,
          vy: 0,
          mobility: typeof v.Mobility === 'number' ? v.Mobility : 1,
          delay: typeof v.Delay === 'number' && v.Delay > 0.01 ? v.Delay : 1,
          acceleration: typeof v.Acceleration === 'number' ? v.Acceleration : 1,
          radius: typeof v.Radius === 'number' ? v.Radius : 0,
        };
      });
      if (particles.length < 2) continue;

      const inputs: PhysicsInputEntry[] = [];
      for (const inp of rawSetting.Input ?? []) {
        if (!inp.Source?.Id) continue;
        const type = inp.Type === 'Y' ? 'Y' : inp.Type === 'Angle' ? 'Angle' : 'X';
        inputs.push({
          paramId: inp.Source.Id,
          weight: typeof inp.Weight === 'number' ? inp.Weight : 100,
          type,
          reflect: Boolean(inp.Reflect),
        });
      }

      const outputs: PhysicsOutputEntry[] = [];
      for (const out of rawSetting.Output ?? []) {
        if (!out.Destination?.Id) continue;
        const type = out.Type === 'Y' ? 'Y' : out.Type === 'Angle' ? 'Angle' : 'X';
        outputs.push({
          paramId: out.Destination.Id,
          vertexIndex: typeof out.VertexIndex === 'number' ? out.VertexIndex : 1,
          scale: typeof out.Scale === 'number' ? out.Scale : 1,
          weight: typeof out.Weight === 'number' ? out.Weight : 100,
          type,
          reflect: Boolean(out.Reflect),
        });
      }

      if (inputs.length === 0 || outputs.length === 0) continue;

      settings.push({
        inputs,
        outputs,
        particles,
        posMin: rawSetting.Normalization?.Position?.Minimum ?? -10,
        posMax: rawSetting.Normalization?.Position?.Maximum ?? 10,
        posDefault: rawSetting.Normalization?.Position?.Default ?? 0,
        angleMin: rawSetting.Normalization?.Angle?.Minimum ?? -10,
        angleMax: rawSetting.Normalization?.Angle?.Maximum ?? 10,
        angleDefault: rawSetting.Normalization?.Angle?.Default ?? 0,
      });
    }

    if (settings.length === 0) return null;
    return {
      gravityX: json.Meta?.EffectiveForces?.Gravity?.X ?? 0,
      gravityY: json.Meta?.EffectiveForces?.Gravity?.Y ?? -1,
      windX: json.Meta?.EffectiveForces?.Wind?.X ?? 0,
      windY: json.Meta?.EffectiveForces?.Wind?.Y ?? 0,
      settings,
    };
  } catch {
    return null;
  }
}

function parsePose3Json(rawBytes: Uint8Array): ParsedPoseConfig | null {
  try {
    const json = JSON.parse(new TextDecoder('utf-8').decode(rawBytes)) as {
      FadeInTime?: number;
      Groups?: Array<Array<{ Id?: string; Link?: string[] }>>;
    };
    if (!Array.isArray(json.Groups) || json.Groups.length === 0) return null;
    const groups: PosePartEntry[][] = [];
    for (const rawGrp of json.Groups) {
      if (!Array.isArray(rawGrp)) continue;
      const entries: PosePartEntry[] = [];
      for (const item of rawGrp) {
        if (typeof item?.Id === 'string' && item.Id.trim()) {
          entries.push({
            id: item.Id.trim(),
            links: Array.isArray(item.Link)
              ? item.Link.filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
              : [],
          });
        }
      }
      if (entries.length > 0) groups.push(entries);
    }
    if (groups.length === 0) return null;
    return {
      fadeInTime:
        typeof json.FadeInTime === 'number' && json.FadeInTime > 0 ? json.FadeInTime : 0.5,
      groups,
    };
  } catch {
    return null;
  }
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
  private partIndexMap = new Map<string, number>();
  private drawableIndexMap = new Map<string, number>();

  private aPosition: number;
  private aUv: number;
  private uScale: WebGLUniformLocation | null;
  private uOffset: WebGLUniformLocation | null;
  private uTexture: WebGLUniformLocation | null;
  private uOpacity: WebGLUniformLocation | null;
  private uMaskMode: WebGLUniformLocation | null;
  private uMultiplyColor: WebGLUniformLocation | null;
  private uScreenColor: WebGLUniformLocation | null;

  private metadata: Live2dPackMetadata;
  private expressionsByName = new Map<string, ExpressionParamTarget[]>();
  private motionsByPath = new Map<string, ParsedMotion>();
  private moodBindings: Record<string, Live2dMoodBinding>;
  private physicsRig: ParsedPhysicsRig | null = null;
  private poseConfig: ParsedPoseConfig | null = null;
  private eyeBlinkParamIds: string[] = ['ParamEyeLOpen', 'ParamEyeROpen'];
  private lipSyncParamIds: string[] = ['ParamMouthOpenY'];
  private hitAreas: Live2dHitAreaEntry[] = [];

  private currentMood: MoodKey = 'neutral';
  private moodIntensity = 0.7;
  private activeExpressionName: string | null = null;
  private activeQuickExpressions = new Set<string>();
  private quickParameterOverrides = new Map<string, number>();
  private activeMotion: QueuedMotionEntry | null = null;
  private pendingMotionQueue: QueuedMotionEntry[] = [];
  private idleMotionPaths: string[] = [];
  private speakMotionPaths: string[] = [];
  private idleMotionCursor = 0;

  private viewerTransform: AvatarViewerTransform = { scale: 1, offsetX: 0, offsetY: 0 };
  private lastProjection: Live2dProjectionParams = { scaleX: 1, scaleY: 1, offsetX: 0, offsetY: -0.04 };

  private autoBlink = true;
  private idleEyeMovement = true;
  private speaking = false;
  private wasSpeaking = false;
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
  private pettingActive = false;
  private pettingBlend = 0;
  private pettingX = 0;
  private pettingY = 0;
  private interactionPulse: {
    zone: AvatarTouchZone;
    region: AvatarHitRegion;
    gesture: AvatarGestureKind;
    mood: MoodKey;
    startedAt: number;
    durationMs: number;
  } | null = null;

  private powerSave30Fps = true;
  private maxDpr = 1.5;
  private paused = false;
  private disposed = false;
  private rafId: number | null = null;
  private lastRenderAt = 0;
  private lastPhysicsAt = 0;
  private resizeObserver: ResizeObserver | null = null;

  private constructor(
    canvas: HTMLCanvasElement,
    gl: WebGLRenderingContext,
    program: WebGLProgram,
    moc: CubismCoreMoc,
    model: CubismCoreModel,
    textures: WebGLTexture[],
    metadata: Live2dPackMetadata,
    moodBindings: Record<string, Live2dMoodBinding>
  ) {
    this.canvas = canvas;
    this.gl = gl;
    this.program = program;
    this.moc = moc;
    this.model = model;
    this.textures = textures;
    this.metadata = metadata;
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
    this.uMultiplyColor = gl.getUniformLocation(program, 'uMultiplyColor');
    this.uScreenColor = gl.getUniformLocation(program, 'uScreenColor');

    for (let i = 0; i < model.parameters.count; i++) {
      this.paramIndexMap.set(model.parameters.ids[i], i);
    }
    if (model.parts) {
      for (let i = 0; i < model.parts.count; i++) {
        this.partIndexMap.set(model.parts.ids[i], i);
      }
    }
    for (let i = 0; i < model.drawables.count; i++) {
      const id = model.drawables.ids[i];
      if (id) {
        this.drawableIndexMap.set(id, i);
        this.drawableIndexMap.set(id.toLowerCase(), i);
      }
    }

    if (metadata.eyeBlinkParameterIds && metadata.eyeBlinkParameterIds.length > 0) {
      this.eyeBlinkParamIds = metadata.eyeBlinkParameterIds;
    }
    if (metadata.lipSyncParameterIds && metadata.lipSyncParameterIds.length > 0) {
      this.lipSyncParamIds = metadata.lipSyncParameterIds;
    }
    if (metadata.hitAreas && metadata.hitAreas.length > 0) {
      this.hitAreas = metadata.hitAreas;
    }

    const now = performance.now();
    this.nextBlinkAt = now + 2200 + Math.random() * 2400;
    this.nextIdleEyeAt = now + 1800 + Math.random() * 2200;
    this.lastPhysicsAt = now;
  }

  static async create(params: {
    container: HTMLElement;
    core: CubismCoreGlobal;
    files: Map<string, Uint8Array>;
    metadata: Live2dPackMetadata;
    moodBindings: Record<string, Live2dMoodBinding>;
    viewerTransform?: AvatarViewerTransform;
    powerSave30Fps: boolean;
    maxDpr: number;
    autoBlink: boolean;
    idleEyeMovement: boolean;
  }): Promise<Live2dWebglRenderer> {
    const mocBytes = params.files.get(params.metadata.moc3Path);
    if (!mocBytes) {
      throw new Error('Live2D 모델 바이너리를 읽지 못했습니다.');
    }
    const mocBuffer = mocBytes.slice().buffer;

    // Cubism 5 security & integrity guard before Moc.fromArrayBuffer
    if (!verifyMocConsistency(params.core, mocBuffer)) {
      throw new Error('Live2D 모델 무결성 검증에 실패해 썸네일 표시로 전환했습니다.');
    }

    const moc = params.core.Moc.fromArrayBuffer(mocBuffer);
    if (!moc) {
      throw new Error('Live2D 모델 버전을 해석하지 못했습니다. 최신 Cubism 코어 파일을 확인해 주세요.');
    }
    const model = params.core.Model.fromMoc(moc);
    if (!model) {
      releaseCubismResources(null, moc);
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
      releaseCubismResources(model, moc);
      throw new Error('WebGL 렌더링 컨텍스트를 열 수 없습니다.');
    }

    const program = createProgram(gl);
    const textures: WebGLTexture[] = [];

    for (const texPath of params.metadata.texturePaths) {
      const texBytes = params.files.get(texPath);
      if (!texBytes) continue;
      const mime = texPath.toLowerCase().endsWith('.webp')
        ? 'image/webp'
        : texPath.toLowerCase().endsWith('.jpg') || texPath.toLowerCase().endsWith('.jpeg')
          ? 'image/jpeg'
          : 'image/png';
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
      params.metadata,
      params.moodBindings
    );
    renderer.powerSave30Fps = params.powerSave30Fps;
    renderer.maxDpr = Math.max(1.5, Math.min(2.0, params.maxDpr));
    renderer.autoBlink = params.autoBlink;
    renderer.idleEyeMovement = params.idleEyeMovement;
    if (params.viewerTransform) {
      renderer.viewerTransform = clampViewerTransform(params.viewerTransform);
    } else if (params.metadata.vtsMeta?.initialTransform) {
      const init = params.metadata.vtsMeta.initialTransform;
      renderer.viewerTransform = clampViewerTransform({
        scale: init.scale,
        offsetX: init.x,
        offsetY: init.y,
      });
    }

    // Parse physics (.physics3.json)
    if (params.metadata.physicsPath) {
      const physBytes = params.files.get(params.metadata.physicsPath);
      if (physBytes) {
        renderer.physicsRig = parsePhysics3Json(physBytes);
      }
    }

    // Parse pose (.pose3.json)
    if (params.metadata.posePath) {
      const poseBytes = params.files.get(params.metadata.posePath);
      if (poseBytes) {
        renderer.poseConfig = parsePose3Json(poseBytes);
      }
    }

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

    // Parse motions (.motion3.json) across motionGroups and VTS hotkeys
    const allMotionPaths = new Set<string>();
    for (const [groupName, paths] of Object.entries(params.metadata.motionGroups)) {
      for (const motionPath of paths) {
        allMotionPaths.add(motionPath);
        if (/idle|default|normal/i.test(groupName)) {
          renderer.idleMotionPaths.push(motionPath);
        } else if (/talk|speak|voice/i.test(groupName)) {
          renderer.speakMotionPaths.push(motionPath);
        }
      }
    }
    if (params.metadata.vtsMeta?.idleAnimationFile) {
      allMotionPaths.add(params.metadata.vtsMeta.idleAnimationFile);
      if (!renderer.idleMotionPaths.includes(params.metadata.vtsMeta.idleAnimationFile)) {
        renderer.idleMotionPaths.unshift(params.metadata.vtsMeta.idleAnimationFile);
      }
    }
    for (const hk of params.metadata.vtsMeta?.hotkeys ?? []) {
      if (hk.resolvedPath && hk.resolvedPath.toLowerCase().endsWith('.motion3.json')) {
        allMotionPaths.add(hk.resolvedPath);
      }
    }

    for (const motionPath of allMotionPaths) {
      if (renderer.motionsByPath.has(motionPath)) continue;
      const raw = params.files.get(motionPath);
      if (!raw) continue;
      try {
        const json = JSON.parse(decoder.decode(raw)) as {
          Meta?: { Duration?: number; FadeInTime?: number; FadeOutTime?: number };
          Curves?: Array<{ Target?: string; Id?: string; Segments?: number[] }>;
        };
        const curves: MotionCurve[] = [];
        for (const c of json.Curves ?? []) {
          if (
            (c.Target === 'Parameter' || c.Target === 'PartOpacity') &&
            typeof c.Id === 'string' &&
            Array.isArray(c.Segments)
          ) {
            curves.push({ target: c.Target, id: c.Id, segments: c.Segments });
          }
        }
        renderer.motionsByPath.set(motionPath, {
          path: motionPath,
          duration: typeof json.Meta?.Duration === 'number' && json.Meta.Duration > 0 ? json.Meta.Duration : 2.5,
          fadeInTime: typeof json.Meta?.FadeInTime === 'number' && json.Meta.FadeInTime >= 0 ? json.Meta.FadeInTime : 0.35,
          fadeOutTime: typeof json.Meta?.FadeOutTime === 'number' && json.Meta.FadeOutTime >= 0 ? json.Meta.FadeOutTime : 0.35,
          curves,
        });
      } catch {
        // Ignore malformed optional motion file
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

  private getParamValue(id: string): number {
    const idx = this.paramIndexMap.get(id);
    if (idx === undefined) return 0;
    return this.model.parameters.values[idx];
  }

  private setPartOpacitySafe(id: string, opacity: number): void {
    if (!this.model.parts) return;
    const idx = this.partIndexMap.get(id);
    if (idx === undefined) return;
    this.model.parts.opacities[idx] = Math.max(0, Math.min(1, opacity));
  }

  private enqueueMotion(
    motionPath: string,
    channel: QueuedMotionEntry['channel'],
    loop = false
  ): void {
    const motion = this.motionsByPath.get(motionPath);
    if (!motion) return;
    const priority = channel === 'touch' ? 3 : channel === 'transition' ? 3 : channel === 'speak' ? 2 : 1;
    const entry: QueuedMotionEntry = {
      motion,
      channel,
      priority,
      loop,
      startedAt: performance.now(),
    };
    if (!this.activeMotion || priority >= this.activeMotion.priority) {
      this.activeMotion = entry;
    } else {
      this.pendingMotionQueue = [
        ...this.pendingMotionQueue.filter((item) => item.channel !== channel),
        entry,
      ];
    }
  }

  private advanceMotionQueue(now: number): void {
    if (this.activeMotion) {
      const elapsed = (now - this.activeMotion.startedAt) * 0.001;
      if (elapsed >= this.activeMotion.motion.duration) {
        if (this.activeMotion.loop && this.pendingMotionQueue.length === 0) {
          this.activeMotion.startedAt = now;
        } else {
          this.activeMotion = null;
        }
      }
    }

    if (!this.activeMotion && this.pendingMotionQueue.length > 0) {
      this.pendingMotionQueue.sort((a, b) => b.priority - a.priority);
      const next = this.pendingMotionQueue.shift()!;
      next.startedAt = now;
      this.activeMotion = next;
    }

    if (!this.activeMotion && this.idleMotionPaths.length > 0) {
      const idlePath = this.idleMotionPaths[this.idleMotionCursor % this.idleMotionPaths.length];
      this.idleMotionCursor += 1;
      this.enqueueMotion(idlePath, 'idle', this.idleMotionPaths.length === 1);
    }
  }

  private applyExpressionTargets(targets: ExpressionParamTarget[] | undefined): void {
    if (!targets) return;
    for (const target of targets) {
      if (target.blend === 'Add') {
        this.setParamSafe(target.id, target.value, 'add');
      } else if (target.blend === 'Multiply') {
        this.setParamSafe(target.id, target.value, 'mul');
      } else {
        this.setParamSafe(target.id, target.value, 'set');
      }
    }
  }

  private updatePhysics(dtSec: number): void {
    if (!this.physicsRig || dtSec <= 0) return;
    const safeDt = Math.min(0.05, Math.max(0.004, dtSec));
    const rig = this.physicsRig;

    for (const setting of rig.settings) {
      let totalX = 0;
      let totalY = 0;
      let totalAngle = 0;

      for (const inp of setting.inputs) {
        const idx = this.paramIndexMap.get(inp.paramId);
        if (idx === undefined) continue;
        const p = this.model.parameters;
        const val = p.values[idx];
        const min = p.minimumValues[idx];
        const max = p.maximumValues[idx];
        const def = p.defaultValues[idx];
        const span = Math.max(0.0001, max - min);
        const norm = ((val - def) / (span * 0.5)) * (inp.reflect ? -1 : 1) * (inp.weight / 100);
        if (inp.type === 'X') totalX += norm;
        else if (inp.type === 'Y') totalY += norm;
        else totalAngle += norm;
      }

      const root = setting.particles[0];
      root.lastX = root.x;
      root.lastY = root.y;
      root.x = root.initialX + totalX * 6;
      root.y = root.initialY + totalY * 6;

      const radTilt = (totalAngle * Math.PI) / 180;
      const gx = rig.gravityX + rig.windX + Math.sin(radTilt) * 1.4;
      const gy = rig.gravityY + rig.windY - Math.cos(radTilt) * 0.25;

      for (let i = 1; i < setting.particles.length; i++) {
        const prev = setting.particles[i - 1];
        const cur = setting.particles[i];
        cur.lastX = cur.x;
        cur.lastY = cur.y;

        const forceX = gx * cur.acceleration * 28;
        const forceY = gy * cur.acceleration * 28;
        const damping = Math.max(0.65, Math.min(0.95, 0.88 - cur.delay * 0.04));

        cur.vx = (cur.vx + forceX * safeDt) * damping;
        cur.vy = (cur.vy + forceY * safeDt) * damping;
        cur.x += cur.vx * safeDt * cur.mobility;
        cur.y += cur.vy * safeDt * cur.mobility;

        // Enforce pendulum distance constraint from parent vertex
        const dx = cur.x - prev.x;
        const dy = cur.y - prev.y;
        const dist = Math.hypot(dx, dy);
        const radius = cur.radius > 0.001 ? cur.radius : Math.max(1, Math.hypot(cur.initialX - prev.initialX, cur.initialY - prev.initialY));
        if (dist > 0.0001) {
          const nx = dx / dist;
          const ny = dy / dist;
          const constrainedX = prev.x + nx * radius;
          const constrainedY = prev.y + ny * radius;
          cur.vx += (constrainedX - cur.x) / Math.max(0.016, safeDt) * 0.25;
          cur.vy += (constrainedY - cur.y) / Math.max(0.016, safeDt) * 0.25;
          cur.x = constrainedX;
          cur.y = constrainedY;
        }
      }

      for (const out of setting.outputs) {
        const vIdx = Math.max(1, Math.min(setting.particles.length - 1, out.vertexIndex));
        const parent = setting.particles[vIdx - 1];
        const child = setting.particles[vIdx];
        const curDx = child.x - parent.x;
        const curDy = child.y - parent.y;
        const initDx = child.initialX - parent.initialX;
        const initDy = child.initialY - parent.initialY;

        let delta = 0;
        if (out.type === 'Angle') {
          const curAngle = Math.atan2(curDx, -curDy);
          const baseAngle = Math.atan2(initDx, -initDy);
          delta = (curAngle - baseAngle) * out.scale;
        } else if (out.type === 'X') {
          delta = (curDx - initDx) * 0.1 * out.scale;
        } else {
          delta = (curDy - initDy) * 0.1 * out.scale;
        }

        if (out.reflect) delta = -delta;
        const weighted = delta * (out.weight / 100);
        if (Number.isFinite(weighted)) {
          this.setParamSafe(out.paramId, weighted, 'add');
        }
      }
    }
  }

  private updatePose(dtSec: number): void {
    if (!this.poseConfig || !this.model.parts) return;
    const parts = this.model.parts;
    const step = Math.min(1, dtSec / Math.max(0.05, this.poseConfig.fadeInTime));

    for (const group of this.poseConfig.groups) {
      let visibleIndex = -1;
      for (let i = 0; i < group.length; i++) {
        const pIdx = this.partIndexMap.get(group[i].id);
        if (pIdx !== undefined && parts.opacities[pIdx] > 0.001) {
          visibleIndex = i;
          break;
        }
      }
      if (visibleIndex < 0) visibleIndex = 0;

      for (let i = 0; i < group.length; i++) {
        const item = group[i];
        const pIdx = this.partIndexMap.get(item.id);
        if (pIdx === undefined) continue;
        const current = parts.opacities[pIdx];
        const target = i === visibleIndex ? 1 : 0;
        const nextOpacity = current + (target - current) * step;
        parts.opacities[pIdx] = Math.max(0, Math.min(1, nextOpacity));
        for (const linkId of item.links) {
          this.setPartOpacitySafe(linkId, parts.opacities[pIdx]);
        }
      }
    }
  }

  private startLoop(): void {
    if (this.disposed || this.paused || this.rafId !== null) return;
    this.lastRenderAt = 0;
    this.lastPhysicsAt = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number) => {
    if (this.disposed || this.paused) {
      this.rafId = null;
      return;
    }
    const minIntervalMs = this.powerSave30Fps ? 33.3 : 16.0;
    if (this.lastRenderAt === 0 || now - this.lastRenderAt >= minIntervalMs) {
      const dtSec = Math.max(0.008, Math.min(0.1, (now - this.lastPhysicsAt) * 0.001));
      this.lastRenderAt = now;
      this.lastPhysicsAt = now;
      this.updateParameters(now, dtSec);
      this.render();
    }
    this.rafId = requestAnimationFrame(this.frame);
  };

  private updateParameters(now: number, dtSec: number): void {
    const params = this.model.parameters;
    for (let i = 0; i < params.count; i++) {
      params.values[i] = params.defaultValues[i];
    }

    const t = now * 0.001;

    // Breathing
    this.setParamSafe('ParamBreath', (Math.sin(t * 1.65) + 1) * 0.5, 'set');

    // Speak motion trigger on rising edge
    if (this.speaking && !this.wasSpeaking && this.speakMotionPaths.length > 0) {
      this.enqueueMotion(this.speakMotionPaths[0], 'speak', false);
    }
    this.wasSpeaking = this.speaking;

    // Prioritized motion queue evaluation with fade-in / fade-out blending
    this.advanceMotionQueue(now);
    if (this.activeMotion) {
      const elapsed = (now - this.activeMotion.startedAt) * 0.001;
      const dur = this.activeMotion.motion.duration;
      const fadeIn =
        this.activeMotion.motion.fadeInTime > 0
          ? Math.min(1, elapsed / this.activeMotion.motion.fadeInTime)
          : 1;
      const fadeOut =
        !this.activeMotion.loop && this.activeMotion.motion.fadeOutTime > 0
          ? Math.min(1, Math.max(0, (dur - elapsed) / this.activeMotion.motion.fadeOutTime))
          : 1;
      const weight = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));

      for (const curve of this.activeMotion.motion.curves) {
        const val = evaluateMotionCurve(curve.segments, elapsed);
        if (val === null) continue;
        if (curve.target === 'PartOpacity') {
          this.setPartOpacitySafe(curve.id, val);
        } else {
          const curVal = this.getParamValue(curve.id);
          this.setParamSafe(curve.id, curVal + (val - curVal) * weight, 'set');
        }
      }
    }

    // Active mood expression + user quick-action expression toggles
    if (this.activeExpressionName) {
      this.applyExpressionTargets(this.expressionsByName.get(this.activeExpressionName));
    }
    for (const quickExpr of this.activeQuickExpressions) {
      this.applyExpressionTargets(this.expressionsByName.get(quickExpr));
    }

    // AI emotion intensity auxiliary parameters (missing params skipped safely)
    const intensityDeltas = computeEmotionIntensityParams(this.currentMood, this.moodIntensity);
    for (const [paramId, delta] of Object.entries(intensityDeltas)) {
      this.setParamSafe(paramId, delta, 'add');
    }

    // Idle eye saccades + pointer look-at
    if (this.idleEyeMovement && now >= this.nextIdleEyeAt) {
      this.nextIdleEyeAt = now + 2200 + Math.random() * 2800;
      this.idleTargetX = (Math.random() - 0.5) * 0.45;
      this.idleTargetY = (Math.random() - 0.5) * 0.25;
    }
    const targetLookX = this.pettingActive ? this.pettingX : this.lookX;
    const targetLookY = this.pettingActive ? this.pettingY : this.lookY;
    const desiredX = Math.max(-1, Math.min(1, targetLookX + (this.idleEyeMovement && !this.pettingActive ? this.idleTargetX : 0)));
    const desiredY = Math.max(-1, Math.min(1, targetLookY + (this.idleEyeMovement && !this.pettingActive ? this.idleTargetY : 0)));
    this.smoothLookX += (desiredX - this.smoothLookX) * 0.14;
    this.smoothLookY += (desiredY - this.smoothLookY) * 0.14;

    this.setParamSafe('ParamAngleX', this.smoothLookX * 26, 'add');
    this.setParamSafe('ParamAngleY', -this.smoothLookY * 22, 'add');
    this.setParamSafe('ParamAngleZ', this.smoothLookX * -8, 'add');
    this.setParamSafe('ParamBodyAngleX', this.smoothLookX * 8, 'add');
    this.setParamSafe('ParamEyeBallX', this.smoothLookX * 0.85, 'add');
    this.setParamSafe('ParamEyeBallY', -this.smoothLookY * 0.75, 'add');

    // Sustained long-press / drag petting follow + blush + eye smile
    const petTarget = this.pettingActive ? 1 : 0;
    this.pettingBlend += (petTarget - this.pettingBlend) * Math.min(1, dtSec * 8);
    if (this.pettingBlend > 0.005) {
      const sway = Math.sin(t * 5.2) * 5.5 * this.pettingBlend;
      this.setParamSafe('ParamAngleZ', sway + this.smoothLookX * 6 * this.pettingBlend, 'add');
      this.setParamSafe('ParamAngleY', -5.5 * this.pettingBlend, 'add');
      this.setParamSafe('ParamEyeLSmile', 0.82 * this.pettingBlend, 'add');
      this.setParamSafe('ParamEyeRSmile', 0.82 * this.pettingBlend, 'add');
      this.setParamSafe('ParamCheek', 0.9 * this.pettingBlend, 'add');
      this.setParamSafe('ParamBlush', 0.9 * this.pettingBlend, 'add');
      this.setParamSafe('ParamMouthForm', 0.55 * this.pettingBlend, 'add');
    }

    // Auto blink across model3 Groups EyeBlink parameters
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
      for (const eyeParam of this.eyeBlinkParamIds) {
        this.setParamSafe(eyeParam, blinkOpen, 'mul');
      }
    }

    // Speaking lip-sync across model3 Groups LipSync parameters
    if (this.speaking || this.lipSyncLevel > 0.01) {
      const osc = this.speaking
        ? 0.25 + 0.55 * Math.abs(Math.sin(t * 14.5)) * (0.65 + 0.35 * Math.sin(t * 5.2))
        : 0;
      const mouthOpen = Math.max(osc, this.lipSyncLevel);
      for (const lipParam of this.lipSyncParamIds) {
        this.setParamSafe(lipParam, mouthOpen, 'set');
      }
    }

    // Touch & gesture procedural micro-motion pulse
    if (this.interactionPulse) {
      const elapsed = now - this.interactionPulse.startedAt;
      if (elapsed >= this.interactionPulse.durationMs) {
        this.interactionPulse = null;
      } else {
        const progress = Math.max(0, Math.min(1, elapsed / this.interactionPulse.durationMs));
        const env = Math.sin(progress * Math.PI);
        if (this.interactionPulse.gesture === 'double-tap') {
          this.setParamSafe('ParamAngleY', 14 * env, 'add');
          this.setParamSafe('ParamBodyAngleY', 7 * env, 'add');
          this.setParamSafe('ParamBrowLY', 0.85 * env, 'add');
          this.setParamSafe('ParamBrowRY', 0.85 * env, 'add');
          this.setParamSafe('ParamMouthOpenY', Math.max(this.lipSyncLevel, 0.52 * env), 'set');
        } else if (this.interactionPulse.gesture === 'rapid-tap') {
          const shake = Math.sin(progress * Math.PI * 5) * 11 * env;
          this.setParamSafe('ParamAngleZ', shake, 'add');
          this.setParamSafe('ParamAngleX', -shake * 0.7, 'add');
          this.setParamSafe('ParamBrowLY', -0.7 * env, 'add');
          this.setParamSafe('ParamBrowRY', -0.7 * env, 'add');
          this.setParamSafe('ParamCheek', 0.75 * env, 'add');
          this.setParamSafe('ParamMouthForm', -0.65 * env, 'add');
        } else if (this.interactionPulse.region === 'head' || this.interactionPulse.zone === 'head') {
          this.setParamSafe('ParamAngleY', -8 * env, 'add');
          this.setParamSafe('ParamAngleZ', Math.sin(progress * Math.PI * 2) * 7, 'add');
          this.setParamSafe('ParamEyeLSmile', 0.65 * env, 'add');
          this.setParamSafe('ParamEyeRSmile', 0.65 * env, 'add');
          this.setParamSafe('ParamCheek', 0.45 * env, 'add');
        } else if (this.interactionPulse.region === 'eyes') {
          for (const eyeParam of this.eyeBlinkParamIds) {
            this.setParamSafe(eyeParam, Math.max(0, 1 - 0.9 * env), 'mul');
          }
          this.setParamSafe('ParamAngleY', 6 * env, 'add');
        } else if (this.interactionPulse.region === 'face' || this.interactionPulse.region === 'mouth' || this.interactionPulse.zone === 'center') {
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

    // User quick-action parameter overrides (props / outfits / CDI3 sliders)
    for (const [paramId, overrideVal] of this.quickParameterOverrides.entries()) {
      this.setParamSafe(paramId, overrideVal, 'set');
    }

    // Physics (.physics3.json) & Pose (.pose3.json)
    this.updatePhysics(dtSec);
    this.updatePose(dtSec);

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

    // Multiply Color & Screen Color (Cubism 4.2+ / 5.x)
    const colorOffset = drawableIndex * 4;
    const mulColors = drawables.multiplyColors;
    if (mulColors && mulColors.length >= colorOffset + 4) {
      gl.uniform4f(
        this.uMultiplyColor,
        mulColors[colorOffset],
        mulColors[colorOffset + 1],
        mulColors[colorOffset + 2],
        mulColors[colorOffset + 3]
      );
    } else {
      gl.uniform4f(this.uMultiplyColor, 1, 1, 1, 1);
    }

    const scrColors = drawables.screenColors;
    if (scrColors && scrColors.length >= colorOffset + 4) {
      gl.uniform4f(
        this.uScreenColor,
        scrColors[colorOffset],
        scrColors[colorOffset + 1],
        scrColors[colorOffset + 2],
        scrColors[colorOffset + 3]
      );
    } else {
      gl.uniform4f(this.uScreenColor, 0, 0, 0, 1);
    }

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

  private applyCulling(isDoubleSided: boolean): void {
    const gl = this.gl;
    if (isDoubleSided) {
      gl.disable(gl.CULL_FACE);
    } else {
      gl.enable(gl.CULL_FACE);
      gl.frontFace(gl.CCW);
      gl.cullFace(gl.BACK);
    }
  }

  private render(): void {
    const gl = this.gl;
    const drawables = this.model.drawables;

    gl.clearColor(0, 0, 0, 0);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.useProgram(this.program);

    const proj = computeLive2dProjection({
      canvasInfo: this.model.canvasinfo,
      viewportWidth: this.canvas.width,
      viewportHeight: this.canvas.height,
      viewerTransform: this.viewerTransform,
    });
    this.lastProjection = proj;
    gl.uniform2f(this.uScale, proj.scaleX, proj.scaleY);
    gl.uniform2f(this.uOffset, proj.offsetX, proj.offsetY);

    // Cubism 5 R5 compatibility: drawables.renderOrders ?? model.getRenderOrders?.()
    const renderOrders = resolveCubismRenderOrders(this.model);
    const sorted = Array.from({ length: drawables.count }, (_, idx) => idx);
    sorted.sort((a, b) => renderOrders[a] - renderOrders[b]);

    gl.enable(gl.BLEND);

    for (const idx of sorted) {
      const visible = (drawables.dynamicFlags[idx] & 0x01) !== 0;
      if (!visible || drawables.opacities[idx] <= 0.001) continue;

      const constantFlags = drawables.constantFlags[idx];
      const isDoubleSided = (constantFlags & 0x04) !== 0;
      const isAdditive = (constantFlags & 0x01) !== 0;
      const isMultiplicative = (constantFlags & 0x02) !== 0;
      const isInvertedMask = (constantFlags & 0x08) !== 0;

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
          const maskIdx = maskList[m];
          if (maskIdx < 0 || maskIdx >= drawables.count) continue;
          const maskDoubleSided = (drawables.constantFlags[maskIdx] & 0x04) !== 0;
          this.applyCulling(maskDoubleSided);
          this.drawMesh(maskIdx, true);
        }

        gl.colorMask(true, true, true, true);
        gl.stencilFunc(isInvertedMask ? gl.EQUAL : gl.NOTEQUAL, 0, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      } else {
        gl.disable(gl.STENCIL_TEST);
      }

      this.applyCulling(isDoubleSided);

      // Use blendFuncSeparate to prevent alpha channel distortion on transparent canvas
      if (isAdditive) {
        gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      } else if (isMultiplicative) {
        gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      } else {
        gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }

      this.drawMesh(idx, false);
    }

    gl.disable(gl.STENCIL_TEST);
  }

  hitTest(normalizedX: number, normalizedY: number): AvatarHitAreaMatch | null {
    if (this.hitAreas.length === 0) return null;
    const ndcX = normalizedX * 2 - 1;
    const ndcY = 1 - normalizedY * 2;
    const { scaleX, scaleY, offsetX, offsetY } = this.lastProjection;
    if (Math.abs(scaleX) < 0.0001 || Math.abs(scaleY) < 0.0001) return null;

    const modelX = (ndcX - offsetX) / scaleX;
    const modelY = (ndcY - offsetY) / scaleY;
    const drawables = this.model.drawables;

    for (const area of this.hitAreas) {
      const dIdx =
        this.drawableIndexMap.get(area.id) ??
        this.drawableIndexMap.get(area.id.toLowerCase());
      if (dIdx === undefined) continue;
      const verts = drawables.vertexPositions[dIdx];
      if (!verts || verts.length < 2) continue;

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < verts.length; i += 2) {
        const vx = verts[i];
        const vy = verts[i + 1];
        if (vx < minX) minX = vx;
        if (vx > maxX) maxX = vx;
        if (vy < minY) minY = vy;
        if (vy > maxY) maxY = vy;
      }
      if (modelX >= minX && modelX <= maxX && modelY >= minY && modelY <= maxY) {
        return {
          id: area.id,
          name: area.name,
          region: area.region,
        };
      }
    }
    return null;
  }

  setMood(moodKey: string, motionGroups: Record<string, string[]>): void {
    const normalized = moodKey.trim().toLowerCase() || 'neutral';
    this.currentMood = normalized;
    const binding = this.moodBindings[normalized] ?? this.moodBindings.neutral;
    this.activeExpressionName = binding?.expressionName ?? null;
    if (binding?.motionGroup) {
      const paths = motionGroups[binding.motionGroup];
      const idx = binding.motionIndex ?? 0;
      const targetPath = paths?.[idx] ?? paths?.[0];
      if (targetPath) {
        this.enqueueMotion(targetPath, 'transition', false);
      }
    }
  }

  setMoodIntensity(intensity: number): void {
    this.moodIntensity = Number.isFinite(intensity) ? Math.max(0, Math.min(1, intensity)) : 0.7;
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

  setViewerTransform(transform: AvatarViewerTransform): void {
    this.viewerTransform = clampViewerTransform(transform);
  }

  setPettingState(active: boolean, x = 0, y = 0): void {
    this.pettingActive = active;
    if (active) {
      this.pettingX = Math.max(-1, Math.min(1, Number.isFinite(x) ? x : 0));
      this.pettingY = Math.max(-1, Math.min(1, Number.isFinite(y) ? y : 0));
    }
  }

  triggerInteractionPulse(zone: AvatarTouchZone, mood: TouchReactionMood): void {
    this.triggerGestureReaction('single-tap', zone === 'head' ? 'head' : 'body', mood, zone);
  }

  triggerGestureReaction(
    gesture: AvatarGestureKind,
    region: AvatarHitRegion,
    mood: MoodKey,
    fallbackZone: AvatarTouchZone = 'center'
  ): void {
    this.interactionPulse = {
      zone: fallbackZone,
      region,
      gesture,
      mood,
      startedAt: performance.now(),
      durationMs: gesture === 'rapid-tap' ? 880 : 720,
    };

    // Enqueue matching touch motion group if defined in model3.json
    const groups = this.metadata.motionGroups;
    const groupKeys = Object.keys(groups);
    const regionPattern =
      region === 'head'
        ? /taphead|head|pat/i
        : region === 'face' || region === 'eyes' || region === 'mouth'
          ? /tapface|face|cheek/i
          : /tapbody|tap|body|touch/i;
    const matchedGroup =
      groupKeys.find((g) => regionPattern.test(g)) ??
      groupKeys.find((g) => /tap|touch|flick/i.test(g));
    if (matchedGroup && groups[matchedGroup]?.length > 0) {
      const list = groups[matchedGroup];
      const picked = list[Math.floor(Math.random() * list.length)] ?? list[0];
      this.enqueueMotion(picked, 'touch', false);
    }
  }

  setQuickActionExpression(expressionName: string, active: boolean): void {
    if (!expressionName) return;
    if (active) {
      this.activeQuickExpressions.add(expressionName);
    } else {
      this.activeQuickExpressions.delete(expressionName);
    }
  }

  triggerQuickActionMotion(motionFile?: string, motionGroup?: string): void {
    if (motionFile && this.motionsByPath.has(motionFile)) {
      this.enqueueMotion(motionFile, 'touch', false);
      return;
    }
    if (motionGroup) {
      const paths = this.metadata.motionGroups[motionGroup];
      if (paths?.[0]) {
        this.enqueueMotion(paths[0], 'touch', false);
      }
    }
  }

  setQuickActionParameter(parameterId: string, value: number | null): void {
    if (!parameterId) return;
    if (value === null || !Number.isFinite(value)) {
      this.quickParameterOverrides.delete(parameterId);
    } else {
      this.quickParameterOverrides.set(parameterId, value);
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

    releaseCubismResources(this.model, this.moc);
  }
}
