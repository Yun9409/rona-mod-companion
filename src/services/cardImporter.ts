import type { CompanionCharacter, CompanionLorebookEntry } from '../types/companion.ts';
import { resizeImageToSprite } from './spriteGenerator.ts';

export interface RawCharacterCardPayload {
  name?: string;
  nickname?: string;
  description?: string;
  personality?: string;
  scenario?: string;
  first_mes?: string;
  firstMessage?: string;
  alternate_greetings?: unknown[];
  alternateGreetings?: unknown[];
  system_prompt?: string;
  systemPrompt?: string;
  creator_notes?: string;
  subtitle?: string;
  tags?: unknown[];
  character_book?: unknown;
  lorebook?: unknown;
  data?: RawCharacterCardPayload;
}

export interface ImportedCharacterDraft {
  character: Omit<CompanionCharacter, 'id' | 'source' | 'createdAt' | 'updatedAt'>;
  portraitBytes?: Uint8Array;
  portraitMimeType?: string;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function decodeBase64Utf8(base64: string): string {
  const clean = base64.replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  }
  return Buffer.from(clean, 'base64').toString('utf8');
}

function normalizeStringList(raw: unknown): string[] {
  const rawItems: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') {
        rawItems.push(item);
      }
    }
  } else if (typeof raw === 'string') {
    for (const part of raw.split(/[,;\r\n]+/)) {
      rawItems.push(part);
    }
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawItems) {
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function parseOptionalFiniteNumber(...candidates: unknown[]): number | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      return candidate;
    }
    if (typeof candidate === 'string' && candidate.trim()) {
      const parsed = Number(candidate.trim());
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }
  return undefined;
}

function normalizeSingleLorebookEntry(
  rawEntry: unknown,
  index: number,
  fallbackId?: string
): CompanionLorebookEntry | null {
  if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
    return null;
  }
  const rec = rawEntry as Record<string, unknown>;
  const content = typeof rec.content === 'string' ? rec.content.trim() : '';
  if (!content) {
    return null;
  }

  const primaryFromKeys = normalizeStringList(rec.keys);
  const keys = primaryFromKeys.length > 0 ? primaryFromKeys : normalizeStringList(rec.key);
  const secondaryKeys = normalizeStringList(
    rec.secondaryKeys ?? rec.secondary_keys ?? rec.keysecondary
  );

  const rawId = rec.id ?? rec.uid;
  const id =
    (typeof rawId === 'string' && rawId.trim()) ||
    (typeof rawId === 'number' && Number.isFinite(rawId) ? String(rawId) : '') ||
    (fallbackId && fallbackId.trim()) ||
    `lore-${index + 1}`;

  const name =
    (typeof rec.name === 'string' && rec.name.trim()) ||
    (typeof rec.comment === 'string' && rec.comment.trim()) ||
    (typeof rec.title === 'string' && rec.title.trim()) ||
    keys[0] ||
    `로어북 항목 ${index + 1}`;

  let enabled = true;
  if (typeof rec.enabled === 'boolean') {
    enabled = rec.enabled;
  } else if (typeof rec.disable === 'boolean') {
    enabled = !rec.disable;
  } else if (typeof rec.disabled === 'boolean') {
    enabled = !rec.disabled;
  }

  const rawAlwaysActive =
    typeof rec.alwaysActive === 'boolean'
      ? rec.alwaysActive
      : typeof rec.always_active === 'boolean'
        ? rec.always_active
        : undefined;
  const isConstant = rec.constant === true || rawAlwaysActive === true;

  const rawCaseSensitive = rec.caseSensitive ?? rec.case_sensitive;
  const caseSensitive = typeof rawCaseSensitive === 'boolean' ? rawCaseSensitive : undefined;
  const selective = typeof rec.selective === 'boolean' ? rec.selective : undefined;

  const insertionOrder =
    parseOptionalFiniteNumber(
      rec.insertionOrder,
      rec.insertion_order,
      rec.order,
      rec.priority
    ) ?? 0;

  return {
    id,
    name,
    keys,
    ...(secondaryKeys.length > 0 ? { secondaryKeys } : {}),
    ...(selective !== undefined ? { selective } : {}),
    ...(caseSensitive !== undefined ? { caseSensitive } : {}),
    content,
    enabled,
    constant: isConstant,
    alwaysActive: isConstant,
    insertionOrder,
  };
}

