import { unzipSync, zipSync } from 'fflate';
import { parseLive2dZipBytes } from '../avatars/live2dPackParser.ts';
import { parseSpineZipBytes } from '../avatars/spinePackParser.ts';
import { parseVrmBytes } from '../avatars/vrmPackParser.ts';
import {
  AVATAR_PACK_OVERSIZE_BYTES,
  type AvatarPackRecord,
  type AvatarType,
  type AvatarViewerTransform,
  type Live2dMoodBinding,
  type Live2dPackMetadata,
  type Live2dQuickAction,
  type SpineMoodBinding,
  type SpinePackMetadata,
  type StaticExpressionAsset,
  type VrmMoodBinding,
  type VrmPackMetadata,
} from '../types/companion.ts';
import type { CompanionStorageService } from './companionStorage.ts';

export const COMPANION_PACK_MANIFEST_FILE = 'companion-pack.json';
export const COMPANION_PACK_FORMAT = 'rona-companion-avatar-pack' as const;
export const COMPANION_PACK_SCHEMA_VERSION = '1.0' as const;

export type AvatarPackTransferErrorCode =
  | 'PACK_NOT_FOUND'
  | 'INVALID_ZIP'
  | 'MISSING_MANIFEST'
  | 'INVALID_MANIFEST'
  | 'MISSING_ASSET'
  | 'CORRUPTED_ASSET'
  | 'STORAGE_WRITE_FAILED';

export class AvatarPackTransferError extends Error {
  readonly code: AvatarPackTransferErrorCode;

  constructor(code: AvatarPackTransferErrorCode, message: string) {
    super(message);
    this.name = 'AvatarPackTransferError';
    this.code = code;
  }
}

export interface CompanionPackAssetRef {
  path: string;
  mimeType: string;
  byteLength: number;
  sha256: string;
}

export interface CompanionPackExpressionAssetRef extends CompanionPackAssetRef {
  moodKey: string;
  label: string;
  width?: number;
  height?: number;
  source: StaticExpressionAsset['source'];
}

export interface CompanionPackManifest {
  schemaVersion: '1.0';
  format: 'rona-companion-avatar-pack';
  exportedAt: string;
  pack: {
    name: string;
    avatarType: AvatarType;
    basePrompt?: string;
    fixedSeed?: number;
    customMoodLabels?: Record<string, string>;
    archiveFileName?: string;
    live2dMeta?: Live2dPackMetadata;
    moodBindings?: Record<string, Live2dMoodBinding>;
    live2dQuickActions?: Live2dQuickAction[];
    gimmickDisplayLabels?: Record<string, string>;
    viewerTransform?: AvatarViewerTransform;
    spineMeta?: SpinePackMetadata;
    spineMoodBindings?: Record<string, SpineMoodBinding>;
    vrmMeta?: VrmPackMetadata;
    vrmMoodBindings?: Record<string, VrmMoodBinding>;
  };
  assets: {
    thumbnail?: CompanionPackAssetRef;
    archive?: CompanionPackAssetRef;
    expressions?: CompanionPackExpressionAssetRef[];
  };
}

export interface ExportAvatarPackResult {
  zipBytes: Uint8Array;
  fileName: string;
  manifest: CompanionPackManifest;
}

export interface ImportAvatarPackResult {
  pack: AvatarPackRecord;
  oversizeWarning: boolean;
  renamedFrom?: string;
}

// Pure deterministic SHA-256 so integrity checks work identically in Node & all WebViews
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Hex(bytes: Uint8Array): string {
  const bitLenHi = Math.floor((bytes.byteLength * 8) / 0x100000000);
  const bitLenLo = (bytes.byteLength * 8) >>> 0;
  const paddedLen = Math.ceil((bytes.byteLength + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes, 0);
  padded[bytes.byteLength] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 8, bitLenHi, false);
  dv.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = dv.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

function extensionForMime(mimeType: string, fallback = 'bin'): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('png')) return 'png';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('zip')) return 'zip';
  if (lower.includes('gltf-binary')) return 'vrm';
  return fallback;
}

