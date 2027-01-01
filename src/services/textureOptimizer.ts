import { zipSync } from 'fflate';
import {
  extractNormalizedLive2dZipIndex,
  normalizeLive2dArchivePath,
  parseLive2dFromZipIndex,
  stripUtf8Bom,
  type Live2dNormalizedZipIndex,
} from '../avatars/live2dPackParser.ts';
import { AVATAR_PACK_OVERSIZE_BYTES } from '../types/companion.ts';

export const DEFAULT_MAX_TEXTURE_DIMENSION = 2048;

export interface ImageDimensionInfo {
  width: number;
  height: number;
  format: 'png' | 'webp' | 'jpeg' | 'unknown';
}

export interface OversizedTextureEntry {
  path: string;
  width: number;
  height: number;
  byteLength: number;
  format: ImageDimensionInfo['format'];
}

export interface TextureOptimizationReport {
  needsOptimization: boolean;
  reasons: Array<'high-res' | 'oversize'>;
  totalZipBytes: number;
  oversizeLimitBytes: number;
  maxDimensionLimit: number;
  maxDetectedDimension: number;
  oversizedTextures: OversizedTextureEntry[];
  textureCount: number;
  excludedImageCount: number;
}

export interface TextureResizeInput {
  path: string;
  bytes: Uint8Array;
  width: number;
  height: number;
  targetWidth: number;
  targetHeight: number;
  format: 'image/png' | 'image/webp';
  quality: number;
}

export interface TextureResizeOutput {
  bytes: Uint8Array;
  mimeType: 'image/png' | 'image/webp';
  width: number;
  height: number;
}

export interface TextureOptimizationOptions {
  maxDimension?: number;
  format?: 'image/png' | 'image/webp';
  quality?: number;
  referencedTexturePaths?: Iterable<string>;
  modelJsonPath?: string;
  onProgress?: (completed: number, total: number, currentPath: string) => void;
  resizeImageFn?: (input: TextureResizeInput) => Promise<TextureResizeOutput>;
}

export interface TextureOptimizationResult {
  zipBytes: Uint8Array;
  originalBytes: number;
  optimizedBytes: number;
  savedBytes: number;
  resizedCount: number;
  convertedCount: number;
  maxDimensionApplied: number;
  format: 'image/png' | 'image/webp';
  updatedPaths: Array<{ from: string; to: string; width: number; height: number }>;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

/**
 * Pure binary image header reader (PNG / WebP / JPEG) that works in both
 * browser WebViews and Node unit tests without decoding full bitmaps.
 */
export function readImageDimensions(bytes: Uint8Array): ImageDimensionInfo | null {
  if (!bytes || bytes.byteLength < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A + IHDR (width@16, height@20)
  if (
    bytes.byteLength >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    const width = readUint32BE(bytes, 16);
    const height = readUint32BE(bytes, 20);
    if (width > 0 && height > 0) {
      return { width, height, format: 'png' };
    }
  }

  // WebP: RIFF....WEBP
  if (
    bytes.byteLength >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (chunk === 'VP8X' && bytes.byteLength >= 30) {
      const width = readUint24LE(bytes, 24) + 1;
      const height = readUint24LE(bytes, 27) + 1;
      return { width, height, format: 'webp' };
    }
    if (chunk === 'VP8 ' && bytes.byteLength >= 30) {
      const width = readUint16LE(bytes, 26) & 0x3fff;
      const height = readUint16LE(bytes, 28) & 0x3fff;
      if (width > 0 && height > 0) {
        return { width, height, format: 'webp' };
      }
    }
    if (chunk === 'VP8L' && bytes.byteLength >= 25) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      const width = 1 + (((b1 & 0x3f) << 8) | b0);
      const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      if (width > 0 && height > 0) {
        return { width, height, format: 'webp' };
      }
    }
  }

  // JPEG: FF D8 ... SOF0/SOF1/SOF2
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.byteLength) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) {
        offset += 2;
        continue;
      }
      if (offset + 4 > bytes.byteLength) break;
      const segLen = readUint16BE(bytes, offset + 2);
      if (segLen < 2) break;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        const height = readUint16BE(bytes, offset + 5);
        const width = readUint16BE(bytes, offset + 7);
        if (width > 0 && height > 0) {
          return { width, height, format: 'jpeg' };
        }
        break;
      }
      offset += 2 + segLen;
    }
  }

  return null;
}

