const AIR_RESISTANCE = 5.0;
const MAXIMUM_WEIGHT = 100.0;
const MOVEMENT_THRESHOLD = 0.001;
const MAX_FRAME_DELTA_SEC = 0.05;
const DEFAULT_FIXED_FPS = 60.0;
const MAX_SUBSTEPS_PER_FRAME = 6;

export interface PhysicsParameterStore {
  count: number;
  ids: string[];
  minimumValues: Float32Array;
  maximumValues: Float32Array;
  defaultValues: Float32Array;
  values: Float32Array;
}

export interface PhysicsParticleState {
  initialX: number;
  initialY: number;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  lastGravityX: number;
  lastGravityY: number;
  vx: number;
  vy: number;
  mobility: number;
  delay: number;
  acceleration: number;
  radius: number;
}

export interface PhysicsInputEntry {
  paramId: string;
  weight: number;
  type: 'X' | 'Y' | 'Angle';
  reflect: boolean;
}

export interface PhysicsOutputEntry {
  paramId: string;
  vertexIndex: number;
  scale: number;
  weight: number;
  type: 'X' | 'Y' | 'Angle';
  reflect: boolean;
}

export interface PhysicsSubRigSetting {
  id: string;
  inputs: PhysicsInputEntry[];
  outputs: PhysicsOutputEntry[];
  particles: PhysicsParticleState[];
  posMin: number;
  posMax: number;
  posDefault: number;
  angleMin: number;
  angleMax: number;
  angleDefault: number;
  currentOutputs: number[];
  previousOutputs: number[];
}