export function normalizeLorebookEntries(raw: unknown): CompanionLorebookEntry[] {
  if (!raw || typeof raw !== 'object') {
    return [];
  }

  if (Array.isArray(raw)) {
    const out: CompanionLorebookEntry[] = [];
    raw.forEach((item, index) => {
      const normalized = normalizeSingleLorebookEntry(item, index);
      if (normalized) out.push(normalized);
    });
    return out;
  }

  const obj = raw as Record<string, unknown>;

  if ('entries' in obj && obj.entries && typeof obj.entries === 'object') {
    if (Array.isArray(obj.entries)) {
      return normalizeLorebookEntries(obj.entries);
    }
    const entriesMap = obj.entries as Record<string, unknown>;
    const out: CompanionLorebookEntry[] = [];
    Object.entries(entriesMap).forEach(([mapKey, item], index) => {
      const normalized = normalizeSingleLorebookEntry(item, index, mapKey);
      if (normalized) out.push(normalized);
    });
    return out;
  }

  if ('character_book' in obj && obj.character_book) {
    const fromBook = normalizeLorebookEntries(obj.character_book);
    if (fromBook.length > 0) return fromBook;
  }

  if ('lorebook' in obj && obj.lorebook) {
    const fromLore = normalizeLorebookEntries(obj.lorebook);
    if (fromLore.length > 0) return fromLore;
  }

  if ('data' in obj && obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
    const dataObj = obj.data as Record<string, unknown>;
    const fromData = normalizeLorebookEntries(dataObj.character_book ?? dataObj.lorebook);
    if (fromData.length > 0) return fromData;
  }

  // SillyTavern / World Info flat object map: { "0": { key: [...], content: "..." }, ... }
  const mapEntries = Object.entries(obj);
  const looksLikeEntryMap =
    mapEntries.length > 0 &&
    mapEntries.some(
      ([, value]) =>
        Boolean(value) &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        typeof (value as Record<string, unknown>).content === 'string'
    );
  if (looksLikeEntryMap) {
    const out: CompanionLorebookEntry[] = [];
    mapEntries.forEach(([mapKey, item], index) => {
      const normalized = normalizeSingleLorebookEntry(item, index, mapKey);
      if (normalized) out.push(normalized);
    });
    return out;
  }

  return [];
}

export function mergeLorebookEntries(
  existing: ReadonlyArray<CompanionLorebookEntry>,
  incoming: ReadonlyArray<CompanionLorebookEntry>
): CompanionLorebookEntry[] {
  const merged = existing.map((entry) => ({ ...entry }));
  const indexById = new Map<string, number>();
  merged.forEach((entry, idx) => {
    if (entry.id) indexById.set(entry.id, idx);
  });

  for (const entry of incoming) {
    const existingIdx = entry.id ? indexById.get(entry.id) : undefined;
    if (existingIdx !== undefined) {
      merged[existingIdx] = { ...entry };
    } else {
      indexById.set(entry.id, merged.length);
      merged.push({ ...entry });
    }
  }
  return merged;
}

export function parseCompanionLorebookJson(text: string): CompanionLorebookEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('올바른 JSON 로어북 형식이 아닙니다.');
  }
  return normalizeLorebookEntries(parsed);
}

export function extractPngCardJson(bytes: Uint8Array): RawCharacterCardPayload | null {
  if (bytes.byteLength < 16) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const latin1 = new TextDecoder('latin1');
  let offset = 8;
  let charaPayload: string | null = null;
  let ccv3Payload: string | null = null;

  while (offset + 12 <= bytes.byteLength) {
    const length = view.getUint32(offset, false);
    const type = latin1.decode(bytes.subarray(offset + 4, offset + 8));
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.byteLength) break;

    if (type === 'tEXt') {
      const chunkBytes = bytes.subarray(dataStart, dataEnd);
      const nulIdx = chunkBytes.indexOf(0);
      if (nulIdx > 0) {
        const keyword = latin1.decode(chunkBytes.subarray(0, nulIdx)).toLowerCase();
        const textVal = latin1.decode(chunkBytes.subarray(nulIdx + 1));
        if (keyword === 'ccv3') {
          ccv3Payload = textVal;
        } else if (keyword === 'chara') {
          charaPayload = textVal;
        }
      }
    }

    offset = dataEnd + 4;
    if (type === 'IEND') break;
  }

  const chosen = ccv3Payload || charaPayload;
  if (!chosen) return null;
  try {
    const decoded = decodeBase64Utf8(chosen);
    return JSON.parse(decoded) as RawCharacterCardPayload;
  } catch {
    return null;
  }
}

