import { unzipSync } from 'fflate';
import type {
  AvatarHitRegion,
  Live2dExpressionEntry,
  Live2dHitAreaEntry,
  Live2dMoodBinding,
  Live2dPackMetadata,
} from '../types/companion.ts';
import {
  buildAutoLive2dQuickActions,
  parseCdi3JsonText,
  parsePinnedItemsCount,
  parseVtubeJsonText,
} from './vtsPackParser.ts';
import {
  applyKeyTxtEntriesToQuickActions,
  extractKeyTxtEntriesFromZipFiles,
  inferLive2dMoodBindingsFromLabels,
} from '../services/gimmickLabelService.ts';

export class Live2dPackValidationError extends Error {
  readonly code:
    | 'INVALID_ZIP'
    | 'MISSING_MODEL3'
    | 'INVALID_MODEL3_JSON'
    | 'MISSING_MOC3'
    | 'MISSING_TEXTURE'
    | 'MISSING_REFERENCED_FILE';

  constructor(
    code:
      | 'INVALID_ZIP'
      | 'MISSING_MODEL3'
      | 'INVALID_MODEL3_JSON'
      | 'MISSING_MOC3'
      | 'MISSING_TEXTURE'
      | 'MISSING_REFERENCED_FILE',
    message: string
  ) {
    super(message);
    this.name = 'Live2dPackValidationError';
    this.code = code;
  }
}

export interface Live2dNormalizedZipIndex {
  files: Map<string, Uint8Array>;
  rawPathByNormalized: Map<string, string>;
  detectedEncoding: 'utf-8' | 'gb18030' | 'euc-kr' | 'shift-jis' | 'raw';
}

export interface Live2dModelCandidate {
  modelJsonPath: string;
  displayName: string;
  folderPath: string;
  depth: number;
  hasVtubeJson: boolean;
  hasCdi3: boolean;
  textureCount: number;
  expressionCount: number;
}

export interface Live2dParsedArchive {
  files: Map<string, Uint8Array>;
  metadata: Live2dPackMetadata;
  modelCandidates: Live2dModelCandidate[];
  suggestedMoodBindings: Record<string, Live2dMoodBinding>;
  thumbnailCandidate?: {
    path: string;
    bytes: Uint8Array;
    mimeType: string;
  };
}

interface RawModel3Json {
  Version?: number;
  FileReferences?: {
    Moc?: string;
    Textures?: string[];
    Physics?: string;
    Pose?: string;
    DisplayInfo?: string;
    Expressions?: Array<{ Name?: string; File?: string }>;
    Motions?: Record<string, Array<{ File?: string }>>;
  };
  Groups?: Array<{
    Target?: string;
    Name?: string;
    Ids?: string[];
  }>;
  HitAreas?: Array<{
    Id?: string;
    Name?: string;
  }>;
}

type LegacyZipEncoding = 'utf-8' | 'gb18030' | 'euc-kr' | 'shift-jis';
const LEGACY_CJK_ENCODINGS: ReadonlyArray<LegacyZipEncoding> = [
  'utf-8',
  'gb18030',
  'euc-kr',
  'shift-jis',
];

interface RawPhysics3OutputJson {
  PhysicsSettings?: Array<{
    Output?: Array<{
      Destination?: {
        Target?: string;
        Id?: string;
      };
    }>;
  }>;
}

export function extractPhysicsOutputParamIdsFromText(rawText: string): Set<string> {
  const outputParamIds = new Set<string>();
  if (!rawText) return outputParamIds;
  try {
    const parsed = JSON.parse(stripUtf8Bom(rawText)) as RawPhysics3OutputJson;
    if (!parsed || !Array.isArray(parsed.PhysicsSettings)) return outputParamIds;
    for (const setting of parsed.PhysicsSettings) {
      if (!setting || !Array.isArray(setting.Output)) continue;
      for (const out of setting.Output) {
        const destId = out?.Destination?.Id;
        if (typeof destId === 'string' && destId.trim()) {
          outputParamIds.add(destId.trim());
        }
      }
    }
  } catch {
    // Ignore malformed .physics3.json safely
  }
  return outputParamIds;
}

