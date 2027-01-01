import { unzipSync } from 'fflate';
import type { VrmMoodBinding, VrmPackMetadata } from '../types/companion.ts';

export type VrmPackValidationErrorCode =
  | 'INVALID_FILE'
  | 'INVALID_ZIP'
  | 'MISSING_VRM'
  | 'INVALID_GLB_HEADER'
  | 'INVALID_GLTF_JSON'
  | 'MISSING_VRM_EXTENSION';

export class VrmPackValidationError extends Error {
  readonly code: VrmPackValidationErrorCode;

  constructor(code: VrmPackValidationErrorCode, message: string) {
    super(message);
    this.name = 'VrmPackValidationError';
    this.code = code;
  }
}

export interface VrmParsedPack {
  vrmBytes: Uint8Array;
  metadata: VrmPackMetadata;
  suggestedMoodBindings: Record<string, VrmMoodBinding>;
  thumbnailCandidate?: {
    path: string;
    bytes: Uint8Array;
    mimeType: string;
  };
}

interface RawGltfBufferView {
  buffer?: number;
  byteOffset?: number;
  byteLength?: number;
}

interface RawGltfImage {
  bufferView?: number;
  mimeType?: string;
  uri?: string;
}

interface RawGltfTexture {
  source?: number;
}

interface RawVrm1Extension {
  specVersion?: string;
  meta?: {
    name?: string;
    authors?: string[];
    thumbnailImage?: number;
  };
  humanoid?: Record<string, unknown>;
  lookAt?: Record<string, unknown>;
  expressions?: {
    preset?: Record<string, unknown>;
    custom?: Record<string, unknown>;
  };
}

interface RawVrm0Extension {
  exporterVersion?: string;
  specVersion?: string;
  meta?: {
    title?: string;
    author?: string;
    texture?: number;
  };
  humanoid?: Record<string, unknown>;
  firstPerson?: Record<string, unknown>;
  blendShapeMaster?: {
    blendShapeGroups?: Array<{
      name?: string;
      presetName?: string;
    }>;
  };
}

interface RawGltfDocument {
  asset?: { version?: string; generator?: string };
  bufferViews?: RawGltfBufferView[];
  images?: RawGltfImage[];
  textures?: RawGltfTexture[];
  extensions?: {
    VRMC_vrm?: RawVrm1Extension;
    VRM?: RawVrm0Extension;
  };
}

const GLB_MAGIC = 0x46546c67; // 'glTF' little-endian
const GLB_CHUNK_JSON = 0x4e4f534a; // 'JSON' little-endian
const GLB_CHUNK_BIN = 0x004e4942; // 'BIN\0' little-endian

const VRM0_PRESET_NORMALIZE: Record<string, string> = {
  neutral: 'neutral',
  joy: 'happy',
  angry: 'angry',
  sorrow: 'sad',
  fun: 'relaxed',
  surprised: 'surprised',
  a: 'aa',
  i: 'ih',
  u: 'ou',
  e: 'ee',
  o: 'oh',
  blink: 'blink',
  blink_l: 'blinkLeft',
  blink_r: 'blinkRight',
  lookup: 'lookUp',
  lookdown: 'lookDown',
  lookleft: 'lookLeft',
  lookright: 'lookRight',
};

const MOOD_CANDIDATES: Record<string, string[]> = {
  neutral: ['neutral'],
  happy: ['happy', 'joy', 'smile', 'fun', 'relaxed'],
  shy: ['shy', 'blush', 'relaxed', 'fun', 'happy'],
  surprised: ['surprised', 'shock', 'astonished', 'wow'],
  sad: ['sad', 'sorrow', 'cry', 'depressed'],
  angry: ['angry', 'mad', 'annoyed', 'furious'],
};

function normalizeZipPath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/');
}

function isZipSignature(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  );
}