function normalizeAlternateGreetings(...candidates: unknown[]): string[] {
  for (const candidate of candidates) {
    if (!Array.isArray(candidate)) continue;
    const cleaned = candidate
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim());
    if (cleaned.length > 0) {
      return cleaned;
    }
  }
  return [];
}

export function normalizeCharacterCardPayload(
  raw: RawCharacterCardPayload,
  fallbackName: string
): Omit<CompanionCharacter, 'id' | 'source' | 'createdAt' | 'updatedAt'> {
  const src = raw.data && typeof raw.data === 'object' ? raw.data : raw;
  const name =
    (typeof src.name === 'string' && src.name.trim()) ||
    (typeof raw.name === 'string' && raw.name.trim()) ||
    fallbackName ||
    '가져온 캐릭터';

  const tags = Array.isArray(src.tags)
    ? src.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim())
    : [];

  let lorebook: CompanionLorebookEntry[] = [];
  for (const candidate of [src.character_book, src.lorebook, raw.character_book, raw.lorebook]) {
    const normalized = normalizeLorebookEntries(candidate);
    if (normalized.length > 0) {
      lorebook = normalized;
      break;
    }
  }

  const alternateGreetings = normalizeAlternateGreetings(
    src.alternate_greetings,
    src.alternateGreetings,
    raw.alternate_greetings,
    raw.alternateGreetings
  );

  return {
    name,
    subtitle:
      (typeof src.subtitle === 'string' && src.subtitle.trim()) ||
      (typeof src.nickname === 'string' && src.nickname.trim()) ||
      '',
    description: typeof src.description === 'string' ? src.description.trim() : '',
    personality: typeof src.personality === 'string' ? src.personality.trim() : '',
    scenario: typeof src.scenario === 'string' ? src.scenario.trim() : '',
    firstMessage:
      (typeof src.first_mes === 'string' && src.first_mes.trim()) ||
      (typeof src.firstMessage === 'string' && src.firstMessage.trim()) ||
      `안녕하세요, ${name}입니다. 오늘 어떤 이야기를 나눠볼까요?`,
    systemPrompt:
      (typeof src.system_prompt === 'string' && src.system_prompt.trim()) ||
      (typeof src.systemPrompt === 'string' && src.systemPrompt.trim()) ||
      (typeof raw.system_prompt === 'string' && raw.system_prompt.trim()) ||
      (typeof raw.systemPrompt === 'string' && raw.systemPrompt.trim()) ||
      '',
    lorebook,
    alternateGreetings,
    tags,
  };
}

export async function importCharacterCardFile(file: File): Promise<ImportedCharacterDraft> {
  const lowerName = file.name.toLowerCase();
  const baseName = file.name.replace(/\.(png|json)$/i, '');

  if (lowerName.endsWith('.json') || file.type === 'application/json') {
    const text = await file.text();
    let parsed: RawCharacterCardPayload;
    try {
      parsed = JSON.parse(text) as RawCharacterCardPayload;
    } catch {
      throw new Error('올바른 JSON 캐릭터 카드 형식이 아닙니다.');
    }
    return {
      character: normalizeCharacterCardPayload(parsed, baseName),
    };
  }

  if (lowerName.endsWith('.png') || file.type === 'image/png') {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const extracted = extractPngCardJson(bytes);
    if (!extracted) {
      throw new Error('PNG 이미지 안에서 캐릭터 카드 정보를 찾을 수 없습니다.');
    }
    const character = normalizeCharacterCardPayload(extracted, baseName);
    let portraitBytes: Uint8Array | undefined;
    let portraitMimeType: string | undefined;
    try {
      const resized = await resizeImageToSprite(file, { maxDimension: 512, preferredMime: 'image/webp' });
      portraitBytes = resized.bytes;
      portraitMimeType = resized.mimeType;
      character.portraitDataUrl = resized.dataUrl;
    } catch {
      // Portrait extraction is optional
    }
    return {
      character,
      portraitBytes,
      portraitMimeType,
    };
  }

  throw new Error('PNG 또는 JSON 형식의 캐릭터 카드 파일만 가져올 수 있습니다.');
}