export function stripUtf8Bom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function compareNaturalStrings(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function isRawLatin1HighByteString(rawPath: string): boolean {
  let hasHighLatin1 = false;
  for (let i = 0; i < rawPath.length; i++) {
    const code = rawPath.charCodeAt(i);
    if (code > 0xff) return false;
    if (code >= 0x80) hasHighLatin1 = true;
  }
  return hasHighLatin1;
}

function latin1StringToBytes(raw: string): Uint8Array {
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function tryDecodeBytes(bytes: Uint8Array, encoding: LegacyZipEncoding): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function scoreDecodedZipName(decoded: string): number {
  let score = 0;
  for (let i = 0; i < decoded.length; i++) {
    const code = decoded.charCodeAt(i);
    if (code === 0xfffd || code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      return -10000;
    }
    if (code >= 0x4e00 && code <= 0x9fff) {
      // Common CJK Unified Ideographs
      score += 4;
    } else if (code >= 0xac00 && code <= 0xd7a3) {
      // Hangul Syllables
      score += 4;
    } else if (code >= 0x3040 && code <= 0x30ff) {
      // Hiragana / Katakana
      score += 4;
    } else if (code >= 0x20 && code <= 0x7e) {
      score += 1;
    } else if (code >= 0xff61 && code <= 0xff9f) {
      // Halfwidth katakana (very frequent mojibake artifact when decoding GBK/CP949 as Shift-JIS)
      score -= 8;
    } else if (code >= 0x2500 && code <= 0x259f) {
      // Box drawing mojibake artifact
      score -= 6;
    } else {
      score -= 1;
    }
  }
  return score;
}

/**
 * Recovers raw UTF-8 / GB18030(GBK) / EUC-KR / Shift-JIS byte strings emitted by ZIP tools
 * that omit the UTF-8 EFS flag bit 11, while leaving already-decoded Unicode strings untouched.
 */
export function decodeZipEntryName(
  rawPath: string,
  preferredEncoding?: LegacyZipEncoding
): string {
  if (!rawPath || !isRawLatin1HighByteString(rawPath)) {
    return rawPath;
  }
  const bytes = latin1StringToBytes(rawPath);

  if (preferredEncoding) {
    const preferred = tryDecodeBytes(bytes, preferredEncoding);
    if (preferred !== null) return preferred;
  }

  // Always try valid UTF-8 first
  const utf8 = tryDecodeBytes(bytes, 'utf-8');
  if (utf8 !== null) return utf8;

  // Score legacy CJK code pages (gb18030 covers GBK/CP936)
  let best = rawPath;
  let bestScore = -Infinity;
  for (const enc of ['gb18030', 'euc-kr', 'shift-jis'] as const) {
    const decoded = tryDecodeBytes(bytes, enc);
    if (decoded === null) continue;
    const score = scoreDecodedZipName(decoded);
    if (score > bestScore) {
      bestScore = score;
      best = decoded;
    }
  }
  return best;
}

export function normalizeLive2dArchivePath(
  rawPath: string,
  preferredEncoding?: LegacyZipEncoding
): string {
  const cleaned = decodeZipEntryName(rawPath, preferredEncoding)
    .normalize('NFC')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .trim();

  if (!cleaned) return '';
  const trailingSlash = cleaned.endsWith('/');
  const parts = cleaned.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (resolved.length > 0) {
        resolved.pop();
      }
      continue;
    }
    resolved.push(part);
  }
  const joined = resolved.join('/');
  return trailingSlash && joined ? `${joined}/` : joined;
}

function resolveRelativePath(baseDir: string, relPath: string): string {
  const cleanRel = relPath.normalize('NFC').replace(/\\/g, '/').trim();
  const combined = baseDir ? `${baseDir}/${cleanRel}` : cleanRel;
  return normalizeLive2dArchivePath(combined);
}

function findFileInMap(files: Map<string, Uint8Array>, targetPath: string): string | null {
  const nfcTarget = targetPath.normalize('NFC');
  if (files.has(nfcTarget)) return nfcTarget;

  const decodedTarget = (() => {
    try {
      return decodeURIComponent(nfcTarget).normalize('NFC');
    } catch {
      return nfcTarget;
    }
  })();
  if (files.has(decodedTarget)) return decodedTarget;

  const lowerTarget = nfcTarget.toLowerCase();
  const lowerDecoded = decodedTarget.toLowerCase();
  for (const key of files.keys()) {
    const lowerKey = key.toLowerCase();
    if (lowerKey === lowerTarget || lowerKey === lowerDecoded) {
      return key;
    }
  }
  return null;
}

function findFileInModelScope(
  files: Map<string, Uint8Array>,
  baseDir: string,
  relPath: string
): string | null {
  const direct = findFileInMap(files, resolveRelativePath(baseDir, relPath));
  if (direct) return direct;

  // Fallback 1: check relative path directly from archive root
  const fromRoot = findFileInMap(files, normalizeLive2dArchivePath(relPath));
  if (fromRoot) return fromRoot;

  // Fallback 2: case-insensitive suffix match inside model baseDir
  const normalizedRel = normalizeLive2dArchivePath(relPath).toLowerCase();
  if (!normalizedRel) return null;
  const folderPrefix = baseDir ? `${baseDir.toLowerCase()}/` : '';
  const relSegments = normalizedRel.split('/');
  const relBaseName = relSegments[relSegments.length - 1];

  const scopedKeys = Array.from(files.keys()).filter(
    (k) => !folderPrefix || k.toLowerCase().startsWith(folderPrefix)
  );

  const suffixMatch = scopedKeys.find(
    (k) => k.toLowerCase() === normalizedRel || k.toLowerCase().endsWith(`/${normalizedRel}`)
  );
  if (suffixMatch) return suffixMatch;

  // Fallback 3: unique basename match within model baseDir
  if (relBaseName) {
    const baseMatches = scopedKeys.filter((k) => {
      const name = k.split('/').pop()?.toLowerCase();
      return name === relBaseName;
    });
    if (baseMatches.length === 1) {
      return baseMatches[0];
    }
  }

  return null;
}

function guessMimeTypeFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