export interface ParsedPhysicsRig {
  gravityX: number;
  gravityY: number;
  windX: number;
  windY: number;
  fps: number;
  settings: PhysicsSubRigSetting[];
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function degreesToRadian(degrees: number): number {
  return (degrees / 180.0) * Math.PI;
}

function normalizeVec2(x: number, y: number, fallbackX: number, fallbackY: number): { x: number; y: number } {
  const len = Math.hypot(x, y);
  if (!Number.isFinite(len) || len < 1e-6) {
    return { x: fallbackX, y: fallbackY };
  }
  return { x: x / len, y: y / len };
}

/**
 * Signed angle in radians from vector `from` to vector `to`, strictly wrapped to [-PI, +PI].
 * Matches Live2D CubismMath.directionToRadian.
 */
export function directionToRadian(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number
): number {
  const q1 = Math.atan2(toY, toX);
  const q2 = Math.atan2(fromY, fromX);
  let ret = q1 - q2;
  while (ret < -Math.PI) ret += Math.PI * 2.0;
  while (ret > Math.PI) ret -= Math.PI * 2.0;
  return Number.isFinite(ret) ? ret : 0;
}

/**
 * Official CubismPhysics normalizeParameterValue implementation.
 */
export function normalizePhysicsParameterValue(
  value: number,
  parameterMinimum: number,
  parameterMaximum: number,
  normalizedMinimum: number,
  normalizedMaximum: number,
  normalizedDefault: number,
  isInverted: boolean
): number {
  const maxValue = Math.max(parameterMaximum, parameterMinimum);
  const minValue = Math.min(parameterMaximum, parameterMinimum);
  const clampedValue = clamp(value, minValue, maxValue);

  const minNorm = Math.min(normalizedMinimum, normalizedMaximum);
  const maxNorm = Math.max(normalizedMinimum, normalizedMaximum);
  const middleNorm = normalizedDefault;
  const middleValue = minValue + Math.abs(maxValue - minValue) * 0.5;
  const paramValue = clampedValue - middleValue;

  let result = middleNorm;
  if (paramValue > 0) {
    const pLen = maxValue - middleValue;
    if (pLen !== 0) {
      result = paramValue * ((maxNorm - middleNorm) / pLen) + middleNorm;
    }
  } else if (paramValue < 0) {
    const pLen = minValue - middleValue;
    if (pLen !== 0) {
      result = paramValue * ((minNorm - middleNorm) / pLen) + middleNorm;
    }
  }

  const signed = isInverted ? result : -result;
  if (!Number.isFinite(signed) || signed === 0) return 0;
  return signed;
}

/**
 * Computes resting downward unit vector in internal Cubism pendulum space.
 * In Cubism physics3.json, EffectiveForces.Gravity is typically (0, -1) (model space down),
 * while pendulum vertex coordinates grow along +Y downward, so baseDown = normalize(-gravity).
 */
function resolvePendulumDownDirection(gravityX: number, gravityY: number): { x: number; y: number } {
  return normalizeVec2(-gravityX, -gravityY, 0, 1);
}

function rotateDownDirection(
  baseDownX: number,
  baseDownY: number,
  angleRadians: number
): { x: number; y: number } {
  const sinA = Math.sin(angleRadians);
  const cosA = Math.cos(angleRadians);
  // For standard baseDown=(0, 1), yields (sin(angle), cos(angle)) == CubismMath.radianToDirection(angle)
  const rx = baseDownX * cosA + baseDownY * sinA;
  const ry = -baseDownX * sinA + baseDownY * cosA;
  return normalizeVec2(rx, ry, baseDownX, baseDownY);
}

interface RawPhysics3Json {
  Meta?: {
    Fps?: number;
    EffectiveForces?: {
      Gravity?: { X?: number; Y?: number };
      Wind?: { X?: number; Y?: number };
    };
  };
  PhysicsSettings?: Array<{
    Id?: string;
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
}

export function parsePhysics3JsonBytes(rawBytes: Uint8Array): ParsedPhysicsRig | null {
  try {
    const rawText = new TextDecoder('utf-8').decode(rawBytes).replace(/^\uFEFF/, '');
    return parsePhysics3JsonText(rawText);
  } catch {
    return null;
  }
}

export function parsePhysics3JsonText(rawText: string): ParsedPhysicsRig | null {
  try {
    const json = JSON.parse(rawText.replace(/^\uFEFF/, '')) as RawPhysics3Json;
    const gravityX = finiteOr(json.Meta?.EffectiveForces?.Gravity?.X, 0);
    const gravityY = finiteOr(json.Meta?.EffectiveForces?.Gravity?.Y, -1);
    const windX = finiteOr(json.Meta?.EffectiveForces?.Wind?.X, 0);
    const windY = finiteOr(json.Meta?.EffectiveForces?.Wind?.Y, 0);
    const rawFps = finiteOr(json.Meta?.Fps, 0);
    const fps = rawFps > 0 ? clamp(rawFps, 15, 120) : DEFAULT_FIXED_FPS;

    const baseDown = resolvePendulumDownDirection(gravityX, gravityY);
    const settings: PhysicsSubRigSetting[] = [];

    for (let sIdx = 0; sIdx < (json.PhysicsSettings ?? []).length; sIdx++) {
      const rawSetting = json.PhysicsSettings![sIdx];
      const rawVerts = rawSetting.Vertices ?? [];
      if (rawVerts.length < 2) continue;

      const particles: PhysicsParticleState[] = [];
      for (let i = 0; i < rawVerts.length; i++) {
        const v = rawVerts[i];
        const rawPosX = finiteOr(v.Position?.X, 0);
        const rawPosY = finiteOr(v.Position?.Y, 0);
        const rawRadius = finiteOr(v.Radius, 0);
        let initX = 0;
        let initY = 0;
        let radius = rawRadius;

        if (i > 0) {
          const prev = particles[i - 1];
          const prevRaw = rawVerts[i - 1];
          const prevRawX = finiteOr(prevRaw.Position?.X, 0);
          const prevRawY = finiteOr(prevRaw.Position?.Y, 0);
          if (radius <= 1e-4) {
            radius = Math.max(0.1, Math.hypot(rawPosX - prevRawX, rawPosY - prevRawY));
          }
          // Hang strictly along resting baseDown direction (standard: +Y) so resting displacement is 0
          initX = prev.initialX + baseDown.x * radius;
          initY = prev.initialY + baseDown.y * radius;
        } else {
          radius = Math.max(0, rawRadius);
        }

        particles.push({
          initialX: initX,
          initialY: initY,
          x: initX,
          y: initY,
          lastX: initX,
          lastY: initY,
          lastGravityX: baseDown.x,
          lastGravityY: baseDown.y,
          vx: 0,
          vy: 0,
          mobility: clamp(finiteOr(v.Mobility, 1), 0, 1),
          delay: clamp(finiteOr(v.Delay, 1), 0.01, 2),
          acceleration: clamp(finiteOr(v.Acceleration, 1), 0, 10),
          radius,
        });
      }

      const inputs: PhysicsInputEntry[] = [];
      for (const inp of rawSetting.Input ?? []) {
        if (!inp.Source?.Id) continue;
        const type = inp.Type === 'Y' ? 'Y' : inp.Type === 'Angle' ? 'Angle' : 'X';
        inputs.push({
          paramId: inp.Source.Id,
          weight: clamp(finiteOr(inp.Weight, 100), 0, 100),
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
          vertexIndex: Math.floor(finiteOr(out.VertexIndex, 1)),
          scale: finiteOr(out.Scale, 1),
          weight: clamp(finiteOr(out.Weight, 100), 0, 100),
          type,
          reflect: Boolean(out.Reflect),
        });
      }

      if (inputs.length === 0 || outputs.length === 0) continue;

      settings.push({
        id: typeof rawSetting.Id === 'string' && rawSetting.Id ? rawSetting.Id : `PhysicsSetting${sIdx + 1}`,
        inputs,
        outputs,
        particles,
        posMin: finiteOr(rawSetting.Normalization?.Position?.Minimum, -10),
        posMax: finiteOr(rawSetting.Normalization?.Position?.Maximum, 10),
        posDefault: finiteOr(rawSetting.Normalization?.Position?.Default, 0),
        angleMin: finiteOr(rawSetting.Normalization?.Angle?.Minimum, -10),
        angleMax: finiteOr(rawSetting.Normalization?.Angle?.Maximum, 10),
        angleDefault: finiteOr(rawSetting.Normalization?.Angle?.Default, 0),
        currentOutputs: Array.from({ length: outputs.length }, () => 0),
        previousOutputs: Array.from({ length: outputs.length }, () => 0),
      });
    }

    if (settings.length === 0) return null;

    return {
      gravityX,
      gravityY,
      windX,
      windY,
      fps,
      settings,
    };
  } catch {
    return null;
  }
}

export class Live2dPhysicsSolver {
  readonly rig: ParsedPhysicsRig;
  private remainTimeSec = 0;
  private parameterCaches: Float32Array | null = null;
  private parameterInputCaches: Float32Array | null = null;

