import type { LipSyncVisemeWeights } from '../avatars/avatarAdapter.ts';

export interface LipSyncFrame extends LipSyncVisemeWeights {
  isPause: boolean;
}

export const SILENT_LIP_SYNC_FRAME: LipSyncFrame = {
  level: 0,
  aa: 0,
  ih: 0,
  ou: 0,
  isPause: true,
};

const HARD_PAUSE_RE = /[.!?。！？…\n\r]/;
const SOFT_PAUSE_RE = /[,;:·~\-—–'"()[\]{}]/;
const WHITESPACE_RE = /\s/;

// Hangul medial vowel (Jungseong 0..20) viseme classification
// 0:ㅏ 1:ㅐ 2:ㅑ 3:ㅒ 4:ㅓ 5:ㅔ 6:ㅕ 7:ㅖ 8:ㅗ 9:ㅘ 10:ㅙ 11:ㅚ 12:ㅛ 13:ㅜ 14:ㅝ 15:ㅞ 16:ㅟ 17:ㅠ 18:ㅡ 19:ㅢ 20:ㅣ
const HANGUL_AA_VOWELS = new Set([0, 1, 2, 3, 4, 6, 9, 10]);
const HANGUL_OU_VOWELS = new Set([8, 12, 13, 14, 15, 16, 17]);
const HANGUL_IH_VOWELS = new Set([5, 7, 11, 18, 19, 20]);

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function round3(value: number): number {
  return Number(clamp01(value).toFixed(3));
}

export function analyzeSpeechCharViseme(char: string, cursorIndex = 0, phaseSec = 0): LipSyncFrame {
  if (!char) {
    return { ...SILENT_LIP_SYNC_FRAME };
  }
  if (HARD_PAUSE_RE.test(char)) {
    return { level: 0.04, aa: 0.02, ih: 0.02, ou: 0.01, isPause: true };
  }
  if (SOFT_PAUSE_RE.test(char)) {
    return { level: 0.09, aa: 0.05, ih: 0.04, ou: 0.03, isPause: true };
  }
  if (WHITESPACE_RE.test(char)) {
    return { level: 0.11, aa: 0.06, ih: 0.04, ou: 0.04, isPause: true };
  }

  const code = char.charCodeAt(0);
  const cadence = 0.84 + 0.16 * Math.sin(cursorIndex * 1.35 + phaseSec * 8.5 + (code % 5) * 0.6);

  // Hangul syllable (가..힣)
  if (code >= 0xac00 && code <= 0xd7a3) {
    const syllableIndex = code - 0xac00;
    const medial = Math.floor((syllableIndex % 588) / 28);
    const hasBatchim = syllableIndex % 28 !== 0;
    const batchimDamp = hasBatchim ? 0.9 : 1.0;

    if (HANGUL_AA_VOWELS.has(medial)) {
      const level = round3(0.78 * cadence * batchimDamp);
      return {
        level,
        aa: round3(level * 0.95),
        ih: round3(level * 0.16),
        ou: round3(level * 0.14),
        isPause: false,
      };
    }
    if (HANGUL_OU_VOWELS.has(medial)) {
      const level = round3(0.66 * cadence * batchimDamp);
      return {
        level,
        aa: round3(level * 0.2),
        ih: round3(level * 0.1),
        ou: round3(level * 0.92),
        isPause: false,
      };
    }
    if (HANGUL_IH_VOWELS.has(medial)) {
      const level = round3(0.54 * cadence * batchimDamp);
      return {
        level,
        aa: round3(level * 0.18),
        ih: round3(level * 0.88),
        ou: round3(level * 0.12),
        isPause: false,
      };
    }
  }

  // English letters (vowels & consonants)
  const lower = char.toLowerCase();
  if (lower === 'a') {
    const level = round3(0.8 * cadence);
    return { level, aa: round3(level * 0.94), ih: round3(level * 0.14), ou: round3(level * 0.12), isPause: false };
  }
  if (lower === 'o' || lower === 'u') {
    const level = round3(0.68 * cadence);
    return { level, aa: round3(level * 0.2), ih: round3(level * 0.1), ou: round3(level * 0.92), isPause: false };
  }
  if (lower === 'e' || lower === 'i' || lower === 'y') {
    const level = round3(0.56 * cadence);
    return { level, aa: round3(level * 0.22), ih: round3(level * 0.88), ou: round3(level * 0.1), isPause: false };
  }
  if (lower >= 'a' && lower <= 'z') {
    const level = round3(0.38 * cadence);
    return { level, aa: round3(level * 0.45), ih: round3(level * 0.4), ou: round3(level * 0.28), isPause: false };
  }

  // Digits or other readable characters
  const level = round3(0.52 * cadence);
  return { level, aa: round3(level * 0.65), ih: round3(level * 0.35), ou: round3(level * 0.35), isPause: false };
}

export function evaluateSpeechLipSyncCurve(
  text: string,
  typedLength: number,
  speaking: boolean,
  phaseSec = 0
): LipSyncFrame {
  if (!speaking) {
    return { ...SILENT_LIP_SYNC_FRAME };
  }
  if (!text || typedLength <= 0) {
    return { ...SILENT_LIP_SYNC_FRAME };
  }

  const clampedIdx = Math.max(0, Math.min(text.length - 1, Math.floor(typedLength) - 1));
  const current = analyzeSpeechCharViseme(text[clampedIdx] ?? '', clampedIdx, phaseSec);

  if (clampedIdx === 0 || current.isPause) {
    return current;
  }

  const prev = analyzeSpeechCharViseme(text[clampedIdx - 1] ?? '', clampedIdx - 1, phaseSec);
  const blendCurr = 0.76;
  const blendPrev = 0.24;

  return {
    level: round3(current.level * blendCurr + prev.level * blendPrev),
    aa: round3(current.aa * blendCurr + prev.aa * blendPrev),
    ih: round3(current.ih * blendCurr + prev.ih * blendPrev),
    ou: round3(current.ou * blendCurr + prev.ou * blendPrev),
    isPause: false,
  };
}

export function buildSpeechLipSyncTimeline(text: string, phaseStepSec = 0.04): LipSyncFrame[] {
  if (!text) return [{ ...SILENT_LIP_SYNC_FRAME }];
  const timeline: LipSyncFrame[] = [];
  for (let i = 1; i <= text.length; i++) {
    timeline.push(evaluateSpeechLipSyncCurve(text, i, true, i * phaseStepSec));
  }
  // Always settle cleanly to 0 at end of speech
  timeline.push({ ...SILENT_LIP_SYNC_FRAME });
  return timeline;
}

export function computeAudioRmsLevel(
  samples: Float32Array | Uint8Array,
  opts?: { noiseFloor?: number; gain?: number }
): number {
  if (!samples || samples.length === 0) return 0;
  const noiseFloor = opts?.noiseFloor ?? 0.015;
  const gain = opts?.gain ?? 4.2;

  let sumSq = 0;
  if (samples instanceof Float32Array) {
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      sumSq += s * s;
    }
  } else {
    for (let i = 0; i < samples.length; i++) {
      const centered = (samples[i] - 128) / 128;
      sumSq += centered * centered;
    }
  }

  const rms = Math.sqrt(sumSq / samples.length);
  if (!Number.isFinite(rms) || rms <= noiseFloor) return 0;
  return round3((rms - noiseFloor) * gain);
}

