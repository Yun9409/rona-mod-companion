import { normalizeVtsInitialViewerTransform } from '../avatars/vtsPackParser.ts';
import {
  AVATAR_PACK_OVERSIZE_BYTES,
  DEFAULT_STAGE_SETTINGS,
  type ActiveCompanionState,
  type AvatarPackRecord,
  type BlobManifestEntry,
  type CompanionCharacter,
  type CompanionStageSettings,
  type CubismCoreMeta,
  type DialogueMessage,
  type Live2dMoodBinding,
  type Live2dPackMetadata,
  type SpineMoodBinding,
  type SpinePackMetadata,
  type SpineRuntimeMeta,
  type StaticExpressionAsset,
  type StorageUsageItem,
  type StorageUsageSummary,
  type VrmMoodBinding,
  type VrmPackMetadata,
} from '../types/companion.ts';

export const COMPANION_STORAGE_SCOPE = 'app' as const;
export const KEY_AVATARS_INDEX = 'companion:avatars:index';
export const KEY_BLOB_FREELIST = 'companion:blob:freelist';
export const KEY_BLOB_SEQ = 'companion:blob:seq';
export const KEY_BLOB_MANIFEST = 'companion:blob:manifest';
export const KEY_CUBISM_CORE_BLOB = 'companion:blob:cubism-core';
export const KEY_CUBISM_CORE_META = 'companion:meta:cubism-core';
export const KEY_SPINE_RUNTIME_BLOB = 'companion:blob:spine-runtime';
export const KEY_SPINE_RUNTIME_META = 'companion:meta:spine-runtime';
export const KEY_LOCAL_CHARACTERS = 'companion:characters:local';
export const KEY_STAGE_SETTINGS = 'companion:settings';
export const KEY_ACTIVE_STATE = 'companion:active:state';
export const KEY_CHAT_PREFIX = 'companion:chat:history:';
export const KEY_AVATAR_META_PREFIX = 'companion:avatar:meta:';
export const BLOB_ITEM_PREFIX = 'companion:blob:item:';

export interface CompanionStorageBlobRecord {
  dataBase64?: string;
  dataBuffer?: ArrayBuffer;
  byteLength?: number;
  mimeType: string;
}

export interface CompanionStorageDriver {
  get<T = unknown>(key: string, opts?: { scope?: 'app' | 'shared' }): Promise<T | null>;
  set(key: string, value: unknown, opts?: { scope?: 'app' | 'shared' }): Promise<void>;
  remove(key: string, opts?: { scope?: 'app' | 'shared' }): Promise<void>;
  keys(opts?: { scope?: 'app' | 'shared' }): Promise<string[]>;
  getBlob(key: string, opts?: { scope?: 'app' | 'shared' }): Promise<CompanionStorageBlobRecord | null>;
  setBlob(
    key: string,
    data: string | ArrayBuffer | Uint8Array | Blob,
    mimeType?: string,
    opts?: { scope?: 'app' | 'shared' }
  ): Promise<void>;
}

const APP_SCOPE_OPTS = { scope: COMPANION_STORAGE_SCOPE } as const;

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.slice(base64.indexOf(',') + 1) : base64;
  if (!clean) return new Uint8Array(0);
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return '';
  if (typeof btoa === 'function') {
    let bin = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      bin += String.fromCharCode(...slice);
    }
    return btoa(bin);
  }
  return Buffer.from(bytes).toString('base64');
}

function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function createMemoryStorageDriver(): CompanionStorageDriver & {
  kv: Map<string, unknown>;
  blobs: Map<string, { bytes: Uint8Array; mimeType: string }>;
} {
  const kv = new Map<string, unknown>();
  const blobs = new Map<string, { bytes: Uint8Array; mimeType: string }>();

  return {
    kv,
    blobs,
    async get<T = unknown>(key: string): Promise<T | null> {
      return kv.has(key) ? (structuredClone(kv.get(key)) as T) : null;
    },
    async set(key: string, value: unknown): Promise<void> {
      kv.set(key, structuredClone(value));
    },
    async remove(key: string): Promise<void> {
      // Mirrors RONA-AI host behavior: removes STORE_KV only, never touches STORE_BLOBS.
      kv.delete(key);
    },
    async keys(): Promise<string[]> {
      return Array.from(kv.keys());
    },
    async getBlob(key: string): Promise<CompanionStorageBlobRecord | null> {
      const found = blobs.get(key);
      if (!found) return null;
      const copy = found.bytes.slice();
      return {
        dataBuffer: copy.buffer,
        dataBase64: uint8ArrayToBase64(copy),
        byteLength: copy.byteLength,
        mimeType: found.mimeType,
      };
    },
    async setBlob(
      key: string,
      data: string | ArrayBuffer | Uint8Array | Blob,
      mimeType = 'application/octet-stream'
    ): Promise<void> {
      let bytes: Uint8Array;
      if (data instanceof Uint8Array) {
        bytes = data.slice();
      } else if (data instanceof ArrayBuffer) {
        bytes = new Uint8Array(data.slice(0));
      } else if (typeof Blob !== 'undefined' && data instanceof Blob) {
        bytes = new Uint8Array(await data.arrayBuffer());
      } else if (typeof data === 'string') {
        bytes = base64ToUint8Array(data);
      } else {
        bytes = new Uint8Array(0);
      }
      blobs.set(key, { bytes, mimeType });
    },
  };
}

