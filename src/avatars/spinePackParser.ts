import { unzipSync } from 'fflate';
import type { SpineMoodBinding, SpinePackMetadata } from '../types/companion.ts';

export type SpinePackValidationErrorCode =
  | 'INVALID_ZIP'
  | 'MISSING_SKELETON'
  | 'INVALID_SKELETON_JSON'
  | 'MISSING_ATLAS'
  | 'INVALID_ATLAS'
  | 'MISSING_TEXTURE';

export class SpinePackValidationError extends Error {
  readonly code: SpinePackValidationErrorCode;

  constructor(code: SpinePackValidationErrorCode, message: string) {
    super(message);
    this.name = 'SpinePackValidationError';
    this.code = code;
  }
}

export interface SpineParsedArchive {
  files: Map<string, Uint8Array>;
  metadata: SpinePackMetadata;
  suggestedMoodBindings: Record<string, SpineMoodBinding>;
  thumbnailCandidate?: {
    path: string;
    bytes: Uint8Array;
    mimeType: string;
  };
}

interface RawSpineJson {
  skeleton?: {
    spine?: string;
    hash?: string;
    width?: number;
    height?: number;
  };
  bones?: unknown[];
  slots?: unknown[];
  skins?: Record<string, unknown> | Array<{ name?: string }>;
  animations?: Record<string, unknown>;
}

const MOOD_ANIMATION_RULES: ReadonlyArray<{ moodKey: string; patterns: RegExp[]; loop: boolean }> = [
  { moodKey: 'neutral', patterns: [/idle/i, /neutral/i, /normal/i, /stand/i, /default/i, /wait/i, /기본/, /대기/], loop: true },
  { moodKey: 'happy', patterns: [/happy/i, /smile/i, /joy/i, /laugh/i, /win/i, /cheer/i, /기쁨/, /웃/, /행복/], loop: true },
  { moodKey: 'shy', patterns: [/shy/i, /blush/i, /embarrass/i, /bashful/i, /talk/i, /수줍/, /부끄/], loop: true },
  { moodKey: 'surprised', patterns: [/surpris/i, /shock/i, /wow/i, /hit/i, /jump/i, /놀람/, /깜짝/], loop: false },
  { moodKey: 'sad', patterns: [/sad/i, /cry/i, /tear/i, /lose/i, /sorry/i, /down/i, /슬픔/, /울/], loop: true },
  { moodKey: 'angry', patterns: [/angry/i, /mad/i, /furious/i, /attack/i, /annoy/i, /화남/, /분노/], loop: true },
];

function normalizeZipPath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/');
}

function resolveRelativePath(baseDir: string, relPath: string): string {
  const combined = baseDir ? `${baseDir}/${relPath}` : relPath;
  const parts = normalizeZipPath(combined).split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

function findFileInMap(files: Map<string, Uint8Array>, targetPath: string): string | null {
  if (files.has(targetPath)) return targetPath;
  const lowerTarget = targetPath.toLowerCase();
  for (const key of files.keys()) {
    if (key.toLowerCase() === lowerTarget) {
      return key;
    }
  }
  // Fallback: match by basename if atlas lists flat filename while zip placed textures in subfolder
  const baseName = lowerTarget.split('/').pop();
  if (baseName) {
    for (const key of files.keys()) {
      const keyBase = key.toLowerCase().split('/').pop();
      if (keyBase === baseName) {
        return key;
      }
    }
  }
  return null;
}

function guessMimeFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

export function extractAtlasTextureNames(atlasText: string): string[] {
  const lines = atlasText.replace(/^\uFEFF/, '').split(/\r?\n/);
  const textures: string[] = [];
  let expectingPageName = true;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) {
      expectingPageName = true;
      continue;
    }
    if (expectingPageName) {
      if (/\.(png|webp|jpe?g)$/i.test(trimmed) && !trimmed.includes(':')) {
        if (!textures.includes(trimmed)) {
          textures.push(trimmed);
        }
      }
      expectingPageName = false;
      continue;
    }
    // Some exported atlases start a new page without blank line if a bare image line appears
    if (!rawLine.startsWith(' ') && !rawLine.startsWith('\t') && !trimmed.includes(':') && /\.(png|webp|jpe?g)$/i.test(trimmed)) {
      if (!textures.includes(trimmed)) {
        textures.push(trimmed);
      }
    }
  }

  return textures;
}