export function classifyLive2dHitAreaRegion(id: string, name: string): AvatarHitRegion {
  const combined = `${id} ${name}`
    .replace(/hit[_-]?area/gi, ' ')
    .toLowerCase();
  if (/(acc|prop|ribbon|glasses|tail|wing|bell|item|장식|소품|안경|리본|꼬리|날개|装飾|小物|眼鏡)/i.test(combined)) {
    return 'accessory';
  }
  if (/(eye|눈|目|瞳)/i.test(combined)) return 'eyes';
  if (/(mouth|lip|입|口|唇)/i.test(combined)) return 'mouth';
  if (/(face|cheek|brow|얼굴|볼|뺨|顔|頬)/i.test(combined)) return 'face';
  if (/(head|hair|(?<![a-z])ear|(?<![a-z])hat|머리|귀|頭|髪|耳)/i.test(combined)) return 'head';
  return 'body';
}

const MOOD_MATCH_RULES: ReadonlyArray<{ moodKey: string; patterns: RegExp[] }> = [
  { moodKey: 'neutral', patterns: [/neutral/i, /normal/i, /default/i, /idle/i, /기본/, /평온/, /通常/, /默认/, /普通/] },
  { moodKey: 'happy', patterns: [/happy/i, /smile/i, /joy/i, /laugh/i, /fun/i, /기쁨/, /웃/, /행복/, /笑顔/, /开心/, /笑/, /高兴/] },
  { moodKey: 'shy', patterns: [/shy/i, /blush/i, /embarrass/i, /bashful/i, /수줍/, /부끄/, /홍조/, /照れ/, /赤面/, /脸红/, /害羞/] },
  { moodKey: 'surprised', patterns: [/surpris/i, /shock/i, /astonish/i, /wow/i, /놀람/, /깜짝/, /驚/, /惊讶/, /吃惊/] },
  { moodKey: 'sad', patterns: [/sad/i, /cry/i, /tear/i, /depress/i, /sorry/i, /슬픔/, /울/, /悲/, /涙/, /哭/, /伤心/, /难过/, /委屈/] },
  { moodKey: 'angry', patterns: [/angry/i, /mad/i, /furious/i, /pout/i, /annoy/i, /화남/, /분노/, /짜증/, /怒/, /生气/, /愤怒/] },
];

export function buildSuggestedLive2dMoodBindings(
  expressions: Live2dExpressionEntry[],
  motionGroups: Record<string, string[]>
): Record<string, Live2dMoodBinding> {
  const bindings: Record<string, Live2dMoodBinding> = {};
  const groupNames = Object.keys(motionGroups);

  for (const rule of MOOD_MATCH_RULES) {
    const matchedExpr = expressions.find((expr) =>
      rule.patterns.some((re) => re.test(expr.name) || re.test(expr.file))
    );
    const matchedGroup = groupNames.find((group) =>
      rule.patterns.some((re) => re.test(group))
    );
    if (matchedExpr || matchedGroup) {
      bindings[rule.moodKey] = {
        ...(matchedExpr ? { expressionName: matchedExpr.name } : {}),
        ...(matchedGroup ? { motionGroup: matchedGroup, motionIndex: 0 } : {}),
      };
    }
  }

  if (!bindings.neutral) {
    const idleGroup = groupNames.find((g) => /idle|normal|default/i.test(g));
    if (idleGroup) {
      bindings.neutral = {
        motionGroup: idleGroup,
        motionIndex: 0,
      };
    }
  }

  return bindings;
}

function collectModelReferenceHints(unzipped: Record<string, Uint8Array>): string[] {
  const hints: string[] = [];
  const decoder = new TextDecoder('utf-8');
  for (const [rawKey, bytes] of Object.entries(unzipped)) {
    if (!rawKey.toLowerCase().endsWith('.model3.json')) continue;
    try {
      const parsed = JSON.parse(stripUtf8Bom(decoder.decode(bytes))) as RawModel3Json;
      const refs = parsed?.FileReferences;
      if (!refs) continue;
      if (typeof refs.Moc === 'string' && refs.Moc.trim()) hints.push(refs.Moc.trim());
      if (typeof refs.Physics === 'string' && refs.Physics.trim()) hints.push(refs.Physics.trim());
      if (typeof refs.DisplayInfo === 'string' && refs.DisplayInfo.trim()) hints.push(refs.DisplayInfo.trim());
      if (Array.isArray(refs.Textures)) {
        for (const t of refs.Textures) {
          if (typeof t === 'string' && t.trim()) hints.push(t.trim());
        }
      }
      if (Array.isArray(refs.Expressions)) {
        for (const e of refs.Expressions) {
          if (typeof e?.File === 'string' && e.File.trim()) hints.push(e.File.trim());
        }
      }
    } catch {
      // Ignore unparseable hint file
    }
  }
  return hints.map((h) => h.normalize('NFC').replace(/\\/g, '/').toLowerCase());
}