  constructor(rig: ParsedPhysicsRig) {
    this.rig = rig;
    this.reset();
  }

  /**
   * Resets all pendulum chains back to their exact resting hanging posture (zero velocity, zero output).
   */
  reset(): void {
    this.remainTimeSec = 0;
    this.parameterCaches = null;
    this.parameterInputCaches = null;
    const baseDown = resolvePendulumDownDirection(this.rig.gravityX, this.rig.gravityY);
    for (const setting of this.rig.settings) {
      for (const p of setting.particles) {
        p.x = p.initialX;
        p.y = p.initialY;
        p.lastX = p.initialX;
        p.lastY = p.initialY;
        p.lastGravityX = baseDown.x;
        p.lastGravityY = baseDown.y;
        p.vx = 0;
        p.vy = 0;
      }
      setting.currentOutputs.fill(0);
      setting.previousOutputs.fill(0);
    }
  }

  private applyOutputValue(
    values: Float32Array,
    minValues: Float32Array,
    maxValues: Float32Array,
    paramIdx: number,
    rawOutputValue: number,
    out: PhysicsOutputEntry
  ): void {
    const rawScaled = rawOutputValue * out.scale;
    if (!Number.isFinite(rawScaled)) return;
    const min = minValues[paramIdx];
    const max = maxValues[paramIdx];
    const clamped = clamp(rawScaled, min, max);
    const weight = clamp(out.weight / MAXIMUM_WEIGHT, 0, 1);
    if (weight >= 1.0) {
      values[paramIdx] = clamped;
    } else if (weight > 0) {
      values[paramIdx] = clamp(values[paramIdx] * (1.0 - weight) + clamped * weight, min, max);
    }
  }