function sniffSkelSpineVersion(skelBytes: Uint8Array): string | undefined {
  const head = new TextDecoder('latin1').decode(skelBytes.subarray(0, Math.min(skelBytes.byteLength, 96)));
  const match = head.match(/\b([34]\.\d+\.\d+(?:-[a-z0-9.]+)?)\b/i);
  return match?.[1];
}

export function buildSuggestedSpineMoodBindings(
  animations: string[],
  skins: string[]
): Record<string, SpineMoodBinding> {
  const bindings: Record<string, SpineMoodBinding> = {};
  const defaultSkin = skins.find((s) => s.toLowerCase() === 'default') ?? skins[0];

  for (const rule of MOOD_ANIMATION_RULES) {
    const matchedAnim = animations.find((anim) => rule.patterns.some((re) => re.test(anim)));
    if (matchedAnim) {
      bindings[rule.moodKey] = {
        animationName: matchedAnim,
        ...(defaultSkin ? { skinName: defaultSkin } : {}),
        loop: rule.loop,
      };
    }
  }

  if (!bindings.neutral && animations.length > 0) {
    bindings.neutral = {
      animationName: animations[0],
      ...(defaultSkin ? { skinName: defaultSkin } : {}),
      loop: true,
    };
  }

  return bindings;
}

function isIgnoredJsonPath(p: string): boolean {
  const lower = p.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (
    base === 'manifest.json' ||
    base === 'companion-pack.json' ||
    base === 'package.json' ||
    lower.endsWith('.model3.json') ||
    lower.endsWith('.physics3.json') ||
    lower.endsWith('.exp3.json') ||
    lower.endsWith('.motion3.json')
  ) {
    return true;
  }
  return false;
}