function detectArchiveEncoding(
  unzipped: Record<string, Uint8Array>
): Live2dNormalizedZipIndex['detectedEncoding'] {
  const highByteKeys = Object.keys(unzipped).filter(isRawLatin1HighByteString);
  if (highByteKeys.length === 0) return 'utf-8';

  const byteSamples = highByteKeys.map(latin1StringToBytes);
  // If every single high-byte key is valid UTF-8, prefer UTF-8 immediately
  if (byteSamples.every((b) => tryDecodeBytes(b, 'utf-8') !== null)) {
    return 'utf-8';
  }

  const refHints = collectModelReferenceHints(unzipped);
  let bestEncoding: Live2dNormalizedZipIndex['detectedEncoding'] = 'raw';
  let bestTotalScore = -Infinity;

  for (const enc of LEGACY_CJK_ENCODINGS) {
    let validCount = 0;
    let totalScore = 0;
    for (const bytes of byteSamples) {
      const decoded = tryDecodeBytes(bytes, enc);
      if (decoded === null) {
        totalScore -= 500;
        continue;
      }
      validCount += 1;
      totalScore += scoreDecodedZipName(decoded);

      if (refHints.length > 0) {
        const lowerNorm = decoded.normalize('NFC').replace(/\\/g, '/').toLowerCase();
        for (const hint of refHints) {
          if (lowerNorm === hint || lowerNorm.endsWith(`/${hint}`)) {
            totalScore += 1000;
          }
        }
      }
    }
    if (validCount > 0 && totalScore > bestTotalScore) {
      bestTotalScore = totalScore;
      bestEncoding = enc;
    }
  }

  return bestEncoding;
}

/**
 * Single authoritative ZIP extraction & path normalization index shared across
 * Live2D parsing, multi-model discovery, and texture optimization.
 */
export function extractNormalizedLive2dZipIndex(zipBytes: Uint8Array): Live2dNormalizedZipIndex {
  if (!zipBytes || zipBytes.byteLength === 0) {
    throw new Live2dPackValidationError('INVALID_ZIP', 'ZIP 파일 데이터가 비어 있습니다.');
  }

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(zipBytes);
  } catch (err) {
    throw new Live2dPackValidationError(
      'INVALID_ZIP',
      `ZIP 압축을 풀 수 없습니다: ${err instanceof Error ? err.message : '알 수 없는 오류'}`
    );
  }

  const detectedEncoding = detectArchiveEncoding(unzipped);
  const preferredEnc = detectedEncoding === 'raw' ? undefined : detectedEncoding;

  const files = new Map<string, Uint8Array>();
  const rawPathByNormalized = new Map<string, string>();
  for (const [rawKey, content] of Object.entries(unzipped)) {
    const normalized = normalizeLive2dArchivePath(rawKey, preferredEnc);
    if (!normalized || normalized.endsWith('/')) continue;
    if (
      normalized.startsWith('__MACOSX/') ||
      normalized.includes('/__MACOSX/') ||
      normalized.endsWith('/.DS_Store') ||
      normalized === '.DS_Store' ||
      normalized.endsWith('/Thumbs.db') ||
      normalized === 'Thumbs.db'
    ) {
      continue;
    }
    files.set(normalized, content);
    rawPathByNormalized.set(normalized, rawKey);
  }

  return {
    files,
    rawPathByNormalized,
    detectedEncoding,
  };
}

function getDirOf(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx >= 0 ? filePath.slice(0, idx) : '';
}

function getBaseStem(filePath: string, suffixRe: RegExp): string {
  const fileName = filePath.split('/').pop() || filePath;
  return fileName.replace(suffixRe, '');
}

function findCompanionSidecar(
  files: Map<string, Uint8Array>,
  baseDir: string,
  modelStem: string,
  suffixLower: string,
  exactBasenames?: string[]
): string | undefined {
  const lowerExact = new Set((exactBasenames ?? []).map((n) => n.toLowerCase()));
  const matches = Array.from(files.keys()).filter((p) => {
    const lower = p.toLowerCase();
    if (lower.endsWith(suffixLower)) return true;
    if (lowerExact.size > 0) {
      const base = lower.split('/').pop() || '';
      if (lowerExact.has(base)) return true;
    }
    return false;
  });
  if (matches.length === 0) return undefined;

  // Prefer same directory + matching stem
  const sameDir = matches.filter((p) => getDirOf(p).toLowerCase() === baseDir.toLowerCase());
  if (sameDir.length > 0) {
    const suffixRe = new RegExp(`${suffixLower.replace(/\./g, '\\.')}$`, 'i');
    const stemMatch = sameDir.find(
      (p) => getBaseStem(p, suffixRe).toLowerCase() === modelStem.toLowerCase()
    );
    return stemMatch ?? sameDir[0];
  }

  // Fallback to nested inside baseDir
  if (baseDir) {
    const underBase = matches.filter((p) => p.toLowerCase().startsWith(`${baseDir.toLowerCase()}/`));
    if (underBase.length > 0) {
      return underBase.sort((a, b) => a.split('/').length - b.split('/').length || compareNaturalStrings(a, b))[0];
    }
  }

  // Fallback to archive-wide shallowest match if only one model or shared config
  return matches.sort((a, b) => a.split('/').length - b.split('/').length || compareNaturalStrings(a, b))[0];
}

