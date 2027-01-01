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
  type AvatarRuntimeStatus,
  type AvatarTouchZone,
  type TouchReactionMood,
} from './avatarAdapter.ts';
import { stripUtf8Bom } from './live2dPackParser.ts';
import { normalizeVtsInitialViewerTransform } from './vtsPackParser.ts';
import {
  Live2dPhysicsSolver,
  parsePhysics3JsonBytes,
} from './live2dPhysicsSolver.ts';
import { readImageDimensions } from '../services/textureOptimizer.ts';

export { normalizeVtsInitialViewerTransform };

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

export interface ExpressionParamTarget {
  id: string;
  value: number;
  blend: 'Add' | 'Multiply' | 'Overwrite';
}

export interface ParsedExpressionConfig {
  name: string;
  fadeInTime: number;
  fadeOutTime: number;
  parameters: ExpressionParamTarget[];
}

export interface Live2dModelBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  visibleCount: number;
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

export interface PosePartEntry {
  id: string;
  links: string[];
}

export interface ParsedPoseConfig {
  fadeInTime: number;
  groups: PosePartEntry[][];
}

export interface Live2dProjectionParams {
  scaleX: number;
  scaleY: number;
  offsetX: number;
  offsetY: number;
}

const DEFAULT_EXPRESSION_FADE_TIME = 0.5;
const EXPRESSION_WEIGHT_EPSILON = 1e-4;
const PARAM_BOUNDARY_SNAP_EPSILON = 1e-5;

function clampNumber(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function snapNearBoundary(value: number, min: number, max: number): number {
  const clamped = clampNumber(value, min, max);
  if (Math.abs(clamped) <= PARAM_BOUNDARY_SNAP_EPSILON) return 0;
  if (Math.abs(clamped - 1) <= PARAM_BOUNDARY_SNAP_EPSILON && max >= 1 && min <= 1) return 1;
  if (Math.abs(clamped - min) <= PARAM_BOUNDARY_SNAP_EPSILON) return min;
  if (Math.abs(clamped - max) <= PARAM_BOUNDARY_SNAP_EPSILON) return max;
  return clamped;
}

/**
 * Normalizes `.exp3.json` Blend strings case-insensitively per Cubism specification.
 */
export function normalizeExpressionBlend(rawBlend: unknown): ExpressionParamTarget['blend'] {
  if (typeof rawBlend !== 'string') return 'Add';
  const low = rawBlend.trim().toLowerCase();
  if (low === 'overwrite') return 'Overwrite';
  if (low === 'multiply') return 'Multiply';
  return 'Add';
}

/**
 * Parses a Live2D `.exp3.json` payload with UTF-8 BOM stripping, case-insensitive `Blend`
 * normalization, and accurate `FadeInTime` / `FadeOutTime` extraction (allowing 0s instant fade).
 */
export function parseExp3JsonText(rawText: string, name: string): ParsedExpressionConfig | null {
  try {
    const json = JSON.parse(stripUtf8Bom(rawText)) as {
      FadeInTime?: number;
      FadeOutTime?: number;
      Parameters?: Array<{ Id?: string; Value?: number; Blend?: string }>;
    };
    const fadeInTime =
      typeof json.FadeInTime === 'number' && Number.isFinite(json.FadeInTime) && json.FadeInTime >= 0
        ? json.FadeInTime
        : DEFAULT_EXPRESSION_FADE_TIME;
    const fadeOutTime =
      typeof json.FadeOutTime === 'number' && Number.isFinite(json.FadeOutTime) && json.FadeOutTime >= 0
        ? json.FadeOutTime
        : DEFAULT_EXPRESSION_FADE_TIME;

    const parameters: ExpressionParamTarget[] = [];
    for (const p of json.Parameters ?? []) {
      if (typeof p?.Id === 'string' && p.Id.trim() && typeof p.Value === 'number' && Number.isFinite(p.Value)) {
        parameters.push({
          id: p.Id.trim(),
          value: p.Value,
          blend: normalizeExpressionBlend(p.Blend),
        });
      }
    }
    return {
      name,
      fadeInTime,
      fadeOutTime,
      parameters,
    };
  } catch {
    return null;
  }
}

interface ExpressionFadeEntry {
  key: string;
  name: string;
  channel: 'mood' | 'quick';
  active: boolean;
  weight: number;
  order: number;
  fadeInTime: number;
  fadeOutTime: number;
}

/**
 * Cubism-compliant expression weight & blend controller:
 * - Linearly ramps expression weights 0 -> 1 over FadeInTime and 1 -> 0 over FadeOutTime
 * - Guarantees exact 1.0 and 0.0 convergence with zero residual drift when toggled off
 * - Evaluates Overwrite, Add, Multiply per official Live2D Cubism SDK formulas
 */
export class Live2dExpressionManager {
  private readonly expressions = new Map<string, ParsedExpressionConfig>();
  private readonly lowerNameMap = new Map<string, string>();
  private readonly entries = new Map<string, ExpressionFadeEntry>();
  private orderSeq = 0;

  registerExpression(config: ParsedExpressionConfig): void {
    this.expressions.set(config.name, config);
    this.lowerNameMap.set(config.name.toLowerCase(), config.name);
  }

  resolveName(name: string): string | null {
    if (!name) return null;
    if (this.expressions.has(name)) return name;
    return this.lowerNameMap.get(name.toLowerCase()) ?? null;
  }

  getExpression(name: string): ParsedExpressionConfig | undefined {
    const resolved = this.resolveName(name);
    return resolved ? this.expressions.get(resolved) : undefined;
  }

  setMoodExpression(name: string | null): void {
    const resolved = name ? this.resolveName(name) : null;
    for (const entry of this.entries.values()) {
      if (entry.channel === 'mood') {
        if (!resolved || entry.name !== resolved) {
          entry.active = false;
          if (entry.fadeOutTime <= 0.001) {
            entry.weight = 0;
            this.entries.delete(entry.key);
          }
        }
      }
    }
    if (!resolved) return;
    const cfg = this.expressions.get(resolved);
    if (!cfg) return;
    const key = `mood:${resolved}`;
    const existing = this.entries.get(key);
    this.orderSeq += 1;
    if (existing) {
      existing.active = true;
      existing.order = this.orderSeq;
      if (cfg.fadeInTime <= 0.001) existing.weight = 1;
    } else {
      this.entries.set(key, {
        key,
        name: resolved,
        channel: 'mood',
        active: true,
        weight: cfg.fadeInTime <= 0.001 ? 1 : 0,
        order: this.orderSeq,
        fadeInTime: cfg.fadeInTime,
        fadeOutTime: cfg.fadeOutTime,
      });
    }
  }

  setQuickExpression(name: string, active: boolean): string[] {
    const resolved = this.resolveName(name);
    if (!resolved) return [];
    const cfg = this.expressions.get(resolved);
    if (!cfg) return [];
    const key = `quick:${resolved}`;
    const existing = this.entries.get(key);

    if (active) {
      this.orderSeq += 1;
      if (existing) {
        existing.active = true;
        existing.order = this.orderSeq;
        if (cfg.fadeInTime <= 0.001) existing.weight = 1;
      } else {
        this.entries.set(key, {
          key,
          name: resolved,
          channel: 'quick',
          active: true,
          weight: cfg.fadeInTime <= 0.001 ? 1 : 0,
          order: this.orderSeq,
          fadeInTime: cfg.fadeInTime,
          fadeOutTime: cfg.fadeOutTime,
        });
      }
      return cfg.parameters.map((p) => p.id);
    }

    if (existing) {
      existing.active = false;
      if (cfg.fadeOutTime <= 0.001) {
        existing.weight = 0;
        this.entries.delete(key);
      }
    }
    return [];
  }

  clearQuickExpressions(): void {
    for (const [key, entry] of this.entries.entries()) {
      if (entry.channel === 'quick') {
        entry.active = false;
        if (entry.fadeOutTime <= 0.001) {
          this.entries.delete(key);
        }
      }
    }
  }

  hasActiveQuickExpressions(): boolean {
    for (const entry of this.entries.values()) {
      if (entry.channel === 'quick' && (entry.active || entry.weight > 0.001)) {
        return true;
      }
    }
    return false;
  }

  getWeight(name: string, channel?: 'mood' | 'quick'): number {
    const resolved = this.resolveName(name);
    if (!resolved) return 0;
    if (channel) {
      return this.entries.get(`${channel}:${resolved}`)?.weight ?? 0;
    }
    return (
      this.entries.get(`quick:${resolved}`)?.weight ??
      this.entries.get(`mood:${resolved}`)?.weight ??
      0
    );
  }

  stepAndApply(
    params: CubismCoreParameters,
    paramIndexMap: Map<string, number>,
    dtSec: number
  ): Set<string> {
    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
    const pinnedParams = new Set<string>();

    // Advance fade weights linearly and snap exact 0.0 / 1.0 endpoints
    for (const [key, entry] of Array.from(this.entries.entries())) {
      if (entry.active) {
        if (entry.fadeInTime <= 0.001) {
          entry.weight = 1;
        } else {
          entry.weight = Math.min(1, entry.weight + safeDt / entry.fadeInTime);
          if (1 - entry.weight <= EXPRESSION_WEIGHT_EPSILON) {
            entry.weight = 1;
          }
        }
      } else {
        if (entry.fadeOutTime <= 0.001) {
          entry.weight = 0;
        } else {
          entry.weight = Math.max(0, entry.weight - safeDt / entry.fadeOutTime);
          if (entry.weight <= EXPRESSION_WEIGHT_EPSILON) {
            entry.weight = 0;
          }
        }
        if (entry.weight <= 0) {
          this.entries.delete(key);
        }
      }
    }

    if (this.entries.size === 0) return pinnedParams;

    // Apply mood expressions first, then quick expressions in activation order (most recent wins on Overwrite)
    const ordered = Array.from(this.entries.values()).sort((a, b) => {
      if (a.channel !== b.channel) {
        return a.channel === 'mood' ? -1 : 1;
      }
      return a.order - b.order;
    });

    for (const entry of ordered) {
      const w = clampNumber(entry.weight, 0, 1);
      if (w <= 0) continue;
      const cfg = this.expressions.get(entry.name);
      if (!cfg) continue;

      for (const target of cfg.parameters) {
        const idx = paramIndexMap.get(target.id);
        if (idx === undefined) continue;
        const min = params.minimumValues[idx];
        const max = params.maximumValues[idx];
        const cur = params.values[idx];

        let next: number;
        if (target.blend === 'Add') {
          next = cur + target.value * w;
        } else if (target.blend === 'Multiply') {
          const factor = w >= 1 ? target.value : 1 + (target.value - 1) * w;
          next = cur * factor;
        } else {
          // Overwrite: exact target.value at w === 1
          next = w >= 1 ? target.value : cur * (1 - w) + target.value * w;
        }

        params.values[idx] = snapNearBoundary(next, min, max);

        // Protect full-weight quick toggle Overwrite / Multiply-to-0 / boundary-clamped Add from physics dilution
        if (
          entry.channel === 'quick' &&
          entry.active &&
          (target.blend === 'Overwrite' ||
            (target.blend === 'Multiply' && target.value <= 0.001) ||
            (w >= 1 && (params.values[idx] === min || params.values[idx] === max)))
        ) {
          pinnedParams.add(target.id);
        }
      }
    }

    return pinnedParams;
  }
}

/**
 * Computes GPU-safe texture dimensions capped to `gl.MAX_TEXTURE_SIZE` while preserving aspect ratio.
 */
export function computeGpuSafeTextureDimensions(
  width: number,
  height: number,
  maxTextureSize: number
): { width: number; height: number; downscaled: boolean } {
  const safeLimit = Math.max(512, Math.floor(Number.isFinite(maxTextureSize) ? maxTextureSize : 4096));
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));
  if (safeW <= safeLimit && safeH <= safeLimit) {
    return { width: safeW, height: safeH, downscaled: false };
  }
  const scale = safeLimit / Math.max(safeW, safeH);
  return {
    width: Math.max(1, Math.floor(safeW * scale)),
    height: Math.max(1, Math.floor(safeH * scale)),
    downscaled: true,
  };
}