function sanitizeFileSegment(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9가-힣._-]/g, '');
  return cleaned.slice(0, 64) || fallback;
}

function normalizeZipPath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/');
}

export function resolveUniqueAvatarName(baseName: string, existingNames: string[]): { name: string; renamedFrom?: string } {
  const trimmed = baseName.trim() || '가져온 아바타';
  const lowerExisting = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  if (!lowerExisting.has(trimmed.toLowerCase())) {
    return { name: trimmed };
  }
  let suffix = 2;
  while (lowerExisting.has(`${trimmed} ${suffix}`.toLowerCase())) {
    suffix += 1;
  }
  return {
    name: `${trimmed} ${suffix}`,
    renamedFrom: trimmed,
  };
}

function assertValidAvatarType(value: unknown): asserts value is AvatarType {
  if (value !== 'static' && value !== 'live2d' && value !== 'spine' && value !== 'vrm') {
    throw new AvatarPackTransferError('INVALID_MANIFEST', '지원하지 않는 아바타 형식입니다.');
  }
}

function validateAndGetAssetBytes(
  files: Map<string, Uint8Array>,
  ref: CompanionPackAssetRef,
  label: string
): Uint8Array {
  if (!ref || typeof ref.path !== 'string' || !ref.path.trim()) {
    throw new AvatarPackTransferError('INVALID_MANIFEST', `${label} 자산 경로가 매니페스트에 누락되었습니다.`);
  }
  const normalizedPath = normalizeZipPath(ref.path);
  const bytes = files.get(normalizedPath);
  if (!bytes || bytes.byteLength === 0) {
    throw new AvatarPackTransferError('MISSING_ASSET', `${label} 자산 파일이 누락되었습니다: ${ref.path}`);
  }
  if (typeof ref.byteLength === 'number' && bytes.byteLength !== ref.byteLength) {
    throw new AvatarPackTransferError(
      'CORRUPTED_ASSET',
      `${label} 자산 크기가 일치하지 않습니다: ${ref.path}`
    );
  }
  if (typeof ref.sha256 === 'string' && ref.sha256.trim()) {
    const actual = sha256Hex(bytes);
    if (actual !== ref.sha256.trim().toLowerCase()) {
      throw new AvatarPackTransferError(
        'CORRUPTED_ASSET',
        `${label} 자산 무결성 해시가 일치하지 않습니다: ${ref.path}`
      );
    }
  }
  return bytes;
}