export function createHostStorageDriver(): CompanionStorageDriver {
  if (typeof window !== 'undefined' && window.rona?.storage) {
    return window.rona.storage;
  }
  return createMemoryStorageDriver();
}

export class CompanionStorageService {
  private readonly driver: CompanionStorageDriver;

  constructor(driver?: CompanionStorageDriver) {
    this.driver = driver ?? createHostStorageDriver();
  }

  private async readManifest(): Promise<Record<string, BlobManifestEntry>> {
    const raw = await this.driver.get<Record<string, BlobManifestEntry>>(KEY_BLOB_MANIFEST, APP_SCOPE_OPTS);
    return raw && typeof raw === 'object' ? { ...raw } : {};
  }

  private async writeManifest(manifest: Record<string, BlobManifestEntry>): Promise<void> {
    await this.driver.set(KEY_BLOB_MANIFEST, manifest, APP_SCOPE_OPTS);
  }

  async getBlobFreelist(): Promise<string[]> {
    const raw = await this.driver.get<string[]>(KEY_BLOB_FREELIST, APP_SCOPE_OPTS);
    return Array.isArray(raw) ? raw.filter((k) => typeof k === 'string' && k.startsWith(BLOB_ITEM_PREFIX)) : [];
  }

  private async saveBlobFreelist(list: string[]): Promise<void> {
    const unique = Array.from(new Set(list.filter((k) => k.startsWith(BLOB_ITEM_PREFIX))));
    await this.driver.set(KEY_BLOB_FREELIST, unique, APP_SCOPE_OPTS);
  }

  private async allocateBlobKey(): Promise<string> {
    const freelist = await this.getBlobFreelist();
    if (freelist.length > 0) {
      const reused = freelist.shift()!;
      await this.saveBlobFreelist(freelist);
      return reused;
    }
    const prevSeq = await this.driver.get<number>(KEY_BLOB_SEQ, APP_SCOPE_OPTS);
    const nextSeq = typeof prevSeq === 'number' && Number.isFinite(prevSeq) && prevSeq >= 0 ? Math.floor(prevSeq) + 1 : 1;
    await this.driver.set(KEY_BLOB_SEQ, nextSeq, APP_SCOPE_OPTS);
    return `${BLOB_ITEM_PREFIX}${nextSeq}`;
  }

  async saveManagedBlob(
    bytes: Uint8Array,
    mimeType: string,
    owner: { ownerType: BlobManifestEntry['ownerType']; ownerId: string }
  ): Promise<{ blobKey: string; byteLength: number }> {
    const blobKey = await this.allocateBlobKey();
    await this.driver.setBlob(blobKey, bytes, mimeType || 'application/octet-stream', APP_SCOPE_OPTS);
    const manifest = await this.readManifest();
    manifest[blobKey] = {
      blobKey,
      byteLength: bytes.byteLength,
      mimeType: mimeType || 'application/octet-stream',
      ownerType: owner.ownerType,
      ownerId: owner.ownerId,
      updatedAt: new Date().toISOString(),
    };
    await this.writeManifest(manifest);
    return { blobKey, byteLength: bytes.byteLength };
  }

