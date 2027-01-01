import type { CompanionCharacter } from '../types/companion.ts';
import { resizeImageToSprite } from './spriteGenerator.ts';

interface RawCharacterCardPayload {
  name?: string;
  nickname?: string;
  description?: string;
  personality?: string;
  scenario?: string;
  first_mes?: string;
  firstMessage?: string;
  system_prompt?: string;
  systemPrompt?: string;
  creator_notes?: string;
  subtitle?: string;
  tags?: unknown[];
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

function normalizeCharacterCardPayload(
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
      '',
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