export function parseSpineZipBytes(zipBytes: Uint8Array): SpineParsedArchive {
  if (!zipBytes || zipBytes.byteLength === 0) {
    throw new SpinePackValidationError('INVALID_ZIP', 'ZIP 파일 데이터가 비어 있습니다.');
  }

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(zipBytes);
  } catch (err) {
    throw new SpinePackValidationError(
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

  // 1. Locate .atlas or .atlas.txt
  const atlasCandidates = Array.from(files.keys())
    .filter((p) => /\.atlas(\.txt)?$/i.test(p))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));

  if (atlasCandidates.length === 0) {
    throw new SpinePackValidationError(
      'MISSING_ATLAS',
      '압축 파일 안에서 .atlas 아틀라스 파일을 찾을 수 없습니다.'
    );
  }

  const atlasPath = atlasCandidates[0];
  const atlasDir = atlasPath.includes('/') ? atlasPath.slice(0, atlasPath.lastIndexOf('/')) : '';
  const atlasBytes = files.get(atlasPath);
  if (!atlasBytes || atlasBytes.byteLength === 0) {
    throw new SpinePackValidationError('INVALID_ATLAS', '.atlas 파일 내용이 비어 있습니다.');
  }

  const atlasText = new TextDecoder('utf-8').decode(atlasBytes);
  const atlasTextureNames = extractAtlasTextureNames(atlasText);
  if (atlasTextureNames.length === 0) {
    throw new SpinePackValidationError(
      'INVALID_ATLAS',
      '.atlas 파일에서 텍스처 이미지 참조를 찾을 수 없습니다.'
    );
  }

  // 2. Verify all textures referenced by atlas
  const texturePaths: string[] = [];
  for (const texRel of atlasTextureNames) {
    const found = findFileInMap(files, resolveRelativePath(atlasDir, texRel));
    if (!found || (files.get(found)?.byteLength ?? 0) === 0) {
      throw new SpinePackValidationError(
        'MISSING_TEXTURE',
        `아틀라스에 지정된 텍스처 파일이 누락되었습니다: ${texRel}`
      );
    }
    if (!texturePaths.includes(found)) {
      texturePaths.push(found);
    }
  }

  // 3. Locate skeleton (.json or .skel)
  const skelBinaryCandidates = Array.from(files.keys())
    .filter((p) => p.toLowerCase().endsWith('.skel') || p.toLowerCase().endsWith('.skel.bytes'))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));

  const jsonCandidates = Array.from(files.keys())
    .filter((p) => p.toLowerCase().endsWith('.json') && !isIgnoredJsonPath(p))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));

  let skeletonPath: string | null = null;
  let skeletonFormat: 'json' | 'skel' = 'json';
  let spineVersion: string | undefined;
  let skins: string[] = [];
  let animations: string[] = [];
  const warnings: string[] = [];

  if (jsonCandidates.length > 0) {
    // Prefer JSON skeleton when available because skins & animations can be parsed offline without runtime
    let matchedJson: { path: string; parsed: RawSpineJson } | null = null;
    let firstJsonParseError: string | null = null;

    for (const candidate of jsonCandidates) {
      const raw = files.get(candidate);
      if (!raw || raw.byteLength === 0) continue;
      try {
        const parsed = JSON.parse(new TextDecoder('utf-8').decode(raw)) as RawSpineJson;
        if (
          parsed &&
          typeof parsed === 'object' &&
          (parsed.skeleton || Array.isArray(parsed.bones) || parsed.animations)
        ) {
          matchedJson = { path: candidate, parsed };
          break;
        }
      } catch (err) {
        if (!firstJsonParseError) {
          firstJsonParseError = err instanceof Error ? err.message : 'JSON 오류';
        }
      }
    }

    if (matchedJson) {
      skeletonPath = matchedJson.path;
      skeletonFormat = 'json';
      const parsed = matchedJson.parsed;
      if (typeof parsed.skeleton?.spine === 'string' && parsed.skeleton.spine.trim()) {
        spineVersion = parsed.skeleton.spine.trim();
      }
      if (Array.isArray(parsed.skins)) {
        skins = parsed.skins
          .map((s) => (typeof s?.name === 'string' ? s.name.trim() : ''))
          .filter(Boolean);
      } else if (parsed.skins && typeof parsed.skins === 'object') {
        skins = Object.keys(parsed.skins).filter((k) => Boolean(k.trim()));
      }
      if (parsed.animations && typeof parsed.animations === 'object') {
        animations = Object.keys(parsed.animations).filter((k) => Boolean(k.trim()));
      }
    } else if (skelBinaryCandidates.length === 0) {
      throw new SpinePackValidationError(
        'INVALID_SKELETON_JSON',
        firstJsonParseError
          ? `Spine JSON 스켈레톤 구문을 해석할 수 없습니다: ${firstJsonParseError}`
          : '유효한 Spine 스켈레톤 JSON 항목을 찾을 수 없습니다.'
      );
    }
  }

  if (!skeletonPath && skelBinaryCandidates.length > 0) {
    const skelPath = skelBinaryCandidates[0];
    const skelBytes = files.get(skelPath);
    if (!skelBytes || skelBytes.byteLength === 0) {
      throw new SpinePackValidationError('MISSING_SKELETON', '바이너리 스켈레톤 .skel 파일이 비어 있습니다.');
    }
    skeletonPath = skelPath;
    skeletonFormat = 'skel';
    spineVersion = sniffSkelSpineVersion(skelBytes);
    warnings.push('바이너리 스켈레톤 형식은 Spine 웹 런타임 등록 후 애니메이션 목록을 실시간 재생합니다.');
  }

  if (!skeletonPath) {
    throw new SpinePackValidationError(
      'MISSING_SKELETON',
      '압축 파일 안에서 Spine 스켈레톤 .json 또는 .skel 파일을 찾을 수 없습니다.'
    );
  }

  if (skeletonFormat === 'json' && animations.length === 0) {
    warnings.push('스켈레톤 JSON에 등록된 애니메이션 항목이 없습니다.');
  }

  // 4. Pick thumbnail candidate (prefer explicit preview image outside atlas, else first atlas texture)
  const imageKeys = Array.from(files.keys()).filter((k) => /\.(png|webp|jpe?g)$/i.test(k));
  const previewPath =
    imageKeys.find((k) => /(preview|thumb|icon|portrait)/i.test(k)) ?? texturePaths[0];
  const previewBytes = previewPath ? files.get(previewPath) : undefined;
  const thumbnailCandidate =
    previewPath && previewBytes
      ? {
          path: previewPath,
          bytes: previewBytes,
          mimeType: guessMimeFromPath(previewPath),
        }
      : undefined;

  const metadata: SpinePackMetadata = {
    skeletonPath,
    skeletonFormat,
    atlasPath,
    texturePaths,
    ...(spineVersion ? { spineVersion } : {}),
    skins,
    animations,
    warnings,
    fileCount: files.size,
  };

  return {
    files,
    metadata,
    suggestedMoodBindings: buildSuggestedSpineMoodBindings(animations, skins),
    thumbnailCandidate,
  };
}