  async readBlobBytes(blobKey: string): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
    const rec = await this.driver.getBlob(blobKey, APP_SCOPE_OPTS);
    if (!rec) return null;
    let bytes: Uint8Array;
    if (rec.dataBuffer instanceof ArrayBuffer) {
      bytes = new Uint8Array(rec.dataBuffer);
    } else if (typeof rec.dataBase64 === 'string' && rec.dataBase64.length > 0) {
      bytes = base64ToUint8Array(rec.dataBase64);
    } else {
      bytes = new Uint8Array(0);
    }
    if (bytes.byteLength === 0) return null;
    return {
      bytes,
      mimeType: rec.mimeType || 'application/octet-stream',
    };
  }

  /**
   * 0-byte reclaim protocol:
   * 1) Overwrite STORE_BLOBS entry with 0 bytes so IndexedDB reclaims space
   * 2) Return reusable item key to companion:blob:freelist
   * 3) Remove entry from blob manifest
   */
  async reclaimBlobKey(blobKey: string): Promise<number> {
    if (!blobKey) return 0;
    const manifest = await this.readManifest();
    const prevBytes = manifest[blobKey]?.byteLength ?? 0;

    // 1) Overwrite with 0 bytes
    await this.driver.setBlob(blobKey, new Uint8Array(0), 'application/octet-stream', APP_SCOPE_OPTS);

    // 2) Return to freelist if managed item key
    if (blobKey.startsWith(BLOB_ITEM_PREFIX)) {
      const freelist = await this.getBlobFreelist();
      if (!freelist.includes(blobKey)) {
        freelist.push(blobKey);
        await this.saveBlobFreelist(freelist);
      }
    }

    // 3) Remove from manifest
    if (manifest[blobKey]) {
      delete manifest[blobKey];
      await this.writeManifest(manifest);
    }
    return prevBytes;
  }

  async listAvatarPacks(): Promise<AvatarPackRecord[]> {
    const raw = await this.driver.get<AvatarPackRecord[]>(KEY_AVATARS_INDEX, APP_SCOPE_OPTS);
    return Array.isArray(raw) ? raw : [];
  }

  async getAvatarPack(packId: string): Promise<AvatarPackRecord | null> {
    const all = await this.listAvatarPacks();
    return all.find((item) => item.id === packId) ?? null;
  }

  private async saveAvatarPacksIndex(packs: AvatarPackRecord[]): Promise<void> {
    await this.driver.set(KEY_AVATARS_INDEX, packs, APP_SCOPE_OPTS);
  }

  private computeAvatarPackBytes(pack: AvatarPackRecord): number {
    let total = pack.thumbnailByteLength ?? 0;
    if (pack.avatarType === 'live2d' || pack.avatarType === 'spine' || pack.avatarType === 'vrm') {
      total += pack.archiveByteLength ?? 0;
    } else if (pack.expressions) {
      for (const expr of Object.values(pack.expressions)) {
        total += expr.byteLength ?? 0;
      }
    }
    return total;
  }

  async commitAvatarPackRecord(pack: AvatarPackRecord): Promise<AvatarPackRecord> {
    const normalized: AvatarPackRecord = {
      ...pack,
      totalBytes: this.computeAvatarPackBytes(pack),
      oversizeWarning: this.computeAvatarPackBytes(pack) > AVATAR_PACK_OVERSIZE_BYTES,
    };
    const all = await this.listAvatarPacks();
    all.unshift(normalized);
    await this.saveAvatarPacksIndex(all);
    return normalized;
  }

  async createStaticAvatarPack(input: {
    name: string;
    basePrompt?: string;
    fixedSeed?: number;
  }): Promise<AvatarPackRecord> {
    const now = new Date().toISOString();
    const pack: AvatarPackRecord = {
      id: createId('avatar'),
      name: input.name.trim() || '새 정적 아바타',
      avatarType: 'static',
      createdAt: now,
      updatedAt: now,
      totalBytes: 0,
      oversizeWarning: false,
      expressions: {},
      customMoodLabels: {},
      basePrompt: input.basePrompt?.trim() || '',
      fixedSeed: typeof input.fixedSeed === 'number' && Number.isFinite(input.fixedSeed)
        ? Math.floor(input.fixedSeed)
        : Math.floor(100000 + Math.random() * 899999),
    };
    const all = await this.listAvatarPacks();
    all.unshift(pack);
    await this.saveAvatarPacksIndex(all);
    return pack;
  }

  async updateAvatarPackMeta(
    packId: string,
    patch: Partial<
      Pick<
        AvatarPackRecord,
        | 'name'
        | 'basePrompt'
        | 'fixedSeed'
        | 'customMoodLabels'
        | 'live2dMeta'
        | 'moodBindings'
        | 'live2dQuickActions'
        | 'gimmickDisplayLabels'
        | 'viewerTransform'
        | 'spineMoodBindings'
        | 'vrmMoodBindings'
      >
    >
  ): Promise<AvatarPackRecord | null> {
    const all = await this.listAvatarPacks();
    const idx = all.findIndex((p) => p.id === packId);
    if (idx === -1) return null;
    const updated: AvatarPackRecord = {
      ...all[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    all[idx] = updated;
    await this.saveAvatarPacksIndex(all);
    return updated;
  }

  async upsertStaticExpression(input: {
    packId: string;
    moodKey: string;
    label: string;
    bytes: Uint8Array;
    mimeType: string;
    width?: number;
    height?: number;
    source: StaticExpressionAsset['source'];
  }): Promise<AvatarPackRecord> {
    const all = await this.listAvatarPacks();
    const idx = all.findIndex((p) => p.id === input.packId);
    if (idx === -1) {
      throw new Error('대상 아바타를 찾을 수 없습니다.');
    }
    const target = all[idx];
    if (target.avatarType !== 'static') {
      throw new Error('정적 표정 아바타에만 표정 이미지를 등록할 수 있습니다.');
    }
    const normalizedMood = input.moodKey.trim().toLowerCase();
    const expressions = { ...target.expressions };
    const previous = expressions[normalizedMood];

    // Save new blob first (reusing freelist if available), then reclaim previous key
    const saved = await this.saveManagedBlob(input.bytes, input.mimeType, {
      ownerType: 'avatar-expression',
      ownerId: target.id,
    });
    if (previous?.blobKey) {
      await this.reclaimBlobKey(previous.blobKey);
    }

    const now = new Date().toISOString();
    expressions[normalizedMood] = {
      moodKey: normalizedMood,
      label: input.label.trim() || normalizedMood,
      blobKey: saved.blobKey,
      mimeType: input.mimeType,
      byteLength: saved.byteLength,
      width: input.width,
      height: input.height,
      source: input.source,
      updatedAt: now,
    };

    const customMoodLabels = { ...target.customMoodLabels };
    if (input.label.trim()) {
      customMoodLabels[normalizedMood] = input.label.trim();
    }

    const nextPack: AvatarPackRecord = {
      ...target,
      expressions,
      customMoodLabels,
      updatedAt: now,
    };
    nextPack.totalBytes = this.computeAvatarPackBytes(nextPack);
    nextPack.oversizeWarning = nextPack.totalBytes > AVATAR_PACK_OVERSIZE_BYTES;

    all[idx] = nextPack;
    await this.saveAvatarPacksIndex(all);
    return nextPack;
  }

  async deleteStaticExpression(packId: string, moodKey: string): Promise<AvatarPackRecord | null> {
    const all = await this.listAvatarPacks();
    const idx = all.findIndex((p) => p.id === packId);
    if (idx === -1) return null;
    const target = all[idx];
    const normalizedMood = moodKey.trim().toLowerCase();
    const expressions = { ...target.expressions };
    const existing = expressions[normalizedMood];
    if (!existing) return target;

    // 1) 0-byte overwrite + 2) freelist return
    await this.reclaimBlobKey(existing.blobKey);

    // 3) Update index & remove per-expression metadata if any
    delete expressions[normalizedMood];
    const nextPack: AvatarPackRecord = {
      ...target,
      expressions,
      updatedAt: new Date().toISOString(),
    };
    nextPack.totalBytes = this.computeAvatarPackBytes(nextPack);
    nextPack.oversizeWarning = nextPack.totalBytes > AVATAR_PACK_OVERSIZE_BYTES;
    all[idx] = nextPack;
    await this.saveAvatarPacksIndex(all);
    await this.driver.remove(`${KEY_AVATAR_META_PREFIX}${packId}:${normalizedMood}`, APP_SCOPE_OPTS);
    return nextPack;
  }

  async createLive2dAvatarPack(input: {
    name: string;
    zipBytes: Uint8Array;
    archiveFileName: string;
    live2dMeta: Live2dPackMetadata;
    moodBindings: Record<string, Live2dMoodBinding>;
    thumbnailBytes?: Uint8Array;
    thumbnailMimeType?: string;
  }): Promise<AvatarPackRecord> {
    const id = createId('avatar');
    const now = new Date().toISOString();

    // Atomic single-zip storage (never split internal Live2D files)
    const archiveSaved = await this.saveManagedBlob(input.zipBytes, 'application/zip', {
      ownerType: 'avatar-archive',
      ownerId: id,
    });

    let thumbnailBlobKey: string | undefined;
    let thumbnailByteLength: number | undefined;
    let thumbnailMimeType: string | undefined;
    if (input.thumbnailBytes && input.thumbnailBytes.byteLength > 0) {
      const thumbSaved = await this.saveManagedBlob(
        input.thumbnailBytes,
        input.thumbnailMimeType || 'image/png',
        { ownerType: 'avatar-thumb', ownerId: id }
      );
      thumbnailBlobKey = thumbSaved.blobKey;
      thumbnailByteLength = thumbSaved.byteLength;
      thumbnailMimeType = input.thumbnailMimeType || 'image/png';
    }

    const totalBytes = archiveSaved.byteLength + (thumbnailByteLength ?? 0);
    const vtsInit = input.live2dMeta.vtsMeta?.initialTransform;
    const initialViewerTransform = vtsInit
      ? normalizeVtsInitialViewerTransform(vtsInit)
      : undefined;
    const initialGimmickLabels =
      input.live2dMeta.suggestedGimmickLabels &&
      Object.keys(input.live2dMeta.suggestedGimmickLabels).length > 0
        ? { ...input.live2dMeta.suggestedGimmickLabels }
        : undefined;

    const pack: AvatarPackRecord = {
      id,
      name: input.name.trim() || input.archiveFileName.replace(/\.zip$/i, '') || 'Live2D 아바타',
      avatarType: 'live2d',
      createdAt: now,
      updatedAt: now,
      thumbnailBlobKey,
      thumbnailByteLength,
      thumbnailMimeType,
      archiveBlobKey: archiveSaved.blobKey,
      archiveByteLength: archiveSaved.byteLength,
      archiveFileName: input.archiveFileName,
      live2dMeta: input.live2dMeta,
      moodBindings: input.moodBindings,
      ...(input.live2dMeta.quickActions ? { live2dQuickActions: input.live2dMeta.quickActions } : {}),
      ...(initialGimmickLabels ? { gimmickDisplayLabels: initialGimmickLabels } : {}),
      ...(initialViewerTransform ? { viewerTransform: initialViewerTransform } : {}),
      totalBytes,
      oversizeWarning: totalBytes > AVATAR_PACK_OVERSIZE_BYTES,
    };

    const all = await this.listAvatarPacks();
    all.unshift(pack);
    await this.saveAvatarPacksIndex(all);
    return pack;
  }

  async replaceLive2dArchiveZip(
    packId: string,
    zipBytes: Uint8Array,
    live2dMeta: Live2dPackMetadata
  ): Promise<AvatarPackRecord | null> {
    const all = await this.listAvatarPacks();
    const idx = all.findIndex((p) => p.id === packId);
    if (idx === -1) return null;
    const target = all[idx];
    if (target.avatarType !== 'live2d') return target;

    const archiveSaved = await this.saveManagedBlob(zipBytes, 'application/zip', {
      ownerType: 'avatar-archive',
      ownerId: target.id,
    });
    if (target.archiveBlobKey) {
      await this.reclaimBlobKey(target.archiveBlobKey);
    }

    const nextPack: AvatarPackRecord = {
      ...target,
      archiveBlobKey: archiveSaved.blobKey,
      archiveByteLength: archiveSaved.byteLength,
      live2dMeta,
      updatedAt: new Date().toISOString(),
    };
    nextPack.totalBytes = this.computeAvatarPackBytes(nextPack);
    nextPack.oversizeWarning = nextPack.totalBytes > AVATAR_PACK_OVERSIZE_BYTES;
    all[idx] = nextPack;
    await this.saveAvatarPacksIndex(all);
    return nextPack;
  }

  async createSpineAvatarPack(input: {
    name: string;
    zipBytes: Uint8Array;
    archiveFileName: string;
    spineMeta: SpinePackMetadata;
    spineMoodBindings: Record<string, SpineMoodBinding>;
    thumbnailBytes?: Uint8Array;
    thumbnailMimeType?: string;
  }): Promise<AvatarPackRecord> {
    const id = createId('avatar');
    const now = new Date().toISOString();

    const archiveSaved = await this.saveManagedBlob(input.zipBytes, 'application/zip', {
      ownerType: 'avatar-archive',
      ownerId: id,
    });

    let thumbnailBlobKey: string | undefined;
    let thumbnailByteLength: number | undefined;
    let thumbnailMimeType: string | undefined;
    if (input.thumbnailBytes && input.thumbnailBytes.byteLength > 0) {
      const thumbSaved = await this.saveManagedBlob(
        input.thumbnailBytes,
        input.thumbnailMimeType || 'image/png',
        { ownerType: 'avatar-thumb', ownerId: id }
      );
      thumbnailBlobKey = thumbSaved.blobKey;
      thumbnailByteLength = thumbSaved.byteLength;
      thumbnailMimeType = input.thumbnailMimeType || 'image/png';
    }

    const totalBytes = archiveSaved.byteLength + (thumbnailByteLength ?? 0);
    const pack: AvatarPackRecord = {
      id,
      name: input.name.trim() || input.archiveFileName.replace(/\.zip$/i, '') || 'Spine 아바타',
      avatarType: 'spine',
      createdAt: now,
      updatedAt: now,
      thumbnailBlobKey,
      thumbnailByteLength,
      thumbnailMimeType,
      archiveBlobKey: archiveSaved.blobKey,
      archiveByteLength: archiveSaved.byteLength,
      archiveFileName: input.archiveFileName,
      spineMeta: input.spineMeta,
      spineMoodBindings: input.spineMoodBindings,
      totalBytes,
      oversizeWarning: totalBytes > AVATAR_PACK_OVERSIZE_BYTES,
    };

    const all = await this.listAvatarPacks();
    all.unshift(pack);
    await this.saveAvatarPacksIndex(all);
    return pack;
  }

  async createVrmAvatarPack(input: {
    name: string;
    vrmBytes: Uint8Array;
    archiveFileName: string;
    vrmMeta: VrmPackMetadata;
    vrmMoodBindings: Record<string, VrmMoodBinding>;
    thumbnailBytes?: Uint8Array;
    thumbnailMimeType?: string;
  }): Promise<AvatarPackRecord> {
    const id = createId('avatar');
    const now = new Date().toISOString();

    const archiveSaved = await this.saveManagedBlob(input.vrmBytes, 'model/gltf-binary', {
      ownerType: 'avatar-archive',
      ownerId: id,
    });

    let thumbnailBlobKey: string | undefined;
    let thumbnailByteLength: number | undefined;
    let thumbnailMimeType: string | undefined;
    if (input.thumbnailBytes && input.thumbnailBytes.byteLength > 0) {
      const thumbSaved = await this.saveManagedBlob(
        input.thumbnailBytes,
        input.thumbnailMimeType || 'image/png',
        { ownerType: 'avatar-thumb', ownerId: id }
      );
      thumbnailBlobKey = thumbSaved.blobKey;
      thumbnailByteLength = thumbSaved.byteLength;
      thumbnailMimeType = input.thumbnailMimeType || 'image/png';
    }

    const totalBytes = archiveSaved.byteLength + (thumbnailByteLength ?? 0);
    const pack: AvatarPackRecord = {
      id,
      name:
        input.name.trim() ||
        input.vrmMeta.title?.trim() ||
        input.archiveFileName.replace(/\.(vrm|zip)$/i, '') ||
        'VRM 아바타',
      avatarType: 'vrm',
      createdAt: now,
      updatedAt: now,
      thumbnailBlobKey,
      thumbnailByteLength,
      thumbnailMimeType,
      archiveBlobKey: archiveSaved.blobKey,
      archiveByteLength: archiveSaved.byteLength,
      archiveFileName: input.archiveFileName,
      vrmMeta: input.vrmMeta,
      vrmMoodBindings: input.vrmMoodBindings,
      totalBytes,
      oversizeWarning: totalBytes > AVATAR_PACK_OVERSIZE_BYTES,
    };

    const all = await this.listAvatarPacks();
    all.unshift(pack);
    await this.saveAvatarPacksIndex(all);
    return pack;
  }

  async updateAvatarThumbnail(
    packId: string,
    thumbnailBytes: Uint8Array,
    thumbnailMimeType: string
  ): Promise<AvatarPackRecord | null> {
    const all = await this.listAvatarPacks();
    const idx = all.findIndex((p) => p.id === packId);
    if (idx === -1) return null;
    const target = all[idx];
    const saved = await this.saveManagedBlob(thumbnailBytes, thumbnailMimeType, {
      ownerType: 'avatar-thumb',
      ownerId: target.id,
    });
    if (target.thumbnailBlobKey) {
      await this.reclaimBlobKey(target.thumbnailBlobKey);
    }
    const nextPack: AvatarPackRecord = {
      ...target,
      thumbnailBlobKey: saved.blobKey,
      thumbnailByteLength: saved.byteLength,
      thumbnailMimeType,
      updatedAt: new Date().toISOString(),
    };
    nextPack.totalBytes = this.computeAvatarPackBytes(nextPack);
    nextPack.oversizeWarning = nextPack.totalBytes > AVATAR_PACK_OVERSIZE_BYTES;
    all[idx] = nextPack;
    await this.saveAvatarPacksIndex(all);
    return nextPack;
  }

  async deleteAvatarPack(packId: string): Promise<{ deleted: boolean; reclaimedBytes: number; reclaimedKeys: string[] }> {
    const all = await this.listAvatarPacks();
    const target = all.find((p) => p.id === packId);
    if (!target) {
      return { deleted: false, reclaimedBytes: 0, reclaimedKeys: [] };
    }

    const keysToReclaim: string[] = [];
    if (target.archiveBlobKey) keysToReclaim.push(target.archiveBlobKey);
    if (target.thumbnailBlobKey) keysToReclaim.push(target.thumbnailBlobKey);
    if (target.expressions) {
      for (const expr of Object.values(target.expressions)) {
        if (expr.blobKey) keysToReclaim.push(expr.blobKey);
      }
    }

    let reclaimedBytes = 0;
    for (const blobKey of keysToReclaim) {
      // 1) 0-byte overwrite + 2) freelist return + manifest cleanup
      reclaimedBytes += await this.reclaimBlobKey(blobKey);
    }

    // 3) Remove from index and delete any related metadata keys
    const remaining = all.filter((p) => p.id !== packId);
    await this.saveAvatarPacksIndex(remaining);
    await this.driver.remove(`${KEY_AVATAR_META_PREFIX}${packId}`, APP_SCOPE_OPTS);

    // Clear active character bindings pointing to this avatar
    const active = await this.loadActiveState();
    let activeChanged = false;
    for (const [charId, boundAvatarId] of Object.entries(active.avatarByCharacterId)) {
      if (boundAvatarId === packId) {
        delete active.avatarByCharacterId[charId];
        activeChanged = true;
      }
    }
    if (activeChanged) {
      await this.saveActiveState(active);
    }

    return {
      deleted: true,
      reclaimedBytes,
      reclaimedKeys: keysToReclaim,
    };
  }

  async saveCubismCore(bytes: Uint8Array, fileName = 'live2dcubismcore.min.js'): Promise<CubismCoreMeta> {
    await this.driver.setBlob(KEY_CUBISM_CORE_BLOB, bytes, 'text/javascript', APP_SCOPE_OPTS);
    const meta: CubismCoreMeta = {
      fileName,
      byteLength: bytes.byteLength,
      installedAt: new Date().toISOString(),
    };
    await this.driver.set(KEY_CUBISM_CORE_META, meta, APP_SCOPE_OPTS);
    const manifest = await this.readManifest();
    manifest[KEY_CUBISM_CORE_BLOB] = {
      blobKey: KEY_CUBISM_CORE_BLOB,
      byteLength: bytes.byteLength,
      mimeType: 'text/javascript',
      ownerType: 'cubism-core',
      ownerId: 'cubism-core',
      updatedAt: meta.installedAt,
    };
    await this.writeManifest(manifest);
    return meta;
  }

  async getCubismCoreMeta(): Promise<CubismCoreMeta | null> {
    return this.driver.get<CubismCoreMeta>(KEY_CUBISM_CORE_META, APP_SCOPE_OPTS);
  }

  async readCubismCoreBytes(): Promise<Uint8Array | null> {
    const rec = await this.readBlobBytes(KEY_CUBISM_CORE_BLOB);
    return rec ? rec.bytes : null;
  }

  async removeCubismCore(): Promise<void> {
    await this.reclaimBlobKey(KEY_CUBISM_CORE_BLOB);
    await this.driver.remove(KEY_CUBISM_CORE_META, APP_SCOPE_OPTS);
  }

  async saveSpineRuntime(bytes: Uint8Array, fileName = 'spine-webgl.js'): Promise<SpineRuntimeMeta> {
    await this.driver.setBlob(KEY_SPINE_RUNTIME_BLOB, bytes, 'text/javascript', APP_SCOPE_OPTS);
    const meta: SpineRuntimeMeta = {
      fileName,
      byteLength: bytes.byteLength,
      installedAt: new Date().toISOString(),
    };
    await this.driver.set(KEY_SPINE_RUNTIME_META, meta, APP_SCOPE_OPTS);
    const manifest = await this.readManifest();
    manifest[KEY_SPINE_RUNTIME_BLOB] = {
      blobKey: KEY_SPINE_RUNTIME_BLOB,
      byteLength: bytes.byteLength,
      mimeType: 'text/javascript',
      ownerType: 'spine-runtime',
      ownerId: 'spine-runtime',
      updatedAt: meta.installedAt,
    };
    await this.writeManifest(manifest);
    return meta;
  }

  async getSpineRuntimeMeta(): Promise<SpineRuntimeMeta | null> {
    return this.driver.get<SpineRuntimeMeta>(KEY_SPINE_RUNTIME_META, APP_SCOPE_OPTS);
  }

  async readSpineRuntimeBytes(): Promise<Uint8Array | null> {
    const rec = await this.readBlobBytes(KEY_SPINE_RUNTIME_BLOB);
    return rec ? rec.bytes : null;
  }

  async removeSpineRuntime(): Promise<void> {
    await this.reclaimBlobKey(KEY_SPINE_RUNTIME_BLOB);
    await this.driver.remove(KEY_SPINE_RUNTIME_META, APP_SCOPE_OPTS);
  }

  async listLocalCharacters(): Promise<CompanionCharacter[]> {
    const raw = await this.driver.get<CompanionCharacter[]>(KEY_LOCAL_CHARACTERS, APP_SCOPE_OPTS);
    return Array.isArray(raw) ? raw : [];
  }

  async saveLocalCharacter(character: CompanionCharacter): Promise<CompanionCharacter[]> {
    const all = await this.listLocalCharacters();
    const idx = all.findIndex((c) => c.id === character.id);
    if (idx >= 0) {
      all[idx] = character;
    } else {
      all.unshift(character);
    }
    await this.driver.set(KEY_LOCAL_CHARACTERS, all, APP_SCOPE_OPTS);
    return all;
  }

  async deleteLocalCharacter(characterId: string): Promise<void> {
    const all = await this.listLocalCharacters();
    const target = all.find((c) => c.id === characterId);
    if (target?.portraitBlobKey) {
      await this.reclaimBlobKey(target.portraitBlobKey);
    }
    const next = all.filter((c) => c.id !== characterId);
    await this.driver.set(KEY_LOCAL_CHARACTERS, next, APP_SCOPE_OPTS);
    await this.driver.remove(`${KEY_CHAT_PREFIX}${characterId}`, APP_SCOPE_OPTS);
  }

  async loadChatHistory(characterId: string): Promise<DialogueMessage[]> {
    const raw = await this.driver.get<DialogueMessage[]>(`${KEY_CHAT_PREFIX}${characterId}`, APP_SCOPE_OPTS);
    return Array.isArray(raw) ? raw : [];
  }

  async saveChatHistory(characterId: string, messages: DialogueMessage[]): Promise<void> {
    await this.driver.set(`${KEY_CHAT_PREFIX}${characterId}`, messages.slice(-120), APP_SCOPE_OPTS);
  }

  async clearChatHistory(characterId: string): Promise<void> {
    await this.driver.remove(`${KEY_CHAT_PREFIX}${characterId}`, APP_SCOPE_OPTS);
  }

  async loadSettings(): Promise<CompanionStageSettings> {
    const raw = await this.driver.get<Partial<CompanionStageSettings>>(KEY_STAGE_SETTINGS, APP_SCOPE_OPTS);
    return {
      ...DEFAULT_STAGE_SETTINGS,
      ...(raw && typeof raw === 'object' ? raw : {}),
    };
  }

  async saveSettings(settings: CompanionStageSettings): Promise<void> {
    await this.driver.set(KEY_STAGE_SETTINGS, settings, APP_SCOPE_OPTS);
  }

  async loadActiveState(): Promise<ActiveCompanionState> {
    const raw = await this.driver.get<Partial<ActiveCompanionState>>(KEY_ACTIVE_STATE, APP_SCOPE_OPTS);
    return {
      activeCharacterId: typeof raw?.activeCharacterId === 'string' ? raw.activeCharacterId : null,
      avatarByCharacterId:
        raw?.avatarByCharacterId && typeof raw.avatarByCharacterId === 'object'
          ? { ...raw.avatarByCharacterId }
          : {},
    };
  }

  async saveActiveState(state: ActiveCompanionState): Promise<void> {
    await this.driver.set(KEY_ACTIVE_STATE, state, APP_SCOPE_OPTS);
  }

  private collectReferencedBlobKeys(
    packs: AvatarPackRecord[],
    characters: CompanionCharacter[],
    coreMeta: CubismCoreMeta | null,
    spineRuntimeMeta: SpineRuntimeMeta | null
  ): Set<string> {
    const refs = new Set<string>();
    for (const pack of packs) {
      if (pack.archiveBlobKey) refs.add(pack.archiveBlobKey);
      if (pack.thumbnailBlobKey) refs.add(pack.thumbnailBlobKey);
      if (pack.expressions) {
        for (const expr of Object.values(pack.expressions)) {
          if (expr.blobKey) refs.add(expr.blobKey);
        }
      }
    }
    for (const char of characters) {
      if (char.portraitBlobKey) refs.add(char.portraitBlobKey);
    }
    if (coreMeta) {
      refs.add(KEY_CUBISM_CORE_BLOB);
    }
    if (spineRuntimeMeta) {
      refs.add(KEY_SPINE_RUNTIME_BLOB);
    }
    return refs;
  }

  async getStorageUsageSummary(): Promise<StorageUsageSummary> {
    const [packs, characters, coreMeta, spineRuntimeMeta, manifest, freelist] = await Promise.all([
      this.listAvatarPacks(),
      this.listLocalCharacters(),
      this.getCubismCoreMeta(),
      this.getSpineRuntimeMeta(),
      this.readManifest(),
      this.getBlobFreelist(),
    ]);

    const referenced = this.collectReferencedBlobKeys(packs, characters, coreMeta, spineRuntimeMeta);
    const items: StorageUsageItem[] = [];

    let avatarBytes = 0;
    for (const pack of packs) {
      const bytes = this.computeAvatarPackBytes(pack);
      avatarBytes += bytes;
      items.push({
        id: pack.id,
        name: pack.name,
        kind: 'avatar',
        avatarType: pack.avatarType,
        bytes,
        oversizeWarning: bytes > AVATAR_PACK_OVERSIZE_BYTES,
      });
    }

    const cubismCoreBytes = coreMeta?.byteLength ?? 0;
    if (cubismCoreBytes > 0) {
      items.push({
        id: KEY_CUBISM_CORE_BLOB,
        name: 'Live2D 코어 런타임',
        kind: 'cubism-core',
        bytes: cubismCoreBytes,
      });
    }

    const spineRuntimeBytes = spineRuntimeMeta?.byteLength ?? 0;
    if (spineRuntimeBytes > 0) {
      items.push({
        id: KEY_SPINE_RUNTIME_BLOB,
        name: 'Spine 웹 런타임',
        kind: 'spine-runtime',
        bytes: spineRuntimeBytes,
      });
    }

    let portraitBytes = 0;
    for (const char of characters) {
      if (char.portraitByteLength && char.portraitByteLength > 0) {
        portraitBytes += char.portraitByteLength;
        items.push({
          id: char.id,
          name: `${char.name} 초상화`,
          kind: 'portrait',
          bytes: char.portraitByteLength,
        });
      }
    }

    let orphanBytes = 0;
    let orphanCount = 0;
    for (const entry of Object.values(manifest)) {
      if (!referenced.has(entry.blobKey)) {
        orphanCount += 1;
        orphanBytes += entry.byteLength;
      }
    }
    if (orphanCount > 0) {
      items.push({
        id: 'orphan-blobs',
        name: `미사용 보관 데이터 ${orphanCount}건`,
        kind: 'orphan',
        bytes: orphanBytes,
      });
    }

    return {
      totalBytes: avatarBytes + cubismCoreBytes + spineRuntimeBytes + portraitBytes + orphanBytes,
      avatarBytes,
      cubismCoreBytes,
      spineRuntimeBytes,
      portraitBytes,
      orphanBytes,
      orphanCount,
      freelistCount: freelist.length,
      items,
    };
  }

  async cleanupOrphanedStorage(): Promise<{
    reclaimedKeys: string[];
    reclaimedBytes: number;
    removedMetaKeys: number;
  }> {
    const [packs, characters, coreMeta, spineRuntimeMeta, manifest, allKvKeys] = await Promise.all([
      this.listAvatarPacks(),
      this.listLocalCharacters(),
      this.getCubismCoreMeta(),
      this.getSpineRuntimeMeta(),
      this.readManifest(),
      this.driver.keys(APP_SCOPE_OPTS),
    ]);

    const referenced = this.collectReferencedBlobKeys(packs, characters, coreMeta, spineRuntimeMeta);
    const activePackIds = new Set(packs.map((p) => p.id));

    const reclaimedKeys: string[] = [];
    let reclaimedBytes = 0;

    for (const entry of Object.values(manifest)) {
      if (!referenced.has(entry.blobKey)) {
        reclaimedBytes += await this.reclaimBlobKey(entry.blobKey);
        reclaimedKeys.push(entry.blobKey);
      }
    }

    // Also zero out any freelist keys once more to guarantee 0-byte reclamation
    const freelist = await this.getBlobFreelist();
    for (const freeKey of freelist) {
      if (!referenced.has(freeKey)) {
        await this.driver.setBlob(freeKey, new Uint8Array(0), 'application/octet-stream', APP_SCOPE_OPTS);
      }
    }

    let removedMetaKeys = 0;
    for (const kvKey of allKvKeys) {
      if (kvKey.startsWith(KEY_AVATAR_META_PREFIX)) {
        const rest = kvKey.slice(KEY_AVATAR_META_PREFIX.length);
        const ownerPackId = rest.split(':')[0];
        if (!activePackIds.has(ownerPackId)) {
          await this.driver.remove(kvKey, APP_SCOPE_OPTS);
          removedMetaKeys += 1;
        }
      }
    }

    return { reclaimedKeys, reclaimedBytes, removedMetaKeys };
  }
}

let singletonStorage: CompanionStorageService | null = null;

export function getCompanionStorage(): CompanionStorageService {
  if (!singletonStorage) {
    singletonStorage = new CompanionStorageService(createHostStorageDriver());
  }
  return singletonStorage;
}