/**
 * Computes the actual visible vertex bounding box in Live2D model coordinates across all drawables.
 */
export function computeModelVertexBounds(
  drawables: Pick<
    CubismCoreDrawables,
    'count' | 'dynamicFlags' | 'opacities' | 'vertexPositions' | 'indices'
  >
): Live2dModelBounds | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let visibleCount = 0;

  for (let i = 0; i < drawables.count; i++) {
    const visible = (drawables.dynamicFlags[i] & 0x01) !== 0;
    if (!visible || drawables.opacities[i] <= 0.01) continue;
    const indices = drawables.indices[i];
    const verts = drawables.vertexPositions[i];
    if (!indices || indices.length === 0 || !verts || verts.length < 2) continue;

    visibleCount += 1;
    for (let v = 0; v < verts.length; v += 2) {
      const vx = verts[v];
      const vy = verts[v + 1];
      if (!Number.isFinite(vx) || !Number.isFinite(vy)) continue;
      if (vx < minX) minX = vx;
      if (vx > maxX) maxX = vx;
      if (vy < minY) minY = vy;
      if (vy > maxY) maxY = vy;
    }
  }

  if (
    visibleCount === 0 ||
    !Number.isFinite(minX) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxY)
  ) {
    return null;
  }

  const width = maxX - minX;
  const height = maxY - minY;
  if (width <= 1e-5 || height <= 1e-5) {
    return null;
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    width,
    height,
    centerX: (minX + maxX) * 0.5,
    centerY: (minY + maxY) * 0.5,
    visibleCount,
  };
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
 * Computes NDC scale/offset from Cubism CanvasInfo (including CanvasOriginX/Y) or
 * auto-calibrated model vertex bounds, reserving clean headroom for the top speech bubble
 * and applying the user's pinch-zoom & pan viewerTransform relative to that safe baseline.
 */