/**
 * Generates a short local offline speech-cadence AudioBuffer so users can test
 * Web Audio AnalyserNode lip-sync directly on stage without external files or network.
 */
function buildSyntheticSpeechSampleBuffer(audioCtx: AudioContext): AudioBuffer {
  const sampleRate = audioCtx.sampleRate || 44100;
  const durationSec = 2.1;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const buffer = audioCtx.createBuffer(1, totalSamples, sampleRate);
  const channel = buffer.getChannelData(0);

  // 6 soft voiced syllable pulses with natural gaps
  const syllables: ReadonlyArray<{ start: number; end: number; f0: number; f1: number; amp: number }> = [
    { start: 0.05, end: 0.28, f0: 260, f1: 720, amp: 0.24 },
    { start: 0.34, end: 0.56, f0: 295, f1: 640, amp: 0.28 },
    { start: 0.64, end: 0.92, f0: 250, f1: 520, amp: 0.22 },
    { start: 1.06, end: 1.28, f0: 310, f1: 780, amp: 0.27 },
    { start: 1.35, end: 1.62, f0: 280, f1: 600, amp: 0.25 },
    { start: 1.7, end: 1.98, f0: 245, f1: 540, amp: 0.2 },
  ];

  for (const syl of syllables) {
    const startIdx = Math.floor(syl.start * sampleRate);
    const endIdx = Math.min(totalSamples, Math.floor(syl.end * sampleRate));
    const span = Math.max(1, endIdx - startIdx);
    for (let i = startIdx; i < endIdx; i++) {
      const localT = (i - startIdx) / sampleRate;
      const env = Math.sin(((i - startIdx) / span) * Math.PI);
      const tone =
        0.65 * Math.sin(2 * Math.PI * syl.f0 * localT) +
        0.25 * Math.sin(2 * Math.PI * syl.f1 * localT) +
        0.1 * Math.sin(2 * Math.PI * syl.f0 * 2 * localT);
      channel[i] += tone * env * syl.amp;
    }
  }

  return buffer;
}