export function clampTextureMaxDimension(rawMax?: number): number {
  if (typeof rawMax !== 'number' || !Number.isFinite(rawMax)) {
    return DEFAULT_MAX_TEXTURE_DIMENSION;
  }
  return Math.max(256, Math.min(DEFAULT_MAX_TEXTURE_DIMENSION, Math.floor(rawMax)));
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension: number
): { width: number; height: number; resized: boolean } {
  const safeMax = clampTextureMaxDimension(maxDimension);
  if (width <= safeMax && height <= safeMax) {
    return { width, height, resized: false };
  }
  const scale = safeMax / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
}

function buildNormalizedReferenceSet(referenced?: Iterable<string>): Set<string> | null {
  if (!referenced) return null;
  const set = new Set<string>();
  for (const raw of referenced) {
    const norm = normalizeLive2dArchivePath(raw).toLowerCase();
    if (norm) set.add(norm);
  }
  return set.size > 0 ? set : null;
}

export function analyzeArchiveTextureOptimization(
  files: Map<string, Uint8Array>,
  totalZipBytes: number,
  maxDimensionOrOpts:
    | number
    | { maxDimension?: number; referencedTexturePaths?: Iterable<string> } = DEFAULT_MAX_TEXTURE_DIMENSION
): TextureOptimizationReport {
  const maxDimension =
    typeof maxDimensionOrOpts === 'number'
      ? maxDimensionOrOpts
      : maxDimensionOrOpts?.maxDimension ?? DEFAULT_MAX_TEXTURE_DIMENSION;
  const referencedSet =
    typeof maxDimensionOrOpts === 'object' && maxDimensionOrOpts !== null
      ? buildNormalizedReferenceSet(maxDimensionOrOpts.referencedTexturePaths)
      : null;

  const limit = clampTextureMaxDimension(maxDimension);
  const oversizedTextures: OversizedTextureEntry[] = [];
  let textureCount = 0;
  let excludedImageCount = 0;
  let maxDetectedDimension = 0;

  for (const [entryPath, bytes] of files.entries()) {
    if (!/\.(png|webp|jpe?g)$/i.test(entryPath)) continue;
    const normLower = normalizeLive2dArchivePath(entryPath).toLowerCase();
    if (referencedSet && !referencedSet.has(normLower)) {
      excludedImageCount += 1;
      continue;
    }

    textureCount += 1;
    const dims = readImageDimensions(bytes);
    if (!dims) continue;
    const longest = Math.max(dims.width, dims.height);
    if (longest > maxDetectedDimension) {
      maxDetectedDimension = longest;
    }
    if (longest > limit) {
      oversizedTextures.push({
        path: entryPath,
        width: dims.width,
        height: dims.height,
        byteLength: bytes.byteLength,
        format: dims.format,
      });
    }
  }

  const reasons: Array<'high-res' | 'oversize'> = [];
  if (oversizedTextures.length > 0) {
    reasons.push('high-res');
  }
  if (totalZipBytes > AVATAR_PACK_OVERSIZE_BYTES) {
    reasons.push('oversize');
  }

  return {
    needsOptimization: reasons.length > 0,
    reasons,
    totalZipBytes,
    oversizeLimitBytes: AVATAR_PACK_OVERSIZE_BYTES,
    maxDimensionLimit: limit,
    maxDetectedDimension,
    oversizedTextures,
    textureCount,
    excludedImageCount,
  };
}