export async function exportAvatarPackToZipBytes(
  storage: CompanionStorageService,
  packId: string
): Promise<ExportAvatarPackResult> {
  const pack = await storage.getAvatarPack(packId);
  if (!pack) {
    throw new AvatarPackTransferError('PACK_NOT_FOUND', '내보낼 아바타 팩을 찾을 수 없습니다.');
  }

  const zipEntries: Record<string, Uint8Array> = {};
  const assets: CompanionPackManifest['assets'] = {};

  if (pack.thumbnailBlobKey) {
    const thumbRec = await storage.readBlobBytes(pack.thumbnailBlobKey);
    if (thumbRec && thumbRec.bytes.byteLength > 0) {
      const mimeType = thumbRec.mimeType || pack.thumbnailMimeType || 'image/png';
      const thumbPath = `assets/thumbnail.${extensionForMime(mimeType, 'png')}`;
      zipEntries[thumbPath] = thumbRec.bytes;
      assets.thumbnail = {
        path: thumbPath,
        mimeType,
        byteLength: thumbRec.bytes.byteLength,
        sha256: sha256Hex(thumbRec.bytes),
      };
    }
  }

  if (pack.avatarType === 'static') {
    const expressionRefs: CompanionPackExpressionAssetRef[] = [];
    for (const [moodKey, expr] of Object.entries(pack.expressions ?? {})) {
      const rec = await storage.readBlobBytes(expr.blobKey);
      if (!rec || rec.bytes.byteLength === 0) {
        throw new AvatarPackTransferError(
          'MISSING_ASSET',
          `표정 이미지 데이터를 읽을 수 없습니다: ${expr.label || moodKey}`
        );
      }
      const mimeType = rec.mimeType || expr.mimeType || 'image/webp';
      const safeKey = sanitizeFileSegment(moodKey, 'expr');
      const assetPath = `assets/expressions/${safeKey}.${extensionForMime(mimeType, 'webp')}`;
      zipEntries[assetPath] = rec.bytes;
      expressionRefs.push({
        moodKey,
        label: expr.label,
        path: assetPath,
        mimeType,
        byteLength: rec.bytes.byteLength,
        width: expr.width,
        height: expr.height,
        source: expr.source,
        sha256: sha256Hex(rec.bytes),
      });
    }
    assets.expressions = expressionRefs;
  } else {
    if (!pack.archiveBlobKey) {
      throw new AvatarPackTransferError('MISSING_ASSET', '아바타 원본 바이너리 데이터를 찾을 수 없습니다.');
    }
    const archiveRec = await storage.readBlobBytes(pack.archiveBlobKey);
    if (!archiveRec || archiveRec.bytes.byteLength === 0) {
      throw new AvatarPackTransferError('MISSING_ASSET', '아바타 원본 바이너리를 불러오지 못했습니다.');
    }
    const mimeType =
      archiveRec.mimeType ||
      (pack.avatarType === 'vrm' ? 'model/gltf-binary' : 'application/zip');
    const archivePath = pack.avatarType === 'vrm' ? 'assets/model.vrm' : 'assets/archive.zip';
    zipEntries[archivePath] = archiveRec.bytes;
    assets.archive = {
      path: archivePath,
      mimeType,
      byteLength: archiveRec.bytes.byteLength,
      sha256: sha256Hex(archiveRec.bytes),
    };
  }

  const manifest: CompanionPackManifest = {
    schemaVersion: COMPANION_PACK_SCHEMA_VERSION,
    format: COMPANION_PACK_FORMAT,
    exportedAt: new Date().toISOString(),
    pack: {
      name: pack.name,
      avatarType: pack.avatarType,
      ...(pack.basePrompt ? { basePrompt: pack.basePrompt } : {}),
      ...(typeof pack.fixedSeed === 'number' ? { fixedSeed: pack.fixedSeed } : {}),
      ...(pack.customMoodLabels ? { customMoodLabels: pack.customMoodLabels } : {}),
      ...(pack.archiveFileName ? { archiveFileName: pack.archiveFileName } : {}),
      ...(pack.live2dMeta ? { live2dMeta: pack.live2dMeta } : {}),
      ...(pack.moodBindings ? { moodBindings: pack.moodBindings } : {}),
      ...(pack.live2dQuickActions ? { live2dQuickActions: pack.live2dQuickActions } : {}),
      ...(pack.gimmickDisplayLabels ? { gimmickDisplayLabels: pack.gimmickDisplayLabels } : {}),
      ...(pack.viewerTransform ? { viewerTransform: pack.viewerTransform } : {}),
      ...(pack.spineMeta ? { spineMeta: pack.spineMeta } : {}),
      ...(pack.spineMoodBindings ? { spineMoodBindings: pack.spineMoodBindings } : {}),
      ...(pack.vrmMeta ? { vrmMeta: pack.vrmMeta } : {}),
      ...(pack.vrmMoodBindings ? { vrmMoodBindings: pack.vrmMoodBindings } : {}),
    },
    assets,
  };

  zipEntries[COMPANION_PACK_MANIFEST_FILE] = new TextEncoder().encode(JSON.stringify(manifest, null, 2));
  const zipBytes = zipSync(zipEntries, { level: 6 });
  const safeBase = sanitizeFileSegment(pack.name, `avatar-${pack.avatarType}`);
  const fileName = `${safeBase}-${pack.avatarType}-pack.zip`;

  return { zipBytes, fileName, manifest };
}