export function computeLive2dProjection(params: {
  canvasInfo?: Partial<CubismCoreCanvasInfo> | null;
  viewportWidth: number;
  viewportHeight: number;
  viewerTransform?: AvatarViewerTransform | null;
  topSafeInsetRatio?: number;
  modelBounds?: Live2dModelBounds | null;
}): Live2dProjectionParams {
  const safeVpW = Number.isFinite(params.viewportWidth) && params.viewportWidth > 0 ? params.viewportWidth : 1;
  const safeVpH = Number.isFinite(params.viewportHeight) && params.viewportHeight > 0 ? params.viewportHeight : 1;
  const aspect = Math.max(1, safeVpW) / Math.max(1, safeVpH);
  const topInset =
    typeof params.topSafeInsetRatio === 'number' && Number.isFinite(params.topSafeInsetRatio)
      ? clampNumber(params.topSafeInsetRatio, 0, 0.42)
      : 0;

  // Reserve top safe area in NDC for top speech bubble so the avatar's face & head stay unobstructed
  const availableNdcHeight = 2 * (1 - topInset);
  const safeCenterNdcY = topInset > 0 ? -topInset - 0.02 : -0.04;
  const verticalFill = topInset > 0 ? 0.9 : 0.94;
  const horizontalFill = 0.92;

  const vt = clampViewerTransform(params.viewerTransform);
  const sanitizeProjection = (proj: Live2dProjectionParams): Live2dProjectionParams => {
    if (
      !Number.isFinite(proj.scaleX) ||
      !Number.isFinite(proj.scaleY) ||
      !Number.isFinite(proj.offsetX) ||
      !Number.isFinite(proj.offsetY) ||
      proj.scaleX <= 1e-5 ||
      proj.scaleY <= 1e-5
    ) {
      return { scaleX: 1, scaleY: 1, offsetX: 0, offsetY: safeCenterNdcY };
    }
    return proj;
  };

  if (
    params.modelBounds &&
    Number.isFinite(params.modelBounds.width) &&
    Number.isFinite(params.modelBounds.height) &&
    Number.isFinite(params.modelBounds.centerX) &&
    Number.isFinite(params.modelBounds.centerY) &&
    params.modelBounds.width > 1e-4 &&
    params.modelBounds.height > 1e-4
  ) {
    const b = params.modelBounds;
    const fitScaleY = (availableNdcHeight / b.height) * verticalFill;
    const baseScaleX = Math.min(fitScaleY / aspect, (2 / b.width) * horizontalFill);
    const baseScaleY = baseScaleX * aspect;

    const scaleX = baseScaleX * vt.scale;
    const scaleY = baseScaleY * vt.scale;

    const offsetX = -b.centerX * scaleX + vt.offsetX * 2;
    const offsetY = -b.centerY * scaleY + safeCenterNdcY - vt.offsetY * 2;
    return sanitizeProjection({ scaleX, scaleY, offsetX, offsetY });
  }

  const info = params.canvasInfo;
  const ppu =
    typeof info?.PixelsPerUnit === 'number' && Number.isFinite(info.PixelsPerUnit) && info.PixelsPerUnit > 0
      ? info.PixelsPerUnit
      : 1;
  const rawW =
    typeof info?.CanvasWidth === 'number' && Number.isFinite(info.CanvasWidth) && info.CanvasWidth > 0
      ? info.CanvasWidth
      : 2 * ppu;
  const rawH =
    typeof info?.CanvasHeight === 'number' && Number.isFinite(info.CanvasHeight) && info.CanvasHeight > 0
      ? info.CanvasHeight
      : 2 * ppu;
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

  const fitScaleY = (availableNdcHeight / Math.max(0.01, modelH)) * verticalFill;
  const baseScaleX = Math.min(fitScaleY / aspect, (2 / Math.max(0.01, modelW)) * horizontalFill);
  const baseScaleY = baseScaleX * aspect;

  const scaleX = baseScaleX * vt.scale;
  const scaleY = baseScaleY * vt.scale;

  // Shift model coordinates so the canvas center (derived from CanvasOriginX/Y) aligns with safe NDC center
  const originShiftModelX = originX - modelW * 0.5;
  const originShiftModelY = modelH * 0.5 - originY;

  const offsetX = originShiftModelX * scaleX + vt.offsetX * 2;
  const offsetY = originShiftModelY * scaleY + safeCenterNdcY - vt.offsetY * 2;

  return sanitizeProjection({ scaleX, scaleY, offsetX, offsetY });
}

/**
 * Verifies whether the first rendered frame's actual vertex bounding box is off-screen
 * or abnormally scaled under the initial CanvasInfo projection, and returns an automatic
 * centered recalibration when needed.
 */