function buildModelCandidatesFromFiles(files: Map<string, Uint8Array>): Live2dModelCandidate[] {
  const decoder = new TextDecoder('utf-8');
  const modelPaths = Array.from(files.keys())
    .filter((p) => p.toLowerCase().endsWith('.model3.json'))
    .sort((a, b) => a.split('/').length - b.split('/').length || compareNaturalStrings(a, b));

  return modelPaths.map((modelJsonPath) => {
    const folderPath = getDirOf(modelJsonPath);
    const stem = getBaseStem(modelJsonPath, /\.model3\.json$/i);
    let textureCount = 0;
    let expressionCount = 0;
    let displayName = stem;

    try {
      const parsed = JSON.parse(stripUtf8Bom(decoder.decode(files.get(modelJsonPath)!))) as RawModel3Json;
      textureCount = Array.isArray(parsed.FileReferences?.Textures)
        ? parsed.FileReferences!.Textures.length
        : 0;
      expressionCount = Array.isArray(parsed.FileReferences?.Expressions)
        ? parsed.FileReferences!.Expressions.length
        : 0;
    } catch {
      // Keep defaults for preview listing
    }

    // Count standalone .exp3.json inside model folder if model3.json left Expressions empty
    if (expressionCount === 0) {
      const prefix = folderPath ? `${folderPath.toLowerCase()}/` : '';
      let standaloneCount = 0;
      for (const k of files.keys()) {
        if (!k.toLowerCase().endsWith('.exp3.json')) continue;
        if (!prefix || k.toLowerCase().startsWith(prefix)) standaloneCount += 1;
      }
      expressionCount = standaloneCount;
    }

    const vtubePath = findCompanionSidecar(files, folderPath, stem, '.vtube.json');
    if (vtubePath) {
      try {
        const vtubeRaw = JSON.parse(stripUtf8Bom(decoder.decode(files.get(vtubePath)!))) as { Name?: string };
        if (typeof vtubeRaw.Name === 'string' && vtubeRaw.Name.trim()) {
          displayName = vtubeRaw.Name.trim();
        }
      } catch {
        // Ignore malformed preview name
      }
    }

    const cdi3Path = findCompanionSidecar(files, folderPath, stem, '.cdi3.json');

    return {
      modelJsonPath,
      displayName,
      folderPath,
      depth: modelJsonPath.split('/').length - 1,
      hasVtubeJson: Boolean(vtubePath),
      hasCdi3: Boolean(cdi3Path),
      textureCount,
      expressionCount,
    };
  });
}

export function listLive2dModelCandidatesFromIndex(
  index: Live2dNormalizedZipIndex
): Live2dModelCandidate[] {
  return buildModelCandidatesFromFiles(index.files);
}

export function listLive2dModelCandidates(zipBytes: Uint8Array): Live2dModelCandidate[] {
  const index = extractNormalizedLive2dZipIndex(zipBytes);
  return buildModelCandidatesFromFiles(index.files);
}