export async function importAvatarPackFromZipBytes(
  storage: CompanionStorageService,
  zipBytes: Uint8Array,
  opts?: { overrideName?: string }
): Promise<ImportAvatarPackResult> {
  if (!zipBytes || zipBytes.byteLength === 0) {
    throw new AvatarPackTransferError('INVALID_ZIP', '아바타 팩 ZIP 데이터가 비어 있습니다.');
  }

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(zipBytes);
  } catch (err) {
    throw new AvatarPackTransferError(
      'INVALID_ZIP',
      `아바타 팩 ZIP 압축을 풀 수 없습니다: ${err instanceof Error ? err.message : '알 수 없는 오류'}`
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

  const manifestKey = Array.from(files.keys())
    .filter((k) => k === COMPANION_PACK_MANIFEST_FILE || k.endsWith(`/${COMPANION_PACK_MANIFEST_FILE}`))
    .sort((a, b) => a.split('/').length - b.split('/').length)[0];

  if (!manifestKey) {
    throw new AvatarPackTransferError(
      'MISSING_MANIFEST',
      '압축 파일 안에서 companion-pack.json 매니페스트를 찾을 수 없습니다.'
    );
  }

  const manifestDir = manifestKey.includes('/') ? manifestKey.slice(0, manifestKey.lastIndexOf('/')) : '';
  const resolveAssetPath = (relPath: string): string => {
    const cleanRel = normalizeZipPath(relPath);
    if (files.has(cleanRel)) return cleanRel;
    return manifestDir ? normalizeZipPath(`${manifestDir}/${cleanRel}`) : cleanRel;
  };

  let manifest: CompanionPackManifest;
  try {
    const rawText = new TextDecoder('utf-8').decode(files.get(manifestKey)!);
    manifest = JSON.parse(rawText) as CompanionPackManifest;
  } catch (err) {
    throw new AvatarPackTransferError(
      'INVALID_MANIFEST',
      `companion-pack.json 구문을 해석할 수 없습니다: ${err instanceof Error ? err.message : 'JSON 오류'}`
    );
  }

  if (
    !manifest ||
    typeof manifest !== 'object' ||
    manifest.format !== COMPANION_PACK_FORMAT ||
    manifest.schemaVersion !== COMPANION_PACK_SCHEMA_VERSION ||
    !manifest.pack ||
    typeof manifest.pack !== 'object' ||
    !manifest.assets ||
    typeof manifest.assets !== 'object'
  ) {
    throw new AvatarPackTransferError(
      'INVALID_MANIFEST',
      'companion-pack.json 매니페스트 형식이 올바르지 않습니다.'
    );
  }

  assertValidAvatarType(manifest.pack.avatarType);
  if (typeof manifest.pack.name !== 'string' || !manifest.pack.name.trim()) {
    throw new AvatarPackTransferError('INVALID_MANIFEST', '매니페스트에 아바타 이름이 비어 있습니다.');
  }

  const existingPacks = await storage.listAvatarPacks();
  const desiredBaseName = opts?.overrideName?.trim() || manifest.pack.name.trim();
  const { name: finalName, renamedFrom } = resolveUniqueAvatarName(
    desiredBaseName,
    existingPacks.map((p) => p.name)
  );

  const newPackId = `avatar-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date().toISOString();
  const allocatedKeys: string[] = [];

  try {
    let thumbnailBlobKey: string | undefined;
    let thumbnailByteLength: number | undefined;
    let thumbnailMimeType: string | undefined;

    if (manifest.assets.thumbnail) {
      const thumbRef = {
        ...manifest.assets.thumbnail,
        path: resolveAssetPath(manifest.assets.thumbnail.path),
      };
      const thumbBytes = validateAndGetAssetBytes(files, thumbRef, '썸네일');
      const savedThumb = await storage.saveManagedBlob(
        thumbBytes,
        thumbRef.mimeType || 'image/png',
        { ownerType: 'avatar-thumb', ownerId: newPackId }
      );
      allocatedKeys.push(savedThumb.blobKey);
      thumbnailBlobKey = savedThumb.blobKey;
      thumbnailByteLength = savedThumb.byteLength;
      thumbnailMimeType = thumbRef.mimeType || 'image/png';
    }

    if (manifest.pack.avatarType === 'static') {
      const exprRefs = Array.isArray(manifest.assets.expressions) ? manifest.assets.expressions : [];
      const expressions: Record<string, StaticExpressionAsset> = {};

      for (const rawRef of exprRefs) {
        if (!rawRef || typeof rawRef.moodKey !== 'string' || !rawRef.moodKey.trim()) {
          throw new AvatarPackTransferError('INVALID_MANIFEST', '표정 자산의 moodKey가 비어 있습니다.');
        }
        const resolvedRef = { ...rawRef, path: resolveAssetPath(rawRef.path) };
        const exprBytes = validateAndGetAssetBytes(files, resolvedRef, `표정 ${rawRef.label || rawRef.moodKey}`);
        const saved = await storage.saveManagedBlob(
          exprBytes,
          resolvedRef.mimeType || 'image/webp',
          { ownerType: 'avatar-expression', ownerId: newPackId }
        );
        allocatedKeys.push(saved.blobKey);
        const moodKey = rawRef.moodKey.trim().toLowerCase();
        expressions[moodKey] = {
          moodKey,
          label: (rawRef.label || moodKey).trim(),
          blobKey: saved.blobKey,
          mimeType: resolvedRef.mimeType || 'image/webp',
          byteLength: saved.byteLength,
          width: rawRef.width,
          height: rawRef.height,
          source: rawRef.source || 'upload',
          updatedAt: now,
        };
      }

      const record: AvatarPackRecord = {
        id: newPackId,
        name: finalName,
        avatarType: 'static',
        createdAt: now,
        updatedAt: now,
        thumbnailBlobKey,
        thumbnailByteLength,
        thumbnailMimeType,
        totalBytes: 0,
        oversizeWarning: false,
        expressions,
        customMoodLabels: manifest.pack.customMoodLabels ?? {},
        basePrompt: manifest.pack.basePrompt ?? '',
        fixedSeed: manifest.pack.fixedSeed,
      };
      const committed = await storage.commitAvatarPackRecord(record);
      return {
        pack: committed,
        oversizeWarning: committed.totalBytes > AVATAR_PACK_OVERSIZE_BYTES,
        renamedFrom,
      };
    }

    // Archive-backed avatars: live2d, spine, vrm
    if (!manifest.assets.archive) {
      throw new AvatarPackTransferError('MISSING_ASSET', '아바타 원본 바이너리 자산이 매니페스트에 없습니다.');
    }
    const archiveRef = {
      ...manifest.assets.archive,
      path: resolveAssetPath(manifest.assets.archive.path),
    };
    const archiveBytes = validateAndGetAssetBytes(files, archiveRef, '아바타 원본');

    let live2dMeta = manifest.pack.live2dMeta;
    let moodBindings = manifest.pack.moodBindings;
    let spineMeta = manifest.pack.spineMeta;
    let spineMoodBindings = manifest.pack.spineMoodBindings;
    let vrmMeta = manifest.pack.vrmMeta;
    let vrmMoodBindings = manifest.pack.vrmMoodBindings;

    if (manifest.pack.avatarType === 'live2d') {
      try {
        const parsed = parseLive2dZipBytes(archiveBytes, {
          modelJsonPath: manifest.pack.live2dMeta?.modelJsonPath,
        });
        live2dMeta = parsed.metadata;
        moodBindings = manifest.pack.moodBindings ?? parsed.suggestedMoodBindings;
      } catch (err) {
        throw new AvatarPackTransferError(
          'CORRUPTED_ASSET',
          err instanceof Error ? `Live2D 모델 검증 실패: ${err.message}` : 'Live2D 모델 검증에 실패했습니다.'
        );
      }
    } else if (manifest.pack.avatarType === 'spine') {
      try {
        const parsed = parseSpineZipBytes(archiveBytes);
        spineMeta = parsed.metadata;
        spineMoodBindings = manifest.pack.spineMoodBindings ?? parsed.suggestedMoodBindings;
      } catch (err) {
        throw new AvatarPackTransferError(
          'CORRUPTED_ASSET',
          err instanceof Error ? `Spine 모델 검증 실패: ${err.message}` : 'Spine 모델 검증에 실패했습니다.'
        );
      }
    } else if (manifest.pack.avatarType === 'vrm') {
      try {
        const parsed = parseVrmBytes(archiveBytes, manifest.pack.archiveFileName || 'model.vrm');
        vrmMeta = parsed.metadata;
        vrmMoodBindings = manifest.pack.vrmMoodBindings ?? parsed.suggestedMoodBindings;
      } catch (err) {
        throw new AvatarPackTransferError(
          'CORRUPTED_ASSET',
          err instanceof Error ? `VRM 모델 검증 실패: ${err.message}` : 'VRM 모델 검증에 실패했습니다.'
        );
      }
    }

    const savedArchive = await storage.saveManagedBlob(
      archiveBytes,
      archiveRef.mimeType || (manifest.pack.avatarType === 'vrm' ? 'model/gltf-binary' : 'application/zip'),
      { ownerType: 'avatar-archive', ownerId: newPackId }
    );
    allocatedKeys.push(savedArchive.blobKey);

    const record: AvatarPackRecord = {
      id: newPackId,
      name: finalName,
      avatarType: manifest.pack.avatarType,
      createdAt: now,
      updatedAt: now,
      thumbnailBlobKey,
      thumbnailByteLength,
      thumbnailMimeType,
      archiveBlobKey: savedArchive.blobKey,
      archiveByteLength: savedArchive.byteLength,
      archiveFileName:
        manifest.pack.archiveFileName ||
        (manifest.pack.avatarType === 'vrm' ? `${finalName}.vrm` : `${finalName}.zip`),
      ...(live2dMeta ? { live2dMeta } : {}),
      ...(moodBindings ? { moodBindings } : {}),
      ...(manifest.pack.live2dQuickActions ? { live2dQuickActions: manifest.pack.live2dQuickActions } : {}),
      ...(manifest.pack.gimmickDisplayLabels ? { gimmickDisplayLabels: manifest.pack.gimmickDisplayLabels } : {}),
      ...(manifest.pack.viewerTransform ? { viewerTransform: manifest.pack.viewerTransform } : {}),
      ...(spineMeta ? { spineMeta } : {}),
      ...(spineMoodBindings ? { spineMoodBindings } : {}),
      ...(vrmMeta ? { vrmMeta } : {}),
      ...(vrmMoodBindings ? { vrmMoodBindings } : {}),
      totalBytes: 0,
      oversizeWarning: false,
    };

    const committed = await storage.commitAvatarPackRecord(record);
    return {
      pack: committed,
      oversizeWarning: committed.totalBytes > AVATAR_PACK_OVERSIZE_BYTES,
      renamedFrom,
    };
  } catch (err) {
    // Immediate 0-byte reclamation rollback so no orphaned bytes or keys remain
    for (const key of allocatedKeys) {
      try {
        await storage.reclaimBlobKey(key);
      } catch {
        // Continue reclaiming remaining keys even if one fails
      }
    }
    if (err instanceof AvatarPackTransferError) {
      throw err;
    }
    throw new AvatarPackTransferError(
      'STORAGE_WRITE_FAILED',
      err instanceof Error ? err.message : '아바타 팩을 저장하는 중 오류가 발생했습니다.'
    );
  }
}

export function triggerAvatarPackDownload(zipBytes: Uint8Array, fileName: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([zipBytes.slice()], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