export function evaluateLive2dFramingCalibration(params: {
  canvasInfo?: Partial<CubismCoreCanvasInfo> | null;
  bounds: Live2dModelBounds | null;
  viewportWidth: number;
  viewportHeight: number;
  viewerTransform?: AvatarViewerTransform | null;
  topSafeInsetRatio?: number;
}): {
  needsRecalibration: boolean;
  initialProjection: Live2dProjectionParams;
  calibratedProjection: Live2dProjectionParams;
} {
  const initialProjection = computeLive2dProjection({
    canvasInfo: params.canvasInfo,
    viewportWidth: params.viewportWidth,
    viewportHeight: params.viewportHeight,
    viewerTransform: params.viewerTransform,
    topSafeInsetRatio: params.topSafeInsetRatio,
  });

  if (!params.bounds) {
    return {
      needsRecalibration: false,
      initialProjection,
      calibratedProjection: initialProjection,
    };
  }

  const b = params.bounds;
  const ndcMinX = b.minX * initialProjection.scaleX + initialProjection.offsetX;
  const ndcMaxX = b.maxX * initialProjection.scaleX + initialProjection.offsetX;
  const ndcMinY = b.minY * initialProjection.scaleY + initialProjection.offsetY;
  const ndcMaxY = b.maxY * initialProjection.scaleY + initialProjection.offsetY;

  const ndcW = Math.abs(ndcMaxX - ndcMinX);
  const ndcH = Math.abs(ndcMaxY - ndcMinY);
  const overlapW = Math.min(1, Math.max(ndcMinX, ndcMaxX)) - Math.max(-1, Math.min(ndcMinX, ndcMaxX));
  const overlapH = Math.min(1, Math.max(ndcMinY, ndcMaxY)) - Math.max(-1, Math.min(ndcMinY, ndcMaxY));

  const nonFinite =
    !Number.isFinite(ndcMinX) ||
    !Number.isFinite(ndcMaxX) ||
    !Number.isFinite(ndcMinY) ||
    !Number.isFinite(ndcMaxY);
  const offScreen =
    overlapW < Math.min(0.25, Math.max(0.12, ndcW * 0.35)) ||
    overlapH < Math.min(0.25, Math.max(0.12, ndcH * 0.35));
  const abnormalScale = (ndcW < 0.22 && ndcH < 0.28) || ndcW > 6.0 || ndcH > 6.0;

  const needsRecalibration = nonFinite || offScreen || abnormalScale;
  if (!needsRecalibration) {
    return {
      needsRecalibration: false,
      initialProjection,
      calibratedProjection: initialProjection,
    };
  }

  // Recalibrate using actual model vertex bounds with neutral baseline transform
  const calibratedProjection = computeLive2dProjection({
    canvasInfo: params.canvasInfo,
    viewportWidth: params.viewportWidth,
    viewportHeight: params.viewportHeight,
    viewerTransform: { scale: 1, offsetX: 0, offsetY: 0 },
    topSafeInsetRatio: params.topSafeInsetRatio,
    modelBounds: b,
  });

  return {
    needsRecalibration: true,
    initialProjection,
    calibratedProjection,
  };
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

function loadBitmapFromBytes(
  bytes: Uint8Array,
  mimeType: string,
  texPath: string
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([bytes.slice()], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        reject(new Error(`텍스처 이미지 크기가 올바르지 않습니다: ${texPath}`));
        return;
      }
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Live2D 텍스처 디코딩에 실패했습니다: ${texPath}`));
    };
    img.src = url;
  });
}

function canvasProbeHasAlpha(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): boolean {
  const w = canvas.width;
  const h = canvas.height;
  if (w <= 0 || h <= 0) return false;
  try {
    const probeSize = Math.min(48, Math.max(8, Math.min(w, h)));
    const probe = document.createElement('canvas');
    probe.width = probeSize;
    probe.height = probeSize;
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    if (pctx) {
      pctx.clearRect(0, 0, probeSize, probeSize);
      pctx.drawImage(canvas, 0, 0, probeSize, probeSize);
      const data = pctx.getImageData(0, 0, probeSize, probeSize).data;
      probe.width = 0;
      probe.height = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 0) return true;
      }
    }
    const sampleRows = 6;
    for (let r = 0; r < sampleRows; r++) {
      const y = Math.min(h - 1, Math.floor(((r + 0.5) / sampleRows) * h));
      const rowData = ctx.getImageData(0, y, w, 1).data;
      for (let i = 3; i < rowData.length; i += 4) {
        if (rowData[i] > 0) return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

async function prepareGpuSafeTextureSource(
  bytes: Uint8Array,
  mimeType: string,
  texPath: string,
  maxTextureSize: number
): Promise<{ source: HTMLImageElement | HTMLCanvasElement; cleanup: () => void; downscaled: boolean }> {
  const headerDims = readImageDimensions(bytes);
  const needsPreDownscale =
    Boolean(headerDims) &&
    (headerDims!.width > maxTextureSize || headerDims!.height > maxTextureSize);

  const downscaleToCanvas = async (
    targetW: number,
    targetH: number,
    preloadedImg?: HTMLImageElement
  ): Promise<{ source: HTMLCanvasElement; cleanup: () => void; downscaled: boolean }> => {
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error(`GPU 텍스처 다운스케일용 Canvas 생성 실패: ${texPath}`);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    let rendered = false;
    if (!preloadedImg && typeof createImageBitmap === 'function') {
      const blob = new Blob([bytes.slice()], { type: mimeType });
      let bitmap: ImageBitmap | null = null;
      try {
        bitmap = await createImageBitmap(blob, {
          resizeWidth: targetW,
          resizeHeight: targetH,
          resizeQuality: 'high',
          premultiplyAlpha: 'none',
        });
      } catch {
        try {
          bitmap = await createImageBitmap(blob, {
            resizeWidth: targetW,
            resizeHeight: targetH,
            resizeQuality: 'high',
          });
        } catch {
          bitmap = null;
        }
      }
      if (bitmap && bitmap.width > 0 && bitmap.height > 0) {
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(bitmap, 0, 0, targetW, targetH);
        rendered = canvasProbeHasAlpha(canvas, ctx);
      }
      bitmap?.close();
    }

    if (!rendered) {
      const img = preloadedImg ?? (await loadBitmapFromBytes(bytes, mimeType, texPath));
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);
    }

    return {
      source: canvas,
      cleanup: () => {
        canvas.width = 0;
        canvas.height = 0;
      },
      downscaled: true,
    };
  };

  if (needsPreDownscale && headerDims) {
    const safeDims = computeGpuSafeTextureDimensions(headerDims.width, headerDims.height, maxTextureSize);
    return downscaleToCanvas(safeDims.width, safeDims.height);
  }

  const img = await loadBitmapFromBytes(bytes, mimeType, texPath);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (w > maxTextureSize || h > maxTextureSize) {
    const safeDims = computeGpuSafeTextureDimensions(w, h, maxTextureSize);
    return downscaleToCanvas(safeDims.width, safeDims.height, img);
  }

  return {
    source: img,
    cleanup: () => {},
    downscaled: false,
  };
}

/**
 * Safely writes a finite clamped parameter value into a Cubism parameter store,
 * blocking `NaN` / `Infinity` corruption from abnormal curves or physics.
 */
export function applySafeParamValue(
  params: CubismCoreParameters,
  paramIndexMap: Map<string, number>,
  id: string,
  value: number,
  mode: 'set' | 'add' | 'mul' = 'set'
): boolean {
  if (!Number.isFinite(value)) return false;
  const idx = paramIndexMap.get(id);
  if (idx === undefined) return false;
  const min = Number.isFinite(params.minimumValues[idx]) ? params.minimumValues[idx] : -1e6;
  const max = Number.isFinite(params.maximumValues[idx]) ? params.maximumValues[idx] : 1e6;
  const def = Number.isFinite(params.defaultValues[idx]) ? params.defaultValues[idx] : 0;
  const cur = Number.isFinite(params.values[idx]) ? params.values[idx] : def;

  let next = value;
  if (mode === 'add') next = cur + value;
  else if (mode === 'mul') next = cur * value;
  if (!Number.isFinite(next)) return false;

  const clamped = Math.max(min, Math.min(max, next));
  if (!Number.isFinite(clamped)) return false;
  params.values[idx] = clamped;
  return true;
}

/**
 * Safely writes a finite clamped [0, 1] opacity into Cubism parts.
 */
export function applySafePartOpacity(
  parts: CubismCoreParts | undefined | null,
  partIndexMap: Map<string, number>,
  id: string,
  opacity: number
): boolean {
  if (!parts || !Number.isFinite(opacity)) return false;
  const idx = partIndexMap.get(id);
  if (idx === undefined) return false;
  parts.opacities[idx] = Math.max(0, Math.min(1, opacity));
  return true;
}

/**
 * Detects an abnormal all-invisible frame or all-zero PartOpacity state during normal
 * touch/motion playback (when the user has NOT enabled explicit quick hide overrides)
 * and restores `defaultPartOpacities` immediately.
 */
export function detectAndRecoverAbnormalInvisibleFrame(params: {
  drawables: Pick<CubismCoreDrawables, 'count' | 'dynamicFlags' | 'opacities' | 'indices'>;
  parts?: CubismCoreParts | null;
  defaultPartOpacities?: Float32Array | null;
  hasExplicitUserOverrides: boolean;
  hadVisibleFramePreviously: boolean;
}): {
  abnormal: boolean;
  reason: 'all-parts-zero' | 'zero-visible-drawables' | null;
  visibleDrawableCount: number;
  recoveredParts: boolean;
} {
  let visibleDrawableCount = 0;
  for (let i = 0; i < params.drawables.count; i++) {
    const visible = (params.drawables.dynamicFlags[i] & 0x01) !== 0;
    const opacity = params.drawables.opacities[i];
    const indices = params.drawables.indices[i];
    if (visible && Number.isFinite(opacity) && opacity > 0.001 && indices && indices.length > 0) {
      visibleDrawableCount += 1;
    }
  }

  let allPartsZero = false;
  if (
    params.parts &&
    params.defaultPartOpacities &&
    params.parts.count > 0 &&
    params.defaultPartOpacities.length >= params.parts.count
  ) {
    let defaultHasVisible = false;
    let currentHasVisible = false;
    for (let i = 0; i < params.parts.count; i++) {
      if (params.defaultPartOpacities[i] > 0.01) defaultHasVisible = true;
      const cur = params.parts.opacities[i];
      if (Number.isFinite(cur) && cur > 0.001) currentHasVisible = true;
    }
    allPartsZero = defaultHasVisible && !currentHasVisible;
  }

  if (params.hasExplicitUserOverrides) {
    return {
      abnormal: false,
      reason: null,
      visibleDrawableCount,
      recoveredParts: false,
    };
  }

  const zeroVisibleDrawables = visibleDrawableCount === 0 && params.hadVisibleFramePreviously;
  if (!allPartsZero && !zeroVisibleDrawables) {
    return {
      abnormal: false,
      reason: null,
      visibleDrawableCount,
      recoveredParts: false,
    };
  }

  let recoveredParts = false;
  if (params.parts && params.defaultPartOpacities) {
    const len = Math.min(params.parts.count, params.defaultPartOpacities.length);
    for (let i = 0; i < len; i++) {
      const defOp = params.defaultPartOpacities[i];
      params.parts.opacities[i] = Number.isFinite(defOp) ? Math.max(0, Math.min(1, defOp)) : 1;
    }
    recoveredParts = len > 0;
  }

  return {
    abnormal: true,
    reason: allPartsZero ? 'all-parts-zero' : 'zero-visible-drawables',
    visibleDrawableCount,
    recoveredParts,
  };
}

export function evaluateMotionCurve(segments: number[], time: number): number | null {
  if (!Array.isArray(segments) || segments.length < 2 || !Number.isFinite(time)) return null;
  let i = 0;
  let prevTime = segments[0];
  let prevValue = segments[1];
  if (!Number.isFinite(prevTime) || !Number.isFinite(prevValue)) return null;
  if (time <= prevTime) return prevValue;
  i = 2;

  while (i < segments.length) {
    const segType = segments[i++];
    if (segType === 0) {
      const t1 = segments[i++];
      const v1 = segments[i++];
      if (!Number.isFinite(t1) || !Number.isFinite(v1)) return null;
      if (time <= t1) {
        const span = Math.max(0.0001, t1 - prevTime);
        const u = Math.max(0, Math.min(1, (time - prevTime) / span));
        const res = prevValue + (v1 - prevValue) * u;
        return Number.isFinite(res) ? res : null;
      }
      prevTime = t1;
      prevValue = v1;
    } else if (segType === 1) {
      const c1v = segments[i + 1];
      const c2v = segments[i + 3];
      const t1 = segments[i + 4];
      const v1 = segments[i + 5];
      i += 6;
      if (
        !Number.isFinite(c1v) ||
        !Number.isFinite(c2v) ||
        !Number.isFinite(t1) ||
        !Number.isFinite(v1)
      ) {
        return null;
      }
      if (time <= t1) {
        const span = Math.max(0.0001, t1 - prevTime);
        const u = Math.max(0, Math.min(1, (time - prevTime) / span));
        const inv = 1 - u;
        const res =
          inv * inv * inv * prevValue +
          3 * inv * inv * u * c1v +
          3 * inv * u * u * c2v +
          u * u * u * v1;
        return Number.isFinite(res) ? res : null;
      }
      prevTime = t1;
      prevValue = v1;
    } else if (segType === 2) {
      const t1 = segments[i++];
      const v1 = segments[i++];
      if (!Number.isFinite(t1) || !Number.isFinite(v1)) return null;
      if (time < t1) return prevValue;
      prevTime = t1;
      prevValue = v1;
    } else if (segType === 3) {
      const t1 = segments[i++];
      const v1 = segments[i++];
      if (!Number.isFinite(t1) || !Number.isFinite(v1)) return null;
      if (time <= t1) return v1;
      prevTime = t1;
      prevValue = v1;
    } else {
      break;
    }
  }
  return Number.isFinite(prevValue) ? prevValue : null;
}

function parsePose3Json(rawBytes: Uint8Array): ParsedPoseConfig | null {
  try {
    const json = JSON.parse(stripUtf8Bom(new TextDecoder('utf-8').decode(rawBytes))) as {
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
        typeof json.FadeInTime === 'number' && Number.isFinite(json.FadeInTime) && json.FadeInTime >= 0
          ? json.FadeInTime
          : 0.5,
      groups,
    };
  } catch {
    return null;
  }
}

export interface PoseGroupRuntimeState {
  lastVisibleIndex: number;
  lastOpacities: number[];
}

/**
 * Cubism-compliant mutually exclusive Pose group evaluator with external-increase detection,
 * linear opacity stepping, and exact 0.0 / 1.0 boundary snapping (no oscillation or mid-value hang).
 */
export function stepCubismPoseGroups(params: {
  poseConfig: ParsedPoseConfig;
  parts: CubismCoreParts;
  partIndexMap: Map<string, number>;
  groupStates: PoseGroupRuntimeState[];
  dtSec: number;
}): void {
  const { poseConfig, parts, partIndexMap, groupStates, dtSec } = params;
  const fadeTime = poseConfig.fadeInTime;
  const deltaStep = fadeTime <= 0.001 ? 1 : Math.min(1, Math.max(0, dtSec) / fadeTime);

  for (let gIdx = 0; gIdx < poseConfig.groups.length; gIdx++) {
    const group = poseConfig.groups[gIdx];
    if (group.length === 0) continue;

    let state = groupStates[gIdx];
    if (!state || state.lastOpacities.length !== group.length) {
      state = {
        lastVisibleIndex: -1,
        lastOpacities: group.map(() => -1),
      };
      groupStates[gIdx] = state;
    }

    const prevVisible = state.lastVisibleIndex;
    let visibleIndex = -1;

    // Detect if a non-active part was newly activated externally (opacity rose above what pose last wrote)
    for (let i = 0; i < group.length; i++) {
      if (i === prevVisible) continue;
      const pIdx = partIndexMap.get(group[i].id);
      if (pIdx === undefined) continue;
      const cur = parts.opacities[pIdx];
      const prevWritten = state.lastOpacities[i];
      const externallyActivated =
        cur > 0.001 && (prevWritten < 0 ? prevVisible < 0 : cur > prevWritten + 1e-4);
      if (externallyActivated) {
        visibleIndex = i;
        break;
      }
    }

    if (visibleIndex < 0 && prevVisible >= 0 && prevVisible < group.length) {
      const prevIdx = partIndexMap.get(group[prevVisible].id);
      if (prevIdx !== undefined && parts.opacities[prevIdx] > 0.001) {
        visibleIndex = prevVisible;
      }
    }
    if (visibleIndex < 0) {
      for (let i = 0; i < group.length; i++) {
        const pIdx = partIndexMap.get(group[i].id);
        if (pIdx !== undefined && parts.opacities[pIdx] > 0.001) {
          visibleIndex = i;
          break;
        }
      }
    }
    if (visibleIndex < 0) visibleIndex = 0;
    state.lastVisibleIndex = visibleIndex;

    const visPartIdx = partIndexMap.get(group[visibleIndex].id);
    let newOpacity = 1;
    if (visPartIdx !== undefined) {
      const cur = parts.opacities[visPartIdx];
      newOpacity = cur + deltaStep;
      if (newOpacity >= 1 - 1e-4) newOpacity = 1;
      parts.opacities[visPartIdx] = clampNumber(newOpacity, 0, 1);
    }

    for (let i = 0; i < group.length; i++) {
      const item = group[i];
      const pIdx = partIndexMap.get(item.id);
      if (pIdx === undefined) continue;
      if (i !== visibleIndex) {
        const cur = parts.opacities[pIdx];
        let backOpacity = newOpacity >= 1 ? 0 : cur - deltaStep;
        if (backOpacity <= 0.001) backOpacity = 0;
        parts.opacities[pIdx] = clampNumber(backOpacity, 0, 1);
      }
      const finalOpacity = parts.opacities[pIdx];
      state.lastOpacities[i] = finalOpacity;
      for (const linkId of item.links) {
        const lIdx = partIndexMap.get(linkId);
        if (lIdx !== undefined) {
          parts.opacities[lIdx] = finalOpacity;
        }
      }
    }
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
  private sourceFiles = new Map<string, Uint8Array>();
  private expressionManager = new Live2dExpressionManager();
  private motionsByPath = new Map<string, ParsedMotion>();
  private moodBindings: Record<string, Live2dMoodBinding>;
  private physicsSolver: Live2dPhysicsSolver | null = null;
  private physicsEnabled = true;
  private poseConfig: ParsedPoseConfig | null = null;
  private poseGroupStates: PoseGroupRuntimeState[] = [];
  private defaultPartOpacities: Float32Array | null = null;
  private eyeBlinkParamIds: string[] = ['ParamEyeLOpen', 'ParamEyeROpen'];
  private lipSyncParamIds: string[] = ['ParamMouthOpenY'];
  private hitAreas: Live2dHitAreaEntry[] = [];

  private currentMood: MoodKey = 'neutral';
  private moodIntensity = 0.7;
  private quickParameterOverrides = new Map<string, number>();
  private activeMotion: QueuedMotionEntry | null = null;
  private pendingMotionQueue: QueuedMotionEntry[] = [];
  private idleMotionPaths: string[] = [];
  private speakMotionPaths: string[] = [];
  private idleMotionCursor = 0;

  private viewerTransform: AvatarViewerTransform = { scale: 1, offsetX: 0, offsetY: 0 };
  private topSafeInsetRatio = 0;
  private calibratedModelBounds: Live2dModelBounds | null = null;
  private firstFrameCalibrated = false;
  private firstFrameBlankChecked = false;
  private initialized = false;
  private contextLost = false;
  private lastKnownVisibleDrawableCount = 0;
  private lastProjection: Live2dProjectionParams = { scaleX: 1, scaleY: 1, offsetX: 0, offsetY: -0.04 };
  private onRuntimeIssue?: (status: AvatarRuntimeStatus) => void;
  private readonly handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.pause();
    this.onRuntimeIssue?.({
      mode: 'error',
      message: 'WebGL 그래픽 컨텍스트가 일시 중단되어 자동 복구를 대기 중입니다.',
    });
  };
  private readonly handleContextRestored = () => {
    void this.recoverWebglContext();
  };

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
      this.defaultPartOpacities = new Float32Array(model.parts.opacities);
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
    topSafeInsetRatio?: number;
    powerSave30Fps: boolean;
    maxDpr: number;
    autoBlink: boolean;
    idleEyeMovement: boolean;
    physicsEnabled?: boolean;
    preserveDrawingBuffer?: boolean;
    onRuntimeIssue?: (status: AvatarRuntimeStatus) => void;
  }): Promise<Live2dWebglRenderer> {
    const mocBytes = params.files.get(params.metadata.moc3Path);
    if (!mocBytes || mocBytes.byteLength === 0) {
      throw new Error(`Live2D 모델 moc3 파일을 읽지 못했습니다: ${params.metadata.moc3Path}`);
    }
    const mocBuffer = mocBytes.slice().buffer;

    // Cubism 5 security & integrity guard before Moc.fromArrayBuffer
    if (!verifyMocConsistency(params.core, mocBuffer)) {
      throw new Error('Live2D 모델 moc3 무결성 검증에 실패했습니다.');
    }

    const moc = params.core.Moc.fromArrayBuffer(mocBuffer);
    if (!moc) {
      throw new Error('Live2D 모델 moc3 버전을 해석하지 못했습니다. 최신 Cubism 코어 파일을 확인해 주세요.');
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
      preserveDrawingBuffer: Boolean(params.preserveDrawingBuffer),
    });
    if (!gl) {
      releaseCubismResources(model, moc);
      throw new Error('WebGL 렌더링 컨텍스트를 열 수 없습니다.');
    }

    let program: WebGLProgram | null = null;
    const textures: WebGLTexture[] = [];

    try {
      program = createProgram(gl);
      const maxTextureSize = Math.max(
        1024,
        Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096
      );

      // Upload every referenced texture in strict index order (never shift textures[] indices)
      for (let i = 0; i < params.metadata.texturePaths.length; i++) {
        const texPath = params.metadata.texturePaths[i];
        const texBytes = params.files.get(texPath);
        if (!texBytes || texBytes.byteLength === 0) {
          throw new Error(`필수 텍스처 파일이 누락되었습니다: ${texPath}`);
        }
        const mime = texPath.toLowerCase().endsWith('.webp')
          ? 'image/webp'
          : texPath.toLowerCase().endsWith('.jpg') || texPath.toLowerCase().endsWith('.jpeg')
            ? 'image/jpeg'
            : 'image/png';

        const tex = gl.createTexture();
        if (!tex) {
          throw new Error(`WebGL 텍스처 버퍼 할당에 실패했습니다: ${texPath}`);
        }

        const prepared = await prepareGpuSafeTextureSource(texBytes, mime, texPath, maxTextureSize);
        try {
          while (gl.getError() !== gl.NO_ERROR) {
            // Clear stale errors before upload
          }
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, prepared.source);
          let glErr = gl.getError();

          // On GPU memory or texture size error, retry once at <=2048px downscale
          if (glErr !== gl.NO_ERROR) {
            const fallbackLimit = Math.min(2048, Math.max(1024, Math.floor(maxTextureSize / 2)));
            const retryPrepared = await prepareGpuSafeTextureSource(
              texBytes,
              mime,
              texPath,
              fallbackLimit
            );
            try {
              while (gl.getError() !== gl.NO_ERROR) {
                // Drain errors
              }
              gl.bindTexture(gl.TEXTURE_2D, tex);
              gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, retryPrepared.source);
              glErr = gl.getError();
            } finally {
              retryPrepared.cleanup();
            }
          }

          if (glErr !== gl.NO_ERROR) {
            gl.deleteTexture(tex);
            const reason =
              glErr === gl.OUT_OF_MEMORY
                ? 'GPU 메모리 부족'
                : `텍스처 크기 한도 ${maxTextureSize}px 초과 또는 WebGL 오류 0x${glErr.toString(16)}`;
            throw new Error(`텍스처 GPU 업로드 실패 · ${reason} · ${texPath}`);
          }

          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          textures.push(tex);
        } finally {
          prepared.cleanup();
        }
      }
    } catch (err) {
      for (const tex of textures) {
        gl.deleteTexture(tex);
      }
      if (program) gl.deleteProgram(program);
      releaseCubismResources(model, moc);
      throw err;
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
    renderer.physicsEnabled = params.physicsEnabled ?? true;
    renderer.topSafeInsetRatio =
      typeof params.topSafeInsetRatio === 'number' && Number.isFinite(params.topSafeInsetRatio)
        ? clampNumber(params.topSafeInsetRatio, 0, 0.42)
        : 0;
    renderer.sourceFiles = params.files;
    renderer.onRuntimeIssue = params.onRuntimeIssue;
    canvas.addEventListener('webglcontextlost', renderer.handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', renderer.handleContextRestored, false);

    if (params.viewerTransform) {
      renderer.viewerTransform = clampViewerTransform(params.viewerTransform);
    } else if (params.metadata.vtsMeta?.initialTransform) {
      renderer.viewerTransform = normalizeVtsInitialViewerTransform(
        params.metadata.vtsMeta.initialTransform
      );
    }

    // Parse physics (.physics3.json)
    if (params.metadata.physicsPath) {
      const physBytes = params.files.get(params.metadata.physicsPath);
      if (physBytes) {
        const parsedRig = parsePhysics3JsonBytes(physBytes);
        if (parsedRig) {
          renderer.physicsSolver = new Live2dPhysicsSolver(parsedRig);
        }
      }
    }

    // Parse pose (.pose3.json)
    if (params.metadata.posePath) {
      const poseBytes = params.files.get(params.metadata.posePath);
      if (poseBytes) {
        renderer.poseConfig = parsePose3Json(poseBytes);
        if (renderer.poseConfig) {
          renderer.poseGroupStates = renderer.poseConfig.groups.map((grp) => ({
            lastVisibleIndex: -1,
            lastOpacities: grp.map(() => -1),
          }));
        }
      }
    }

    // Parse expressions (.exp3.json) with UTF-8 BOM stripping, case-insensitive Blend, and FadeIn/Out
    const decoder = new TextDecoder('utf-8');
    for (const expr of params.metadata.expressions) {
      const raw = params.files.get(expr.file);
      if (!raw) continue;
      const parsedExpr = parseExp3JsonText(decoder.decode(raw), expr.name);
      if (parsedExpr) {
        renderer.expressionManager.registerExpression(parsedExpr);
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
        const json = JSON.parse(stripUtf8Bom(decoder.decode(raw))) as {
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
    renderer.initialized = true;
    if (typeof ResizeObserver !== 'undefined') {
      renderer.resizeObserver = new ResizeObserver(() => renderer.syncCanvasSize());
      renderer.resizeObserver.observe(params.container);
    }

    renderer.startLoop();
    return renderer;
  }

  private async recoverWebglContext(): Promise<void> {
    if (this.disposed) return;
    const gl = this.gl;
    try {
      const nextProgram = createProgram(gl);
      const nextPosBuf = gl.createBuffer();
      const nextUvBuf = gl.createBuffer();
      const nextIdxBuf = gl.createBuffer();
      if (!nextPosBuf || !nextUvBuf || !nextIdxBuf) {
        throw new Error('WebGL 버퍼 복구에 실패했습니다.');
      }

      const maxTextureSize = Math.max(
        1024,
        Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096
      );
      const nextTextures: WebGLTexture[] = [];
      for (const texPath of this.metadata.texturePaths) {
        const texBytes = this.sourceFiles.get(texPath);
        if (!texBytes || texBytes.byteLength === 0) continue;
        const mime = texPath.toLowerCase().endsWith('.webp')
          ? 'image/webp'
          : texPath.toLowerCase().endsWith('.jpg') || texPath.toLowerCase().endsWith('.jpeg')
            ? 'image/jpeg'
            : 'image/png';
        const tex = gl.createTexture();
        if (!tex) throw new Error('WebGL 텍스처 복구에 실패했습니다.');
        const prepared = await prepareGpuSafeTextureSource(texBytes, mime, texPath, maxTextureSize);
        try {
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, prepared.source);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          nextTextures.push(tex);
        } finally {
          prepared.cleanup();
        }
      }

      if (this.disposed) {
        for (const t of nextTextures) gl.deleteTexture(t);
        gl.deleteBuffer(nextPosBuf);
        gl.deleteBuffer(nextUvBuf);
        gl.deleteBuffer(nextIdxBuf);
        gl.deleteProgram(nextProgram);
        return;
      }

      this.program = nextProgram;
      this.posBuffer = nextPosBuf;
      this.uvBuffer = nextUvBuf;
      this.indexBuffer = nextIdxBuf;
      this.textures = nextTextures;
      this.aPosition = gl.getAttribLocation(nextProgram, 'aPosition');
      this.aUv = gl.getAttribLocation(nextProgram, 'aUv');
      this.uScale = gl.getUniformLocation(nextProgram, 'uScale');
      this.uOffset = gl.getUniformLocation(nextProgram, 'uOffset');
      this.uTexture = gl.getUniformLocation(nextProgram, 'uTexture');
      this.uOpacity = gl.getUniformLocation(nextProgram, 'uOpacity');
      this.uMaskMode = gl.getUniformLocation(nextProgram, 'uMaskMode');
      this.uMultiplyColor = gl.getUniformLocation(nextProgram, 'uMultiplyColor');
      this.uScreenColor = gl.getUniformLocation(nextProgram, 'uScreenColor');
      this.contextLost = false;
      this.syncCanvasSize();
      this.render();
      this.resume();
      this.onRuntimeIssue?.({ mode: 'ready' });
    } catch {
      this.onRuntimeIssue?.({
        mode: 'error',
        message: 'WebGL 그래픽 컨텍스트 복구에 실패했습니다. 아바타를 다시 선택해 주세요.',
      });
    }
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
      if (this.initialized && !this.contextLost) {
        this.render();
      }
    }
  }

  private setParamSafe(id: string, value: number, mode: 'set' | 'add' | 'mul' = 'set'): void {
    applySafeParamValue(this.model.parameters, this.paramIndexMap, id, value, mode);
  }

  private getParamValue(id: string): number {
    const idx = this.paramIndexMap.get(id);
    if (idx === undefined) return 0;
    const v = this.model.parameters.values[idx];
    return Number.isFinite(v) ? v : 0;
  }

  private setPartOpacitySafe(id: string, opacity: number): void {
    applySafePartOpacity(this.model.parts, this.partIndexMap, id, opacity);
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

  private updatePhysics(dtSec: number, pinnedParams?: Set<string>): void {
    if (!this.physicsEnabled || !this.physicsSolver || dtSec <= 0) return;

    // Preserve exact values of parameters explicitly pinned by active toggles/overrides
    let savedPinned: Array<{ idx: number; val: number }> | null = null;
    if (pinnedParams && pinnedParams.size > 0) {
      savedPinned = [];
      for (const paramId of pinnedParams) {
        const idx = this.paramIndexMap.get(paramId);
        if (idx !== undefined) {
          savedPinned.push({ idx, val: this.model.parameters.values[idx] });
        }
      }
    }

    this.physicsSolver.evaluate(this.model.parameters, this.paramIndexMap, dtSec);

    if (savedPinned) {
      for (const item of savedPinned) {
        this.model.parameters.values[item.idx] = item.val;
      }
    }
  }

  private updatePose(dtSec: number): void {
    if (!this.poseConfig || !this.model.parts) return;
    stepCubismPoseGroups({
      poseConfig: this.poseConfig,
      parts: this.model.parts,
      partIndexMap: this.partIndexMap,
      groupStates: this.poseGroupStates,
      dtSec,
    });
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
      const dtSec = Math.max(0.004, Math.min(0.05, (now - this.lastPhysicsAt) * 0.001));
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
    if (this.model.parts && this.defaultPartOpacities && !this.poseConfig) {
      for (let i = 0; i < this.model.parts.count; i++) {
        this.model.parts.opacities[i] = this.defaultPartOpacities[i];
      }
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

    // Active mood expression + user quick-action expression toggles with exact Cubism weight convergence
    const pinnedParams = this.expressionManager.stepAndApply(params, this.paramIndexMap, dtSec);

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
      pinnedParams.add(paramId);
    }

    // Physics (.physics3.json) & Pose (.pose3.json)
    this.updatePhysics(dtSec, pinnedParams);
    this.updatePose(dtSec);

    // Final finiteness guard before Cubism core update so NaN/Infinity never corrupts mesh vertices
    for (let i = 0; i < params.count; i++) {
      if (!Number.isFinite(params.values[i])) {
        const def = params.defaultValues[i];
        params.values[i] = Number.isFinite(def) ? def : 0;
      }
    }
    if (this.model.parts && this.defaultPartOpacities) {
      for (let i = 0; i < this.model.parts.count; i++) {
        if (!Number.isFinite(this.model.parts.opacities[i])) {
          this.model.parts.opacities[i] = this.defaultPartOpacities[i] ?? 1;
        }
      }
    }

    this.model.update();
  }

  private drawMesh(drawableIndex: number, maskMode: boolean): boolean {
    const gl = this.gl;
    const drawables = this.model.drawables;
    const positions = drawables.vertexPositions[drawableIndex];
    const uvs = drawables.vertexUvs[drawableIndex];
    const indices = drawables.indices[drawableIndex];
    const texIndex = drawables.textureIndices[drawableIndex];
    const texture = this.textures[texIndex];
    if (!positions || !uvs || !indices || !texture || indices.length === 0) return false;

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
    return true;
  }

  private probeFramebufferHasVisiblePixels(): boolean {
    const gl = this.gl;
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (w < 8 || h < 8) return true;
    try {
      const sampleSize = Math.min(32, Math.floor(Math.min(w, h) / 4));
      if (sampleSize < 4) return true;
      const buf = new Uint8Array(sampleSize * sampleSize * 4);
      const points: Array<[number, number]> = [
        [0.5, 0.5],
        [0.5, 0.35],
        [0.5, 0.65],
        [0.32, 0.5],
        [0.68, 0.5],
      ];
      for (const [fx, fy] of points) {
        const x = Math.max(0, Math.min(w - sampleSize, Math.floor(w * fx - sampleSize * 0.5)));
        const y = Math.max(0, Math.min(h - sampleSize, Math.floor(h * fy - sampleSize * 0.5)));
        gl.readPixels(x, y, sampleSize, sampleSize, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        for (let i = 3; i < buf.length; i += 4) {
          if (buf[i] > 2) return true;
        }
      }
      return false;
    } catch {
      return true;
    }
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
    if (this.disposed || this.contextLost) return;
    const gl = this.gl;
    const drawables = this.model.drawables;

    // Guard against abnormal all-invisible frames or all-zero PartOpacity during regular touch/motion playback
    const hasExplicitUserOverrides =
      this.expressionManager.hasActiveQuickExpressions() || this.quickParameterOverrides.size > 0;
    const invisibleCheck = detectAndRecoverAbnormalInvisibleFrame({
      drawables,
      parts: this.model.parts,
      defaultPartOpacities: this.defaultPartOpacities,
      hasExplicitUserOverrides,
      hadVisibleFramePreviously: this.lastKnownVisibleDrawableCount > 0,
    });
    if (invisibleCheck.abnormal) {
      this.activeMotion = null;
      this.poseGroupStates = this.poseConfig
        ? this.poseConfig.groups.map((grp) => ({
            lastVisibleIndex: -1,
            lastOpacities: grp.map(() => -1),
          }))
        : [];
      for (let i = 0; i < this.model.parameters.count; i++) {
        if (!Number.isFinite(this.model.parameters.values[i])) {
          this.model.parameters.values[i] = Number.isFinite(this.model.parameters.defaultValues[i])
            ? this.model.parameters.defaultValues[i]
            : 0;
        }
      }
      this.model.update();
      const recoveredBounds = computeModelVertexBounds(drawables);
      if (recoveredBounds) {
        this.calibratedModelBounds = recoveredBounds;
        this.viewerTransform = { scale: 1, offsetX: 0, offsetY: 0 };
      }
    }

    gl.clearColor(0, 0, 0, 0);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.useProgram(this.program);

    // First-frame actual vertex bounding box auto-recalibration when off-screen or abnormally scaled
    if (!this.firstFrameCalibrated && this.canvas.width > 1 && this.canvas.height > 1) {
      this.firstFrameCalibrated = true;
      const bounds = computeModelVertexBounds(drawables);
      const calibration = evaluateLive2dFramingCalibration({
        canvasInfo: this.model.canvasinfo,
        bounds,
        viewportWidth: this.canvas.width,
        viewportHeight: this.canvas.height,
        viewerTransform: this.viewerTransform,
        topSafeInsetRatio: this.topSafeInsetRatio,
      });
      if (calibration.needsRecalibration && bounds) {
        this.calibratedModelBounds = bounds;
        this.viewerTransform = { scale: 1, offsetX: 0, offsetY: 0 };
      }
    }

    const proj = computeLive2dProjection({
      canvasInfo: this.model.canvasinfo,
      viewportWidth: this.canvas.width,
      viewportHeight: this.canvas.height,
      viewerTransform: this.viewerTransform,
      topSafeInsetRatio: this.topSafeInsetRatio,
      modelBounds: this.calibratedModelBounds,
    });
    this.lastProjection = proj;
    gl.uniform2f(this.uScale, proj.scaleX, proj.scaleY);
    gl.uniform2f(this.uOffset, proj.offsetX, proj.offsetY);

    // Cubism 5 R5 compatibility: drawables.renderOrders ?? model.getRenderOrders?.()
    const renderOrders = resolveCubismRenderOrders(this.model);
    const sorted = Array.from({ length: drawables.count }, (_, idx) => idx);
    sorted.sort((a, b) => renderOrders[a] - renderOrders[b]);

    gl.enable(gl.BLEND);
    let drawnMeshCount = 0;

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

      if (this.drawMesh(idx, false)) {
        drawnMeshCount += 1;
      }
    }

    gl.disable(gl.STENCIL_TEST);

    if (drawnMeshCount > 0) {
      this.lastKnownVisibleDrawableCount = drawnMeshCount;
    }

    // One-shot blank-frame verification so silent empty stages always surface a concrete diagnostic banner
    if (!this.firstFrameBlankChecked && this.canvas.width > 8 && this.canvas.height > 8) {
      this.firstFrameBlankChecked = true;
      if (drawnMeshCount === 0) {
        this.onRuntimeIssue?.({
          mode: 'error',
          message:
            '빈 프레임 감지 · 표시 가능한 메시 또는 매칭 텍스처가 없습니다. 텍스처 경로와 원본 ZIP 구성을 확인해 주세요.',
        });
      } else if (!this.probeFramebufferHasVisiblePixels()) {
        this.onRuntimeIssue?.({
          mode: 'error',
          message:
            '빈 화면 감지 · 모델은 로드되었으나 텍스처가 투명하거나 화면 밖에 있습니다. 원본 ZIP을 다시 가져오거나 초기 구도 복귀를 눌러 주세요.',
        });
      }
    }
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
    const binding = this.moodBindings[normalized] ?? (normalized === 'neutral' ? this.moodBindings.neutral : undefined);
    this.expressionManager.setMoodExpression(binding?.expressionName ?? null);
    if (binding?.motionGroup) {
      const paths = motionGroups[binding.motionGroup];
      const idx = binding.motionIndex ?? 0;
      const targetPath = paths?.[idx] ?? paths?.[0];
      if (targetPath) {
        this.enqueueMotion(targetPath, 'transition', false);
      }
    }
  }

  updateMoodBindings(
    moodBindings: Record<string, Live2dMoodBinding>,
    motionGroups: Record<string, string[]>
  ): void {
    this.moodBindings = { ...moodBindings };
    this.setMood(this.currentMood, motionGroups);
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

  setPhysicsEnabled(enabled: boolean): void {
    this.physicsEnabled = enabled;
    if (!enabled) {
      this.physicsSolver?.reset();
    } else {
      this.lastPhysicsAt = performance.now();
    }
  }

  setViewerTransform(transform: AvatarViewerTransform): void {
    const safeTransform = clampViewerTransform(transform);
    if (
      Number.isFinite(safeTransform.scale) &&
      Number.isFinite(safeTransform.offsetX) &&
      Number.isFinite(safeTransform.offsetY)
    ) {
      this.viewerTransform = safeTransform;
    }
  }

  setTopSafeInsetRatio(ratio: number): void {
    this.topSafeInsetRatio = Number.isFinite(ratio) ? clampNumber(ratio, 0, 0.42) : 0;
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
    const affectedParams = this.expressionManager.setQuickExpression(expressionName, active);
    // Clear conflicting manual parameter overrides on parameters targeted by a newly enabled expression
    for (const pid of affectedParams) {
      this.quickParameterOverrides.delete(pid);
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

  toggleQuickActionParameter(parameterId: string, active: boolean): void {
    if (!parameterId) return;
    if (!active) {
      this.quickParameterOverrides.delete(parameterId);
      return;
    }
    const idx = this.paramIndexMap.get(parameterId);
    if (idx === undefined) {
      this.quickParameterOverrides.set(parameterId, 1);
      return;
    }
    const min = this.model.parameters.minimumValues[idx];
    const max = this.model.parameters.maximumValues[idx];
    const def = this.model.parameters.defaultValues[idx];
    // Toggle strictly toward the opposite extreme (0.0 or max) so default=1 parameters cleanly reach 0.0
    const target = Math.abs(def - max) <= Math.abs(def - min) ? min : max;
    this.quickParameterOverrides.set(parameterId, target);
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
    this.lastPhysicsAt = performance.now();
    this.startLoop();
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored, false);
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