export function parseLive2dFromZipIndex(
  index: Live2dNormalizedZipIndex,
  opts?: { strictReferencedFiles?: boolean; modelJsonPath?: string }
): Live2dParsedArchive {
  const files = index.files;
  const modelCandidates = buildModelCandidatesFromFiles(files);

  if (modelCandidates.length === 0) {
    throw new Live2dPackValidationError(
      'MISSING_MODEL3',
      '압축 파일 안에서 .model3.json 설정 파일을 찾을 수 없습니다.'
    );
  }

  let modelJsonPath = modelCandidates[0].modelJsonPath;
  if (opts?.modelJsonPath) {
    const normalizedRequested = normalizeLive2dArchivePath(opts.modelJsonPath);
    const matched = findFileInMap(files, normalizedRequested);
    if (matched && matched.toLowerCase().endsWith('.model3.json')) {
      modelJsonPath = matched;
    }
  }

  const baseDir = getDirOf(modelJsonPath);
  const modelStem = getBaseStem(modelJsonPath, /\.model3\.json$/i);
  const decoder = new TextDecoder('utf-8');

  let parsedModel: RawModel3Json;
  try {
    const rawText = stripUtf8Bom(decoder.decode(files.get(modelJsonPath)!));
    parsedModel = JSON.parse(rawText) as RawModel3Json;
  } catch (err) {
    throw new Live2dPackValidationError(
      'INVALID_MODEL3_JSON',
      `.model3.json 구문을 해석할 수 없습니다: ${err instanceof Error ? err.message : 'JSON 오류'}`
    );
  }

  const refs = parsedModel?.FileReferences;
  if (!refs || typeof refs !== 'object') {
    throw new Live2dPackValidationError(
      'INVALID_MODEL3_JSON',
      '.model3.json에 FileReferences 항목이 없습니다.'
    );
  }

  // Validate .moc3
  if (!refs.Moc || typeof refs.Moc !== 'string') {
    throw new Live2dPackValidationError('MISSING_MOC3', '.model3.json에 .moc3 모델 경로가 지정되지 않았습니다.');
  }
  const mocResolved = findFileInModelScope(files, baseDir, refs.Moc);
  if (!mocResolved || (files.get(mocResolved)?.byteLength ?? 0) === 0) {
    throw new Live2dPackValidationError(
      'MISSING_MOC3',
      `필수 모델 파일이 누락되었습니다: ${refs.Moc}`
    );
  }

  // Validate Textures
  const rawTextures = Array.isArray(refs.Textures) ? refs.Textures : [];
  if (rawTextures.length === 0) {
    throw new Live2dPackValidationError('MISSING_TEXTURE', '.model3.json에 텍스처 목록이 비어 있습니다.');
  }
  const texturePaths: string[] = [];
  for (const texRel of rawTextures) {
    if (typeof texRel !== 'string' || !texRel.trim()) continue;
    const found = findFileInModelScope(files, baseDir, texRel);
    if (!found || (files.get(found)?.byteLength ?? 0) === 0) {
      throw new Live2dPackValidationError(
        'MISSING_TEXTURE',
        `필수 텍스처 파일이 누락되었습니다: ${texRel}`
      );
    }
    texturePaths.push(found);
  }
  if (texturePaths.length === 0) {
    throw new Live2dPackValidationError('MISSING_TEXTURE', '유효한 텍스처 파일을 찾을 수 없습니다.');
  }

  const warnings: string[] = [];

  // Optional Physics
  let physicsPath: string | undefined;
  if (typeof refs.Physics === 'string' && refs.Physics.trim()) {
    const found = findFileInModelScope(files, baseDir, refs.Physics);
    if (found) {
      physicsPath = found;
    } else {
      warnings.push(`물리 설정 파일이 누락되었습니다: ${refs.Physics}`);
    }
  } else {
    physicsPath = findCompanionSidecar(files, baseDir, modelStem, '.physics3.json');
  }

  // Optional Pose
  let posePath: string | undefined;
  if (typeof refs.Pose === 'string' && refs.Pose.trim()) {
    const found = findFileInModelScope(files, baseDir, refs.Pose);
    if (found) {
      posePath = found;
    } else {
      warnings.push(`포즈 설정 파일이 누락되었습니다: ${refs.Pose}`);
    }
  } else {
    posePath = findCompanionSidecar(files, baseDir, modelStem, '.pose3.json');
  }

  // Optional DisplayInfo (.cdi3.json)
  let cdi3Path: string | undefined;
  if (typeof refs.DisplayInfo === 'string' && refs.DisplayInfo.trim()) {
    const found = findFileInModelScope(files, baseDir, refs.DisplayInfo);
    if (found) cdi3Path = found;
  }
  if (!cdi3Path) {
    cdi3Path = findCompanionSidecar(files, baseDir, modelStem, '.cdi3.json');
  }

  // Optional VTube Studio sidecars (.vtube.json, items_pinned_to_model.json / .items_pinned_to_model.json)
  // Extra sidecars such as *.xyplugin.json and *.userdata3.json are tolerated silently.
  const vtubeJsonPath = findCompanionSidecar(files, baseDir, modelStem, '.vtube.json');
  const itemsPinnedPath = findCompanionSidecar(
    files,
    baseDir,
    modelStem,
    '.items_pinned_to_model.json',
    ['items_pinned_to_model.json']
  );

  // Parse HitAreas from .model3.json
  const hitAreas: Live2dHitAreaEntry[] = [];
  if (Array.isArray(parsedModel.HitAreas)) {
    for (const area of parsedModel.HitAreas) {
      if (!area || typeof area.Id !== 'string' || !area.Id.trim()) continue;
      const id = area.Id.trim();
      const name = (typeof area.Name === 'string' && area.Name.trim()) || id;
      hitAreas.push({
        id,
        name,
        region: classifyLive2dHitAreaRegion(id, name),
      });
    }
  }

  // Parse Groups (EyeBlink & LipSync) from .model3.json
  const eyeBlinkParameterIds: string[] = [];
  const lipSyncParameterIds: string[] = [];
  if (Array.isArray(parsedModel.Groups)) {
    for (const grp of parsedModel.Groups) {
      if (!grp || grp.Target !== 'Parameter' || !Array.isArray(grp.Ids)) continue;
      const ids = grp.Ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
      if (grp.Name === 'EyeBlink') {
        for (const id of ids) {
          if (!eyeBlinkParameterIds.includes(id)) eyeBlinkParameterIds.push(id);
        }
      } else if (grp.Name === 'LipSync') {
        for (const id of ids) {
          if (!lipSyncParameterIds.includes(id)) lipSyncParameterIds.push(id);
        }
      }
    }
  }

  // Expressions (.exp3.json)
  const expressions: Live2dExpressionEntry[] = [];
  const seenExpressionPaths = new Set<string>();
  if (Array.isArray(refs.Expressions)) {
    for (const item of refs.Expressions) {
      if (!item || typeof item.File !== 'string' || !item.File.trim()) continue;
      const found = findFileInModelScope(files, baseDir, item.File);
      const exprName = (typeof item.Name === 'string' && item.Name.trim()) || item.File.replace(/\.exp3\.json$/i, '');
      if (!found) {
        if (opts?.strictReferencedFiles) {
          throw new Live2dPackValidationError(
            'MISSING_REFERENCED_FILE',
            `표정 파일이 누락되었습니다: ${item.File}`
          );
        }
        warnings.push(`표정 파일이 누락되었습니다: ${item.File}`);
        continue;
      }
      seenExpressionPaths.add(found.toLowerCase());
      expressions.push({ name: exprName, file: found });
    }
  }

  // Discover standalone .exp3.json files inside model folder (common in VTube Studio exports!)
  const folderPrefix = baseDir ? `${baseDir.toLowerCase()}/` : '';
  for (const key of files.keys()) {
    if (!key.toLowerCase().endsWith('.exp3.json')) continue;
    if (seenExpressionPaths.has(key.toLowerCase())) continue;
    if (folderPrefix && !key.toLowerCase().startsWith(folderPrefix) && modelCandidates.length > 1) {
      continue;
    }
    const baseName = key.split('/').pop()?.replace(/\.exp3\.json$/i, '') || key;
    seenExpressionPaths.add(key.toLowerCase());
    expressions.push({ name: baseName, file: key });
  }

  // Natural sort expressions (e.g. A..S, F1, F2, ..., F10, F11, F12, N0..N9)
  expressions.sort((a, b) => compareNaturalStrings(a.name, b.name));

  // Motions (.motion3.json)
  const motionGroups: Record<string, string[]> = {};
  const seenMotionPaths = new Set<string>();
  if (refs.Motions && typeof refs.Motions === 'object') {
    for (const [groupName, entries] of Object.entries(refs.Motions)) {
      if (!Array.isArray(entries)) continue;
      const validPaths: string[] = [];
      for (const entry of entries) {
        if (!entry || typeof entry.File !== 'string' || !entry.File.trim()) continue;
        const found = findFileInModelScope(files, baseDir, entry.File);
        if (!found) {
          if (opts?.strictReferencedFiles) {
            throw new Live2dPackValidationError(
              'MISSING_REFERENCED_FILE',
              `모션 파일이 누락되었습니다: ${entry.File}`
            );
          }
          warnings.push(`모션 파일이 누락되었습니다: ${entry.File}`);
          continue;
        }
        seenMotionPaths.add(found.toLowerCase());
        validPaths.push(found);
      }
      if (validPaths.length > 0) {
        validPaths.sort(compareNaturalStrings);
        motionGroups[groupName] = validPaths;
      }
    }
  }

  // Parse .cdi3.json if present
  const cdi3Meta = cdi3Path && files.get(cdi3Path)
    ? parseCdi3JsonText(stripUtf8Bom(decoder.decode(files.get(cdi3Path)!)), cdi3Path)
    : undefined;

  // Parse items_pinned_to_model.json safely if present
  const pinnedItemsCount = itemsPinnedPath && files.get(itemsPinnedPath)
    ? parsePinnedItemsCount(stripUtf8Bom(decoder.decode(files.get(itemsPinnedPath)!)))
    : undefined;

  // Parse .vtube.json if present
  const vtsMeta = vtubeJsonPath && files.get(vtubeJsonPath)
    ? parseVtubeJsonText(stripUtf8Bom(decoder.decode(files.get(vtubeJsonPath)!)), {
        vtubeJsonPath,
        itemsPinnedPath,
        pinnedItemsCount,
        resolveFilePath: (relFile) => findFileInModelScope(files, baseDir, relFile),
      })
    : undefined;

  // Register VTS IdleAnimation or hotkey motions into motionGroups if not listed in model3.json
  if (vtsMeta?.idleAnimationFile) {
    const resolvedIdle = findFileInModelScope(files, baseDir, vtsMeta.idleAnimationFile);
    if (resolvedIdle && !seenMotionPaths.has(resolvedIdle.toLowerCase())) {
      motionGroups.Idle = [...(motionGroups.Idle ?? []), resolvedIdle];
      seenMotionPaths.add(resolvedIdle.toLowerCase());
    }
  }
  if (vtsMeta?.hotkeys) {
    for (const hk of vtsMeta.hotkeys) {
      if (hk.resolvedPath && hk.resolvedPath.toLowerCase().endsWith('.motion3.json')) {
        if (!seenMotionPaths.has(hk.resolvedPath.toLowerCase())) {
          const groupKey = hk.name || 'Hotkey';
          motionGroups[groupKey] = [...(motionGroups[groupKey] ?? []), hk.resolvedPath];
          seenMotionPaths.add(hk.resolvedPath.toLowerCase());
        }
      }
    }
  }

  // Discover standalone .motion3.json files inside model folder (e.g. soya.motion3.json, lei.motion3.json, sleep.motion3.json)
  const standaloneMotions = Array.from(files.keys())
    .filter((key) => {
      if (!key.toLowerCase().endsWith('.motion3.json')) return false;
      if (seenMotionPaths.has(key.toLowerCase())) return false;
      if (folderPrefix && !key.toLowerCase().startsWith(folderPrefix) && modelCandidates.length > 1) {
        return false;
      }
      return true;
    })
    .sort(compareNaturalStrings);

  for (const motionPath of standaloneMotions) {
    const stem = motionPath.split('/').pop()?.replace(/\.motion3\.json$/i, '') || 'Motion';
    seenMotionPaths.add(motionPath.toLowerCase());
    const groupKey = /idle|default/i.test(stem) ? 'Idle' : stem;
    motionGroups[groupKey] = [...(motionGroups[groupKey] ?? []), motionPath];
  }

  // Extract all .physics3.json Output[].Destination.Id parameter IDs to exclude solver-driven ghost buttons
  const physicsOutputParamIds =
    physicsPath && files.get(physicsPath)
      ? extractPhysicsOutputParamIdsFromText(decoder.decode(files.get(physicsPath)!))
      : undefined;

  // Auto-generate quick actions (priority: vtube > exp3 > motion > refined cdi3, excluding physics outputs)
  const rawQuickActions = buildAutoLive2dQuickActions({
    vtsMeta,
    cdi3Meta,
    expressions,
    motionGroups,
    physicsOutputParamIds,
  });

  // Auto-discover in-zip *.txt hotkey description files (e.g. key.txt) and apply hints + Korean labels
  const discoveredKeyTxt = extractKeyTxtEntriesFromZipFiles(
    files,
    baseDir,
    modelCandidates.length <= 1
  );
  const keyTxtApplied = applyKeyTxtEntriesToQuickActions({
    quickActions: rawQuickActions,
    expressions,
    entries: discoveredKeyTxt.entries,
    cdi3ParameterDisplayNames: cdi3Meta?.parameterDisplayNames,
  });
  const quickActions = keyTxtApplied.quickActions;
  const suggestedGimmickLabels =
    Object.keys(keyTxtApplied.displayLabels).length > 0 ? keyTxtApplied.displayLabels : undefined;
  const baseMoodBindings = buildSuggestedLive2dMoodBindings(expressions, motionGroups);
  const suggestedMoodBindings = inferLive2dMoodBindingsFromLabels({
    expressions,
    motionGroups,
    quickActions,
    displayLabels: suggestedGimmickLabels,
    keyTxtEntries: discoveredKeyTxt.entries,
    existingBindings: baseMoodBindings,
    overwriteExisting: false,
  });

  // Pick thumbnail candidate without decoding huge 8K texture atlases when a preview/icon exists:
  // 1) VTS iconPath -> 2) explicit preview/thumb/icon/portrait image -> 3) unreferenced image outside texturePaths -> 4) first texture
  const referencedTexSet = new Set(texturePaths.map((p) => p.toLowerCase()));
  const imageKeys = Array.from(files.keys())
    .filter((k) => /\.(png|webp|jpe?g)$/i.test(k))
    .sort(compareNaturalStrings);
  const scopedImages = folderPrefix
    ? imageKeys.filter((k) => k.toLowerCase().startsWith(folderPrefix))
    : imageKeys;
  const candidateImages = scopedImages.length > 0 ? scopedImages : imageKeys;

  const unreferencedImages = candidateImages.filter(
    (k) => !referencedTexSet.has(k.toLowerCase())
  );
  const previewPath =
    (vtsMeta?.iconPath && files.has(vtsMeta.iconPath) ? vtsMeta.iconPath : undefined) ??
    unreferencedImages.find((k) => /(preview|thumb|icon|portrait)/i.test(k)) ??
    unreferencedImages[0] ??
    candidateImages.find((k) => /(preview|thumb|icon|portrait)/i.test(k)) ??
    texturePaths[0];
  const previewBytes = previewPath ? files.get(previewPath) : undefined;
  const thumbnailCandidate =
    previewPath && previewBytes
      ? {
          path: previewPath,
          bytes: previewBytes,
          mimeType: guessMimeTypeFromPath(previewPath),
        }
      : undefined;

  const metadata: Live2dPackMetadata = {
    modelJsonPath,
    moc3Path: mocResolved,
    texturePaths,
    ...(physicsPath ? { physicsPath } : {}),
    ...(posePath ? { posePath } : {}),
    ...(cdi3Path ? { cdi3Path } : {}),
    ...(vtubeJsonPath ? { vtubeJsonPath } : {}),
    ...(itemsPinnedPath ? { itemsPinnedPath } : {}),
    ...(hitAreas.length > 0 ? { hitAreas } : {}),
    ...(eyeBlinkParameterIds.length > 0 ? { eyeBlinkParameterIds } : {}),
    ...(lipSyncParameterIds.length > 0 ? { lipSyncParameterIds } : {}),
    expressions,
    motionGroups,
    ...(vtsMeta ? { vtsMeta } : {}),
    ...(cdi3Meta ? { cdi3Meta } : {}),
    ...(quickActions.length > 0 ? { quickActions } : {}),
    ...(discoveredKeyTxt.detectedFiles.length > 0 ? { detectedKeyTxtFiles: discoveredKeyTxt.detectedFiles } : {}),
    ...(discoveredKeyTxt.entries.length > 0 ? { keyTxtEntries: discoveredKeyTxt.entries } : {}),
    ...(suggestedGimmickLabels ? { suggestedGimmickLabels } : {}),
    warnings,
    fileCount: files.size,
  };

  return {
    files,
    metadata,
    modelCandidates,
    suggestedMoodBindings,
    thumbnailCandidate,
  };
}

export function parseLive2dZipBytes(
  zipBytes: Uint8Array,
  opts?: { strictReferencedFiles?: boolean; modelJsonPath?: string }
): Live2dParsedArchive {
  const index = extractNormalizedLive2dZipIndex(zipBytes);
  return parseLive2dFromZipIndex(index, opts);
}