  private stepParticles(
    setting: PhysicsSubRigSetting,
    totalTransX: number,
    totalTransY: number,
    totalAngleDeg: number,
    stepDtSec: number,
    baseDownX: number,
    baseDownY: number
  ): void {
    const particles = setting.particles;
    particles[0].lastX = particles[0].x;
    particles[0].lastY = particles[0].y;
    particles[0].x = totalTransX;
    particles[0].y = totalTransY;

    const totalRad = degreesToRadian(totalAngleDeg);
    const currentGravity = rotateDownDirection(baseDownX, baseDownY, totalRad);
    const thresholdValue = MOVEMENT_THRESHOLD * Math.max(1, Math.abs(setting.posMax));
    // Wind in pendulum coordinates (Y flipped to match pendulum +Y downward axis)
    const windX = this.rig.windX;
    const windY = -this.rig.windY;

    for (let i = 1; i < particles.length; i++) {
      const prev = particles[i - 1];
      const cur = particles[i];

      const forceX = currentGravity.x * cur.acceleration + windX;
      const forceY = currentGravity.y * cur.acceleration + windY;

      cur.lastX = cur.x;
      cur.lastY = cur.y;

      const delay = cur.delay * stepDtSec * 30.0;
      let dirX = cur.x - prev.x;
      let dirY = cur.y - prev.y;

      const deltaRad =
        directionToRadian(cur.lastGravityX, cur.lastGravityY, currentGravity.x, currentGravity.y) /
        AIR_RESISTANCE;
      const cosR = Math.cos(deltaRad);
      const sinR = Math.sin(deltaRad);
      const rotDirX = cosR * dirX - sinR * dirY;
      const rotDirY = sinR * dirX + cosR * dirY;

      let nextX = prev.x + rotDirX + cur.vx * delay + forceX * delay * delay;
      let nextY = prev.y + rotDirY + cur.vy * delay + forceY * delay * delay;

      const segDir = normalizeVec2(nextX - prev.x, nextY - prev.y, currentGravity.x, currentGravity.y);
      nextX = prev.x + segDir.x * cur.radius;
      nextY = prev.y + segDir.y * cur.radius;

      if (Math.abs(nextX) < thresholdValue && Math.abs(totalTransX) < thresholdValue && Math.abs(windX) < 1e-6) {
        nextX = 0;
      }

      if (Number.isFinite(nextX) && Number.isFinite(nextY)) {
        cur.x = nextX;
        cur.y = nextY;
      } else {
        cur.x = cur.initialX;
        cur.y = cur.initialY;
        cur.vx = 0;
        cur.vy = 0;
      }

      if (delay > 1e-6) {
        const vx = ((cur.x - cur.lastX) / delay) * cur.mobility;
        const vy = ((cur.y - cur.lastY) / delay) * cur.mobility;
        cur.vx = Number.isFinite(vx) ? clamp(vx, -500, 500) : 0;
        cur.vy = Number.isFinite(vy) ? clamp(vy, -500, 500) : 0;
      } else {
        cur.vx = 0;
        cur.vy = 0;
      }

      cur.lastGravityX = currentGravity.x;
      cur.lastGravityY = currentGravity.y;
    }
  }