export interface AudioLipSyncControllerOptions {
  onLevel: (level: number) => void;
  onPlayingChange?: (playing: boolean, label?: string) => void;
}

export class AudioLipSyncController {
  private readonly onLevel: (level: number) => void;
  private readonly onPlayingChange?: (playing: boolean, label?: string) => void;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private timeDomainBuf: Float32Array<ArrayBuffer> | null = null;
  private rafId: number | null = null;
  private playing = false;
  private disposed = false;

  private readonly handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      this.stop();
    }
  };

  constructor(opts: AudioLipSyncControllerOptions) {
    this.onLevel = opts.onLevel;
    this.onPlayingChange = opts.onPlayingChange;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  isPlaying(): boolean {
    return this.playing;
  }

  private ensureAudioContext(): AudioContext {
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      return this.audioCtx;
    }
    const AudioCtxCtor =
      typeof window !== 'undefined'
        ? (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!AudioCtxCtor) {
      throw new Error('이 환경에서는 Web Audio API를 사용할 수 없습니다.');
    }
    this.audioCtx = new AudioCtxCtor();
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.62;
    this.timeDomainBuf = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
    return this.audioCtx;
  }

  async playSampleSpeechTest(): Promise<void> {
    if (this.disposed) return;
    this.stop();
    const ctx = this.ensureAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const buffer = buildSyntheticSpeechSampleBuffer(ctx);
    this.startBufferPlayback(ctx, buffer, '기본 음성 샘플');
  }

  async playLocalAudioFile(file: Blob, label?: string): Promise<void> {
    if (this.disposed) return;
    this.stop();
    const ctx = this.ensureAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const rawBuf = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(rawBuf.slice(0));
    this.startBufferPlayback(ctx, decoded, label || '로컬 오디오');
  }

  private startBufferPlayback(ctx: AudioContext, buffer: AudioBuffer, label: string): void {
    if (this.disposed || !this.analyser) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    this.activeSource = source;
    this.playing = true;
    this.onPlayingChange?.(true, label);

    source.onended = () => {
      if (this.activeSource === source) {
        this.stop();
      }
    };

    source.start(0);
    this.startMeterLoop();
  }

  private startMeterLoop(): void {
    if (this.rafId !== null) return;
    const tick = () => {
      if (this.disposed || !this.playing || !this.analyser || !this.timeDomainBuf) {
        this.rafId = null;
        return;
      }
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        this.stop();
        return;
      }
      this.analyser.getFloatTimeDomainData(this.timeDomainBuf);
      const level = computeAudioRmsLevel(this.timeDomainBuf);
      this.onLevel(level);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    const wasPlaying = this.playing;
    this.playing = false;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.activeSource) {
      const src = this.activeSource;
      this.activeSource = null;
      src.onended = null;
      try {
        src.stop();
      } catch {
        // Already stopped
      }
      try {
        src.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }

    try {
      this.analyser?.disconnect();
    } catch {
      // Ignore disconnect errors
    }

    this.onLevel(0);
    if (wasPlaying) {
      this.onPlayingChange?.(false);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (this.audioCtx) {
      const ctx = this.audioCtx;
      this.audioCtx = null;
      this.analyser = null;
      void ctx.close().catch(() => {});
    }
  }
}