function guessMimeFromBytes(bytes: Uint8Array, fallback = 'image/png'): string {
  if (bytes.byteLength >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return fallback;
}

function guessMimeFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

function decodeBase64(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function extractEmbeddedImage(
  gltf: RawGltfDocument,
  imageIndex: number | undefined,
  binChunk: Uint8Array | null
): { bytes: Uint8Array; mimeType: string } | null {
  if (typeof imageIndex !== 'number' || !Number.isInteger(imageIndex) || imageIndex < 0) {
    return null;
  }
  const image = gltf.images?.[imageIndex];
  if (!image) return null;

  if (typeof image.bufferView === 'number' && binChunk) {
    const bv = gltf.bufferViews?.[image.bufferView];
    if (!bv || typeof bv.byteLength !== 'number' || bv.byteLength <= 0) return null;
    const offset = typeof bv.byteOffset === 'number' && bv.byteOffset >= 0 ? bv.byteOffset : 0;
    if (offset + bv.byteLength > binChunk.byteLength) return null;
    const slice = binChunk.slice(offset, offset + bv.byteLength);
    if (slice.byteLength === 0) return null;
    const mimeType = image.mimeType || guessMimeFromBytes(slice, 'image/png');
    return { bytes: slice, mimeType };
  }

  if (typeof image.uri === 'string' && image.uri.startsWith('data:image/')) {
    const commaIdx = image.uri.indexOf(',');
    if (commaIdx > 0) {
      const header = image.uri.slice(5, commaIdx);
      const mimeType = header.split(';')[0] || 'image/png';
      try {
        const bytes = decodeBase64(image.uri.slice(commaIdx + 1));
        if (bytes.byteLength > 0) {
          return { bytes, mimeType };
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

export function buildSuggestedVrmMoodBindings(
  expressions: string[]
): Record<string, VrmMoodBinding> {
  const bindings: Record<string, VrmMoodBinding> = {};
  const lowerMap = new Map<string, string>();
  for (const name of expressions) {
    const key = name.trim().toLowerCase();
    if (key && !lowerMap.has(key)) {
      lowerMap.set(key, name);
    }
  }

  for (const [moodKey, candidates] of Object.entries(MOOD_CANDIDATES)) {
    let matched: string | undefined;
    for (const candidate of candidates) {
      const lowerCand = candidate.toLowerCase();
      const direct = lowerMap.get(lowerCand);
      if (direct) {
        matched = direct;
        break;
      }
      const partial = expressions.find((name) => name.toLowerCase().includes(lowerCand));
      if (partial) {
        matched = partial;
        break;
      }
    }
    if (matched) {
      bindings[moodKey] = {
        expressionName: matched,
        weight: moodKey === 'shy' && matched.toLowerCase() === 'happy' ? 0.55 : 0.85,
      };
    }
  }

  return bindings;
}

export function parseVrmBytes(inputBytes: Uint8Array, fileName = 'avatar.vrm'): VrmParsedPack {
  if (!inputBytes || inputBytes.byteLength === 0) {
    throw new VrmPackValidationError('INVALID_FILE', 'VRM 파일 데이터가 비어 있습니다.');
  }

  let vrmBytes: Uint8Array = inputBytes;
  let sourceFormat: 'vrm' | 'zip' = 'vrm';
  let entryPath = fileName;
  let zipFallbackThumb: { path: string; bytes: Uint8Array; mimeType: string } | undefined;

  if (isZipSignature(inputBytes) || fileName.toLowerCase().endsWith('.zip')) {
    sourceFormat = 'zip';
    let unzipped: Record<string, Uint8Array>;
    try {
      unzipped = unzipSync(inputBytes);
    } catch (err) {
      throw new VrmPackValidationError(
        'INVALID_ZIP',
        `ZIP 압축을 풀 수 없습니다: ${err instanceof Error ? err.message : '알 수 없는 오류'}`
      );
    }

    const files = new Map<string, Uint8Array>();
    for (const [rawKey, content] of Object.entries(unzipped)) {
      const normalized = normalizeZipPath(rawKey);
      if (!normalized || normalized.endsWith('/')) continue;
      if (normalized.startsWith('__MACOSX/') || normalized.endsWith('/.DS_Store') || normalized === '.DS_Store') {
        continue;
      }
      files.set(normalized, content);
    }

    const vrmCandidates = Array.from(files.keys())
      .filter((p) => p.toLowerCase().endsWith('.vrm'))
      .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));

    if (vrmCandidates.length === 0) {
      throw new VrmPackValidationError(
        'MISSING_VRM',
        '압축 파일 안에서 .vrm 모델 파일을 찾을 수 없습니다.'
      );
    }

    entryPath = vrmCandidates[0];
    const extracted = files.get(entryPath);
    if (!extracted || extracted.byteLength === 0) {
      throw new VrmPackValidationError('INVALID_FILE', '압축 파일 안의 .vrm 데이터가 비어 있습니다.');
    }
    vrmBytes = extracted;

    const imageKeys = Array.from(files.keys()).filter((k) => /\.(png|webp|jpe?g)$/i.test(k));
    const thumbPath = imageKeys.find((k) => /(preview|thumb|icon|portrait)/i.test(k)) ?? imageKeys[0];
    const thumbBytes = thumbPath ? files.get(thumbPath) : undefined;
    if (thumbPath && thumbBytes && thumbBytes.byteLength > 0) {
      zipFallbackThumb = {
        path: thumbPath,
        bytes: thumbBytes,
        mimeType: guessMimeFromPath(thumbPath),
      };
    }
  }

  // Validate GLB 2.0 header (12-byte header + 8-byte first chunk header)
  if (vrmBytes.byteLength < 20) {
    throw new VrmPackValidationError(
      'INVALID_GLB_HEADER',
      '유효한 GLB 바이너리 헤더 길이가 아닙니다.'
    );
  }

  const view = new DataView(vrmBytes.buffer, vrmBytes.byteOffset, vrmBytes.byteLength);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const totalLength = view.getUint32(8, true);

  if (magic !== GLB_MAGIC) {
    throw new VrmPackValidationError(
      'INVALID_GLB_HEADER',
      'GLB 헤더 서명이 일치하지 않습니다. 올바른 .vrm 파일인지 확인해 주세요.'
    );
  }
  if (version !== 2) {
    throw new VrmPackValidationError(
      'INVALID_GLB_HEADER',
      `지원하지 않는 GLB 버전입니다: ${version}`
    );
  }
  if (totalLength < 20 || totalLength > vrmBytes.byteLength) {
    throw new VrmPackValidationError(
      'INVALID_GLB_HEADER',
      'GLB 파일 크기가 손상되었거나 중간에 잘렸습니다.'
    );
  }

  const jsonChunkLength = view.getUint32(12, true);
  const jsonChunkType = view.getUint32(16, true);
  if (jsonChunkType !== GLB_CHUNK_JSON || jsonChunkLength === 0 || 20 + jsonChunkLength > totalLength) {
    throw new VrmPackValidationError(
      'INVALID_GLTF_JSON',
      'GLB 첫 번째 청크에서 유효한 glTF JSON 메타데이터를 찾을 수 없습니다.'
    );
  }

  let gltf: RawGltfDocument;
  try {
    const jsonBytes = vrmBytes.subarray(20, 20 + jsonChunkLength);
    const jsonText = new TextDecoder('utf-8').decode(jsonBytes);
    gltf = JSON.parse(jsonText) as RawGltfDocument;
  } catch (err) {
    throw new VrmPackValidationError(
      'INVALID_GLTF_JSON',
      `glTF JSON 구문을 해석할 수 없습니다: ${err instanceof Error ? err.message : 'JSON 오류'}`
    );
  }

  // Optional BIN chunk
  let binChunk: Uint8Array | null = null;
  const chunk1Offset = 20 + jsonChunkLength;
  if (chunk1Offset + 8 <= totalLength) {
    const binLength = view.getUint32(chunk1Offset, true);
    const binType = view.getUint32(chunk1Offset + 4, true);
    if (binType === GLB_CHUNK_BIN && chunk1Offset + 8 + binLength <= totalLength) {
      binChunk = vrmBytes.subarray(chunk1Offset + 8, chunk1Offset + 8 + binLength);
    }
  }

  const vrm1 = gltf.extensions?.VRMC_vrm;
  const vrm0 = gltf.extensions?.VRM;
  if (!vrm1 && !vrm0) {
    throw new VrmPackValidationError(
      'MISSING_VRM_EXTENSION',
      'VRM 확장 메타데이터가 없는 일반 glTF 파일입니다. VRM 0.x 또는 VRM 1.0 모델만 등록할 수 있습니다.'
    );
  }

  const warnings: string[] = [];
  const expressionSet = new Set<string>();
  let vrmVersion: '0.x' | '1.0';
  let title: string | undefined;
  let authors: string[] | undefined;
  let hasLookAt = false;
  let hasHumanoid = false;
  let embeddedThumb: { bytes: Uint8Array; mimeType: string } | null = null;

  if (vrm1) {
    vrmVersion = '1.0';
    title = typeof vrm1.meta?.name === 'string' && vrm1.meta.name.trim() ? vrm1.meta.name.trim() : undefined;
    if (Array.isArray(vrm1.meta?.authors)) {
      const cleaned = vrm1.meta.authors
        .filter((a): a is string => typeof a === 'string' && Boolean(a.trim()))
        .map((a) => a.trim());
      if (cleaned.length > 0) authors = cleaned;
    }
    hasLookAt = Boolean(vrm1.lookAt);
    hasHumanoid = Boolean(vrm1.humanoid);

    if (vrm1.expressions?.preset && typeof vrm1.expressions.preset === 'object') {
      for (const key of Object.keys(vrm1.expressions.preset)) {
        if (key.trim()) expressionSet.add(key.trim());
      }
    }
    if (vrm1.expressions?.custom && typeof vrm1.expressions.custom === 'object') {
      for (const key of Object.keys(vrm1.expressions.custom)) {
        if (key.trim()) expressionSet.add(key.trim());
      }
    }

    embeddedThumb = extractEmbeddedImage(gltf, vrm1.meta?.thumbnailImage, binChunk);
  } else {
    vrmVersion = '0.x';
    title = typeof vrm0?.meta?.title === 'string' && vrm0.meta.title.trim() ? vrm0.meta.title.trim() : undefined;
    if (typeof vrm0?.meta?.author === 'string' && vrm0.meta.author.trim()) {
      authors = [vrm0.meta.author.trim()];
    }
    hasLookAt = Boolean(vrm0?.firstPerson);
    hasHumanoid = Boolean(vrm0?.humanoid);

    for (const group of vrm0?.blendShapeMaster?.blendShapeGroups ?? []) {
      const rawPreset = typeof group?.presetName === 'string' ? group.presetName.trim().toLowerCase() : '';
      const mapped = rawPreset && rawPreset !== 'unknown' ? VRM0_PRESET_NORMALIZE[rawPreset] : undefined;
      if (mapped) {
        expressionSet.add(mapped);
      } else if (typeof group?.name === 'string' && group.name.trim()) {
        expressionSet.add(group.name.trim());
      }
    }

    const texIdx = vrm0?.meta?.texture;
    const imgIdx =
      typeof texIdx === 'number' && Number.isInteger(texIdx) && texIdx >= 0
        ? gltf.textures?.[texIdx]?.source
        : undefined;
    embeddedThumb = extractEmbeddedImage(gltf, imgIdx, binChunk);
  }

  if (!hasHumanoid) {
    warnings.push('휴머노이드 본 메타 정보가 없어 기본 시점으로 표시됩니다.');
  }
  if (expressionSet.size === 0) {
    warnings.push('모델에 등록된 표정 블렌드셰이프가 없습니다.');
  }

  const expressions = Array.from(expressionSet);
  const metadata: VrmPackMetadata = {
    vrmVersion,
    ...(title ? { title } : {}),
    ...(authors ? { authors } : {}),
    sourceFormat,
    entryPath,
    expressions,
    hasLookAt,
    hasHumanoid,
    byteLength: vrmBytes.byteLength,
    warnings,
  };

  const thumbnailCandidate = embeddedThumb
    ? {
        path: 'vrm-embedded-thumbnail',
        bytes: embeddedThumb.bytes,
        mimeType: embeddedThumb.mimeType,
      }
    : zipFallbackThumb;

  return {
    vrmBytes: vrmBytes.slice(),
    metadata,
    suggestedMoodBindings: buildSuggestedVrmMoodBindings(expressions),
    thumbnailCandidate,
  };
}