  /**
   * Advances physics with fixed timestep sub-stepping (clamped deltaTime <= 0.05s)
   * and writes interpolated outputs into `params.values`.
   */
  evaluate(
    params: PhysicsParameterStore,
    paramIndexMap: Map<string, number>,
    deltaTimeSeconds: number
  ): void {
    if (!Number.isFinite(deltaTimeSeconds) || deltaTimeSeconds <= 0) return;

    const clampedDt = Math.min(MAX_FRAME_DELTA_SEC, Math.max(0.0001, deltaTimeSeconds));
    const fixedStepSec = 1.0 / clamp(this.rig.fps, 15, 120);

    if (!this.parameterCaches || this.parameterCaches.length < params.count) {
      this.parameterCaches = new Float32Array(params.count);
    }
    if (!this.parameterInputCaches || this.parameterInputCaches.length < params.count) {
      this.parameterInputCaches = new Float32Array(params.count);
      for (let i = 0; i < params.count; i++) {
        this.parameterInputCaches[i] = params.values[i];
      }
    }

    this.remainTimeSec += clampedDt;
    if (this.remainTimeSec > MAX_FRAME_DELTA_SEC * 2) {
      this.remainTimeSec = fixedStepSec;
    }

    const baseDown = resolvePendulumDownDirection(this.rig.gravityX, this.rig.gravityY);
    let steps = 0;

    while (this.remainTimeSec >= fixedStepSec && steps < MAX_SUBSTEPS_PER_FRAME) {
      steps += 1;

      // Save previous outputs before advancing
      for (const setting of this.rig.settings) {
        for (let o = 0; o < setting.outputs.length; o++) {
          setting.previousOutputs[o] = setting.currentOutputs[o];
        }
      }

      // Linearly interpolate inputs toward current frame parameter values
      const inputWeight = clamp(fixedStepSec / this.remainTimeSec, 0, 1);
      for (let j = 0; j < params.count; j++) {
        const interpolated =
          this.parameterInputCaches[j] * (1.0 - inputWeight) + params.values[j] * inputWeight;
        this.parameterCaches[j] = interpolated;
        this.parameterInputCaches[j] = interpolated;
      }

      for (const setting of this.rig.settings) {
        let totalTransX = 0;
        let totalTransY = 0;
        let totalAngle = 0;

        for (const inp of setting.inputs) {
          const pIdx = paramIndexMap.get(inp.paramId);
          if (pIdx === undefined) continue;
          const weight = inp.weight / MAXIMUM_WEIGHT;
          const rawVal = this.parameterCaches[pIdx];
          const minVal = params.minimumValues[pIdx];
          const maxVal = params.maximumValues[pIdx];

          if (inp.type === 'X') {
            totalTransX +=
              normalizePhysicsParameterValue(
                rawVal,
                minVal,
                maxVal,
                setting.posMin,
                setting.posMax,
                setting.posDefault,
                inp.reflect
              ) * weight;
          } else if (inp.type === 'Y') {
            totalTransY +=
              normalizePhysicsParameterValue(
                rawVal,
                minVal,
                maxVal,
                setting.posMin,
                setting.posMax,
                setting.posDefault,
                inp.reflect
              ) * weight;
          } else {
            totalAngle +=
              normalizePhysicsParameterValue(
                rawVal,
                minVal,
                maxVal,
                setting.angleMin,
                setting.angleMax,
                setting.angleDefault,
                inp.reflect
              ) * weight;
          }
        }

        // Rotate totalTranslation by -totalAngle (matching CubismPhysics.evaluate)
        const negRad = degreesToRadian(-totalAngle);
        const cosA = Math.cos(negRad);
        const sinA = Math.sin(negRad);
        const rotTransX = totalTransX * cosA - totalTransY * sinA;
        const rotTransY = totalTransX * sinA + totalTransY * cosA;

        this.stepParticles(
          setting,
          rotTransX,
          rotTransY,
          totalAngle,
          fixedStepSec,
          baseDown.x,
          baseDown.y
        );

        // Compute outputs for this sub-step
        for (let o = 0; o < setting.outputs.length; o++) {
          const out = setting.outputs[o];
          const vIdx = out.vertexIndex;
          if (vIdx < 1 || vIdx >= setting.particles.length) {
            setting.currentOutputs[o] = 0;
            continue;
          }

          const parent = setting.particles[vIdx - 1];
          const child = setting.particles[vIdx];
          const transX = child.x - parent.x;
          const transY = child.y - parent.y;

          let outputValue = 0;
          if (out.type === 'Angle') {
            let parentDirX: number;
            let parentDirY: number;
            if (vIdx >= 2) {
              const grandParent = setting.particles[vIdx - 2];
              parentDirX = parent.x - grandParent.x;
              parentDirY = parent.y - grandParent.y;
            } else {
              parentDirX = baseDown.x;
              parentDirY = baseDown.y;
            }
            outputValue = directionToRadian(parentDirX, parentDirY, transX, transY);
          } else if (out.type === 'X') {
            outputValue = transX - (child.initialX - parent.initialX);
          } else {
            outputValue = transY - (child.initialY - parent.initialY);
          }

          if (out.reflect) {
            outputValue = -outputValue;
          }
          if (!Number.isFinite(outputValue)) {
            outputValue = 0;
          }

          setting.currentOutputs[o] = outputValue;

          // Propagate into parameterCaches for downstream PhysicsSettings in the same frame
          const dstIdx = paramIndexMap.get(out.paramId);
          if (dstIdx !== undefined) {
            this.applyOutputValue(
              this.parameterCaches,
              params.minimumValues,
              params.maximumValues,
              dstIdx,
              outputValue,
              out
            );
          }
        }
      }

      this.remainTimeSec -= fixedStepSec;
    }

    // Interpolate between previous and current sub-step outputs for smooth frame rendering
    const alpha = clamp(this.remainTimeSec / fixedStepSec, 0, 1);
    for (const setting of this.rig.settings) {
      for (let o = 0; o < setting.outputs.length; o++) {
        const out = setting.outputs[o];
        const dstIdx = paramIndexMap.get(out.paramId);
        if (dstIdx === undefined) continue;
        const blended =
          setting.previousOutputs[o] * (1.0 - alpha) + setting.currentOutputs[o] * alpha;
        this.applyOutputValue(
          params.values,
          params.minimumValues,
          params.maximumValues,
          dstIdx,
          blended,
          out
        );
      }
    }
  }
}