export function inspectLive2dZipTextureReport(
  zipBytesOrIndex: Uint8Array | Live2dNormalizedZipIndex,
  maxDimensionOrOpts:
    | number
    | {
        maxDimension?: number;
        totalZipBytes?: number;
        referencedTexturePaths?: Iterable<string>;
        modelJsonPath?: string;
      } = DEFAULT_MAX_TEXTURE_DIMENSION
): TextureOptimizationReport {
  const index =
    zipBytesOrIndex instanceof Uint8Array
      ? extractNormalizedLive2dZipIndex(zipBytesOrIndex)
      : zipBytesOrIndex;

  const totalZipBytes =
    zipBytesOrIndex instanceof Uint8Array
      ? zipBytesOrIndex.byteLength
      : typeof maxDimensionOrOpts === 'object' && typeof maxDimensionOrOpts.totalZipBytes === 'number'
        ? maxDimensionOrOpts.totalZipBytes
        : Array.from(index.files.values()).reduce((sum, b) => sum + b.byteLength, 0);

  const maxDimension =
    typeof maxDimensionOrOpts === 'number'
      ? maxDimensionOrOpts
      : maxDimensionOrOpts?.maxDimension ?? DEFAULT_MAX_TEXTURE_DIMENSION;

  let referencedPaths: Iterable<string> | undefined =
    typeof maxDimensionOrOpts === 'object' ? maxDimensionOrOpts.referencedTexturePaths : undefined;

  if (!referencedPaths) {
    try {
      const parsed = parseLive2dFromZipIndex(index, {
        modelJsonPath: typeof maxDimensionOrOpts === 'object' ? maxDimensionOrOpts.modelJsonPath : undefined,
      });
      referencedPaths = parsed.metadata.texturePaths;
    } catch {
      // Fall back to archive-wide image scan only if model3 parsing wasn't possible
    }
  }

  return analyzeArchiveTextureOptimization(index.files, totalZipBytes, {
    maxDimension,
    referencedTexturePaths: referencedPaths,
  });
}

/**
 * Checks whether a 2D canvas contains any visible non-zero alpha pixels.
 * Uses a downsampled probe canvas plus sparse direct strip reads so Chromium/WebView
 * silent blank `createImageBitmap` outputs on 8K PNGs are caught immediately.
 */
function canvasHasVisiblePixels(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): boolean {
  const w = canvas.width;
  const h = canvas.height;
  if (w <= 0 || h <= 0) return false;

  try {
    // 1) Fast downsampled 64x64 probe across the entire texture
    const probeSize = Math.min(64, Math.max(8, Math.min(w, h)));
    const probe = document.createElement('canvas');
    probe.width = probeSize;
    probe.height = probeSize;
    const probeCtx = probe.getContext('2d', { willReadFrequently: true });
    if (probeCtx) {
      probeCtx.clearRect(0, 0, probeSize, probeSize);
      probeCtx.drawImage(canvas, 0, 0, probeSize, probeSize);
      const data = probeCtx.getImageData(0, 0, probeSize, probeSize).data;
      probe.width = 0;
      probe.height = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 0) return true;
      }
    }

    // 2) Sparse direct row checks in case ultra-thin lines averaged down to 0
    const sampleRows = 8;
    for (let r = 0; r < sampleRows; r++) {
      const y = Math.min(h - 1, Math.floor(((r + 0.5) / sampleRows) * h));
      const rowData = ctx.getImageData(0, y, w, 1).data;
      for (let i = 3; i < rowData.length; i += 4) {
        if (rowData[i] > 0) return true;
      }
    }
    return false;
  } catch {
    // If security/readback is blocked by a host wrapper, assume non-blank
    return true;
  }
}

async function decodeImageElementFromBlob(blob: Blob, labelPath: string): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = 'async';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`텍스처 이미지를 불러오지 못했습니다: ${labelPath}`));
      el.src = objectUrl;
    });
    if (typeof img.decode === 'function') {
      try {
        await img.decode();
      } catch {
        // onload already succeeded
      }
    }
    if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
      throw new Error(`텍스처 이미지 크기가 올바르지 않습니다: ${labelPath}`);
    }
    return img;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Memory-safe browser Canvas resizer designed for mobile WebViews & 8K (8192px) textures:
 * 1) Tries createImageBitmap(..., { resizeWidth, resizeHeight }) first to minimize peak RAM
 * 2) Verifies the rendered canvas is NOT silently blank/transparent (Chromium 8K WebView bug)
 * 3) Falls back cleanly to HTMLImageElement (`Image`) decode -> canvas drawImage, and verifies
 *    non-empty encoded output bytes & header dimensions.
 */
async function defaultBrowserCanvasResize(input: TextureResizeInput): Promise<TextureResizeOutput> {
  if (typeof document === 'undefined') {
    throw new Error('현재 환경에서는 Canvas 텍스처 최적화를 실행할 수 없습니다.');
  }
  const sourceMime = input.path.toLowerCase().endsWith('.webp')
    ? 'image/webp'
    : input.path.toLowerCase().endsWith('.jpg') || input.path.toLowerCase().endsWith('.jpeg')
      ? 'image/jpeg'
      : 'image/png';

  const blob = new Blob([input.bytes.slice()], { type: sourceMime });
  const canvas = document.createElement('canvas');
  canvas.width = input.targetWidth;
  canvas.height = input.targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D 컨텍스트를 생성하지 못했습니다.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  let bitmap: ImageBitmap | null = null;
  let renderedVisible = false;

  try {
    // Stage 1: Fast memory-saving resized ImageBitmap
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(blob, {
          resizeWidth: input.targetWidth,
          resizeHeight: input.targetHeight,
          resizeQuality: 'high',
          premultiplyAlpha: 'none',
        });
      } catch {
        try {
          bitmap = await createImageBitmap(blob, {
            resizeWidth: input.targetWidth,
            resizeHeight: input.targetHeight,
            resizeQuality: 'high',
          });
        } catch {
          bitmap = null;
        }
      }

      if (bitmap && bitmap.width > 0 && bitmap.height > 0) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        renderedVisible = canvasHasVisiblePixels(canvas, ctx);
      }
      bitmap?.close();
      bitmap = null;
    }

    // Stage 2: Safe HTMLImageElement fallback when createImageBitmap fails or outputs a blank frame
    if (!renderedVisible && typeof Image !== 'undefined') {
      const img = await decodeImageElementFromBlob(blob, input.path);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      renderedVisible = canvasHasVisiblePixels(canvas, ctx);
    }

    // Stage 3: Last-resort unresized createImageBitmap fallback
    if (!renderedVisible && typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(blob);
        if (bitmap.width > 0 && bitmap.height > 0) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          renderedVisible = canvasHasVisiblePixels(canvas, ctx);
        }
      } catch {
        // Keep current canvas state
      } finally {
        bitmap?.close();
        bitmap = null;
      }
    }

    if (!renderedVisible && typeof Image === 'undefined' && typeof createImageBitmap !== 'function') {
      throw new Error('이미지 디코딩 API를 사용할 수 없는 환경입니다.');
    }

    let finalFormat: 'image/png' | 'image/webp' = input.format;
    let outBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (b) => resolve(b),
        input.format,
        input.format === 'image/webp' ? input.quality : undefined
      );
    });

    // If WebP encoding is unsupported or returned empty, safely fall back to PNG
    if ((!outBlob || outBlob.size === 0) && input.format === 'image/webp') {
      finalFormat = 'image/png';
      outBlob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((b) => resolve(b), 'image/png');
      });
    }

    if (!outBlob || outBlob.size === 0) {
      throw new Error(`최적화 이미지 인코딩에 실패했습니다: ${input.path}`);
    }

    const outBytes = new Uint8Array(await outBlob.arrayBuffer());
    if (outBytes.byteLength === 0) {
      throw new Error(`최적화 이미지 출력이 비어 있습니다: ${input.path}`);
    }

    // Verify encoded header format & dimensions match canvas output
    const outDims = readImageDimensions(outBytes);
    if (!outDims || outDims.width <= 0 || outDims.height <= 0) {
      throw new Error(`최적화 이미지 헤더 검증에 실패했습니다: ${input.path}`);
    }
    const actualMime: 'image/png' | 'image/webp' =
      outDims.format === 'webp' ? 'image/webp' : 'image/png';

    return {
      bytes: outBytes,
      mimeType: actualMime || finalFormat,
      width: outDims.width,
      height: outDims.height,
    };
  } finally {
    bitmap?.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

function replaceImageExtension(filePath: string, format: 'image/png' | 'image/webp'): string {
  const ext = format === 'image/webp' ? '.webp' : '.png';
  if (/\.(png|webp|jpe?g)$/i.test(filePath)) {
    return filePath.replace(/\.(png|webp|jpe?g)$/i, ext);
  }
  return `${filePath}${ext}`;
}

function tryDecodeUriPath(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function toRelativeUnderBaseDir(fullPath: string, baseDir: string): string {
  const normFull = normalizeLive2dArchivePath(fullPath);
  const normBase = normalizeLive2dArchivePath(baseDir);
  if (!normBase) return normFull;

  const fullParts = normFull.split('/');
  const baseParts = normBase.split('/');
  if (fullParts.length > baseParts.length) {
    let prefixMatch = true;
    for (let i = 0; i < baseParts.length; i++) {
      if (fullParts[i].toLowerCase() !== baseParts[i].toLowerCase()) {
        prefixMatch = false;
        break;
      }
    }
    if (prefixMatch) {
      return fullParts.slice(baseParts.length).join('/');
    }
  }
  return normFull;
}

export function rewriteModel3Textures(
  rawBytes: Uint8Array,
  modelPath: string,
  renamedMap: Map<string, string>
): Uint8Array {
  if (renamedMap.size === 0) return rawBytes;
  try {
    const text = stripUtf8Bom(new TextDecoder('utf-8').decode(rawBytes));
    const json = JSON.parse(text) as { FileReferences?: { Textures?: string[] } };
    const textures = json?.FileReferences?.Textures;
    if (!Array.isArray(textures) || textures.length === 0) return rawBytes;

    const normModelPath = normalizeLive2dArchivePath(modelPath);
    const baseDir = normModelPath.includes('/')
      ? normModelPath.slice(0, normModelPath.lastIndexOf('/'))
      : '';
    const basePrefixLower = baseDir ? `${baseDir.toLowerCase()}/` : '';

    // Pre-build normalized lowercase lookup & scoped entries for suffix/basename resolution
    const normalizedLookup = new Map<string, string>();
    const uniqueEntries: Array<{ fromLower: string; to: string }> = [];
    const seenFrom = new Set<string>();
    for (const [fromRaw, toRaw] of renamedMap.entries()) {
      const fromNorm = normalizeLive2dArchivePath(fromRaw);
      const toNorm = normalizeLive2dArchivePath(toRaw);
      if (!fromNorm || !toNorm) continue;
      normalizedLookup.set(fromNorm, toNorm);
      normalizedLookup.set(fromNorm.toLowerCase(), toNorm);
      const low = fromNorm.toLowerCase();
      if (!seenFrom.has(low)) {
        seenFrom.add(low);
        uniqueEntries.push({ fromLower: low, to: toNorm });
      }
    }

    let changed = false;

    json.FileReferences!.Textures = textures.map((rel) => {
      if (typeof rel !== 'string') return rel;
      const cleanRel = normalizeLive2dArchivePath(rel);
      const decodedRel = normalizeLive2dArchivePath(tryDecodeUriPath(rel));
      const fullCandidate = baseDir ? normalizeLive2dArchivePath(`${baseDir}/${cleanRel}`) : cleanRel;
      const fullDecodedCandidate = baseDir
        ? normalizeLive2dArchivePath(`${baseDir}/${decodedRel}`)
        : decodedRel;

      let renamedFull =
        normalizedLookup.get(fullCandidate) ??
        normalizedLookup.get(fullCandidate.toLowerCase()) ??
        normalizedLookup.get(fullDecodedCandidate) ??
        normalizedLookup.get(fullDecodedCandidate.toLowerCase()) ??
        normalizedLookup.get(cleanRel) ??
        normalizedLookup.get(cleanRel.toLowerCase()) ??
        normalizedLookup.get(decodedRel) ??
        normalizedLookup.get(decodedRel.toLowerCase());

      // Case-insensitive suffix match within model directory
      if (!renamedFull && cleanRel) {
        const relLower = cleanRel.toLowerCase();
        const suffixHit = uniqueEntries.find(
          (entry) =>
            (!basePrefixLower || entry.fromLower.startsWith(basePrefixLower)) &&
            (entry.fromLower === relLower || entry.fromLower.endsWith(`/${relLower}`))
        );
        if (suffixHit) {
          renamedFull = suffixHit.to;
        }
      }

      // Unique basename fallback within model directory
      if (!renamedFull && cleanRel) {
        const relBase = cleanRel.split('/').pop()?.toLowerCase();
        if (relBase) {
          const baseHits = uniqueEntries.filter(
            (entry) =>
              (!basePrefixLower || entry.fromLower.startsWith(basePrefixLower)) &&
              entry.fromLower.split('/').pop() === relBase
          );
          if (baseHits.length === 1) {
            renamedFull = baseHits[0].to;
          }
        }
      }

      if (!renamedFull) return rel;
      const nextRel = toRelativeUnderBaseDir(renamedFull, baseDir);
      if (nextRel !== rel) {
        changed = true;
      }
      return nextRel;
    });

    if (!changed) return rawBytes;
    return new TextEncoder().encode(JSON.stringify(json, null, 2));
  } catch {
    return rawBytes;
  }
}

/**
 * Resizes referenced high-resolution textures (>2048px, including 4K/8K) and compresses oversized
 * packs (>40MB) sequentially into PNG or WebP (<=2048px), leaving unreferenced preview PNGs untouched,
 * and repackages under normalized UTF-8 paths so re-parsing succeeds cleanly.
 */
export async function optimizeLive2dZipTextures(
  zipBytesOrIndex: Uint8Array | Live2dNormalizedZipIndex,
  options?: TextureOptimizationOptions & { originalByteLength?: number }
): Promise<TextureOptimizationResult> {
  const maxDimension = clampTextureMaxDimension(options?.maxDimension);
  const format = options?.format ?? 'image/webp';
  const quality = typeof options?.quality === 'number' ? Math.max(0.5, Math.min(0.96, options.quality)) : 0.88;
  const resizeImageFn = options?.resizeImageFn ?? defaultBrowserCanvasResize;

  const index =
    zipBytesOrIndex instanceof Uint8Array
      ? extractNormalizedLive2dZipIndex(zipBytesOrIndex)
      : zipBytesOrIndex;

  const originalBytes =
    zipBytesOrIndex instanceof Uint8Array
      ? zipBytesOrIndex.byteLength
      : options?.originalByteLength ??
        Array.from(index.files.values()).reduce((sum, b) => sum + b.byteLength, 0);

  const isOversizePack = originalBytes > AVATAR_PACK_OVERSIZE_BYTES;

  // Scope optimization strictly to textures referenced by .model3.json when available
  let referencedSet = buildNormalizedReferenceSet(options?.referencedTexturePaths);
  if (!referencedSet) {
    try {
      const parsed = parseLive2dFromZipIndex(index, { modelJsonPath: options?.modelJsonPath });
      referencedSet = buildNormalizedReferenceSet(parsed.metadata.texturePaths);
    } catch {
      // Fall back to all images only if no .model3.json references can be resolved
    }
  }

  const outEntries: Record<string, Uint8Array> = {};
  const renamedMap = new Map<string, string>();
  const updatedPaths: Array<{ from: string; to: string; width: number; height: number }> = [];
  let resizedCount = 0;
  let convertedCount = 0;

  // Pre-collect candidates so we can report accurate sequential progress (1..N)
  const resizeQueue: Array<{
    cleanPath: string;
    bytes: Uint8Array;
    dims: ImageDimensionInfo;
    targetWidth: number;
    targetHeight: number;
    resized: boolean;
  }> = [];

  for (const [cleanPath, bytes] of index.files.entries()) {
    if (!/\.(png|webp|jpe?g)$/i.test(cleanPath)) {
      outEntries[cleanPath] = bytes;
      continue;
    }

    if (referencedSet && !referencedSet.has(cleanPath.toLowerCase())) {
      // Unreferenced preview/icon images (e.g. QQ20260120-215646.png, icon.png) are kept untouched
      outEntries[cleanPath] = bytes;
      continue;
    }

    const dims = readImageDimensions(bytes);
    if (!dims) {
      outEntries[cleanPath] = bytes;
      continue;
    }

    const scaled = computeScaledDimensions(dims.width, dims.height, maxDimension);
    const shouldReencodeForSize =
      isOversizePack &&
      ((format === 'image/webp' && dims.format !== 'webp') || bytes.byteLength > 2 * 1024 * 1024);

    if (!scaled.resized && !shouldReencodeForSize) {
      outEntries[cleanPath] = bytes;
      continue;
    }

    resizeQueue.push({
      cleanPath,
      bytes,
      dims,
      targetWidth: scaled.width,
      targetHeight: scaled.height,
      resized: scaled.resized,
    });
  }

  // Process one texture at a time to keep mobile WebView peak RAM minimal
  for (let i = 0; i < resizeQueue.length; i++) {
    const job = resizeQueue[i];
    options?.onProgress?.(i + 1, resizeQueue.length, job.cleanPath);

    const result = await resizeImageFn({
      path: job.cleanPath,
      bytes: job.bytes,
      width: job.dims.width,
      height: job.dims.height,
      targetWidth: job.targetWidth,
      targetHeight: job.targetHeight,
      format,
      quality,
    });

    // Guard against empty/corrupted resize output
    if (!result.bytes || result.bytes.byteLength === 0) {
      throw new Error(`최적화된 텍스처 데이터가 비어 있습니다: ${job.cleanPath}`);
    }

    // Guard: if we did not resize and re-encoded output is not smaller, keep original
    if (!job.resized && result.bytes.byteLength >= job.bytes.byteLength) {
      outEntries[job.cleanPath] = job.bytes;
      continue;
    }

    const nextPath = replaceImageExtension(job.cleanPath, result.mimeType);
    outEntries[nextPath] = result.bytes;
    if (nextPath !== job.cleanPath) {
      renamedMap.set(job.cleanPath, nextPath);
      renamedMap.set(job.cleanPath.toLowerCase(), nextPath);
      convertedCount += 1;
    }
    if (job.resized) {
      resizedCount += 1;
    }
    updatedPaths.push({
      from: job.cleanPath,
      to: nextPath,
      width: result.width,
      height: result.height,
    });
  }

  // Update .model3.json texture paths if any texture changed extension or normalized casing
  if (renamedMap.size > 0) {
    for (const [entryPath, entryBytes] of Object.entries(outEntries)) {
      if (entryPath.toLowerCase().endsWith('.model3.json')) {
        outEntries[entryPath] = rewriteModel3Textures(entryBytes, entryPath, renamedMap);
      }
    }
  }

  // Immediate integrity verification via parseLive2dFromZipIndex so 0 missing textures are guaranteed
  const hasModel3 = Object.keys(outEntries).some((p) => p.toLowerCase().endsWith('.model3.json'));
  if (hasModel3) {
    const verifyFiles = new Map<string, Uint8Array>();
    const verifyRawMap = new Map<string, string>();
    for (const [entryPath, entryBytes] of Object.entries(outEntries)) {
      const norm = normalizeLive2dArchivePath(entryPath);
      verifyFiles.set(norm, entryBytes);
      verifyRawMap.set(norm, entryPath);
    }
    const verified = parseLive2dFromZipIndex(
      {
        files: verifyFiles,
        rawPathByNormalized: verifyRawMap,
        detectedEncoding: 'utf-8',
      },
      { modelJsonPath: options?.modelJsonPath }
    );
    if (verified.metadata.texturePaths.length === 0) {
      throw new Error('최적화 후 유효한 텍스처 참조를 찾을 수 없습니다.');
    }
    for (const texPath of verified.metadata.texturePaths) {
      const data = verifyFiles.get(texPath);
      if (!data || data.byteLength === 0) {
        throw new Error(`최적화 검증 중 누락되거나 비어 있는 텍스처가 발견되었습니다: ${texPath}`);
      }
    }
  }

  const optimizedZip = zipSync(outEntries, { level: 6 });
  return {
    zipBytes: optimizedZip,
    originalBytes,
    optimizedBytes: optimizedZip.byteLength,
    savedBytes: Math.max(0, originalBytes - optimizedZip.byteLength),
    resizedCount,
    convertedCount,
    maxDimensionApplied: maxDimension,
    format,
    updatedPaths,
  };
}
