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

/**
 * Recovers raw UTF-8 byte strings that older ZIP packers emitted without UTF-8 flag bit 11
 * (which unzipSync decodes as Latin-1 bytes 0x80..0xFF), while preserving valid Unicode paths.
 */
function recoverUtf8ZipName(rawPath: string): string {
  if (!rawPath) return '';
  let hasHighLatin1 = false;
  let allLatin1 = true;
  for (let i = 0; i < rawPath.length; i++) {
    const code = rawPath.charCodeAt(i);
    if (code > 0xff) {
      allLatin1 = false;
      break;
    }
    if (code >= 0x80) {
      hasHighLatin1 = true;
    }
  }
  if (allLatin1 && hasHighLatin1) {
    try {
      const bytes = new Uint8Array(rawPath.length);
      for (let i = 0; i < rawPath.length; i++) {
        bytes[i] = rawPath.charCodeAt(i);
      }
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return rawPath;
    }
  }
  return rawPath;
}

export function normalizeLive2dArchivePath(rawPath: string): string {
  return recoverUtf8ZipName(rawPath)
    .normalize('NFC')
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/')
    .trim();
}

function resolveRelativePath(baseDir: string, relPath: string): string {
  const cleanRel = relPath.normalize('NFC');
  const combined = baseDir ? `${baseDir}/${cleanRel}` : cleanRel;
  const parts = normalizeLive2dArchivePath(combined).split('/');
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
  { moodKey: 'neutral', patterns: [/neutral/i, /normal/i, /default/i, /idle/i, /기본/, /평온/, /通常/] },
  { moodKey: 'happy', patterns: [/happy/i, /smile/i, /joy/i, /laugh/i, /fun/i, /기쁨/, /웃/, /행복/, /笑顔/] },
  { moodKey: 'shy', patterns: [/shy/i, /blush/i, /embarrass/i, /bashful/i, /수줍/, /부끄/, /홍조/, /照れ/, /赤面/] },
  { moodKey: 'surprised', patterns: [/surpris/i, /shock/i, /astonish/i, /wow/i, /놀람/, /깜짝/, /驚/] },
  { moodKey: 'sad', patterns: [/sad/i, /cry/i, /tear/i, /depress/i, /sorry/i, /슬픔/, /울/, /悲/, /涙/] },
  { moodKey: 'angry', patterns: [/angry/i, /mad/i, /furious/i, /pout/i, /annoy/i, /화남/, /분노/, /짜증/, /怒/] },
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
    if (expressions.length > 0 || idleGroup) {
      bindings.neutral = {
        ...(expressions[0] ? { expressionName: expressions[0].name } : {}),
        ...(idleGroup ? { motionGroup: idleGroup, motionIndex: 0 } : {}),
      };
    }
  }

  return bindings;
}

function extractNormalizedZipFiles(zipBytes: Uint8Array): Map<string, Uint8Array> {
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

  const files = new Map<string, Uint8Array>();
  for (const [rawKey, content] of Object.entries(unzipped)) {
    const normalized = normalizeLive2dArchivePath(rawKey);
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
  }
  return files;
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
  suffixLower: string
): string | undefined {
  const matches = Array.from(files.keys()).filter((p) => p.toLowerCase().endsWith(suffixLower));
  if (matches.length === 0) return undefined;

  // Prefer same directory + matching stem
  const sameDir = matches.filter((p) => getDirOf(p).toLowerCase() === baseDir.toLowerCase());
  if (sameDir.length > 0) {
    const stemMatch = sameDir.find((p) =>
      getBaseStem(p, new RegExp(`${suffixLower.replace(/\./g, '\\.')}$`, 'i')).toLowerCase() ===
      modelStem.toLowerCase()
    );
    return stemMatch ?? sameDir[0];
  }

  // Fallback to nested inside baseDir
  if (baseDir) {
    const underBase = matches.filter((p) => p.toLowerCase().startsWith(`${baseDir.toLowerCase()}/`));
    if (underBase.length > 0) {
      return underBase.sort((a, b) => a.split('/').length - b.split('/').length)[0];
    }
  }

  // Fallback to archive-wide shallowest match if only one model or shared config
  return matches.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))[0];
}

function buildModelCandidatesFromFiles(files: Map<string, Uint8Array>): Live2dModelCandidate[] {
  const decoder = new TextDecoder('utf-8');
  const modelPaths = Array.from(files.keys())
    .filter((p) => p.toLowerCase().endsWith('.model3.json'))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));

  return modelPaths.map((modelJsonPath) => {
    const folderPath = getDirOf(modelJsonPath);
    const stem = getBaseStem(modelJsonPath, /\.model3\.json$/i);
    let textureCount = 0;
    let expressionCount = 0;
    let displayName = stem;

    try {
      const parsed = JSON.parse(decoder.decode(files.get(modelJsonPath)!)) as RawModel3Json;
      textureCount = Array.isArray(parsed.FileReferences?.Textures)
        ? parsed.FileReferences!.Textures.length
        : 0;
      expressionCount = Array.isArray(parsed.FileReferences?.Expressions)
        ? parsed.FileReferences!.Expressions.length
        : 0;
    } catch {
      // Keep defaults for preview listing
    }

    const vtubePath = findCompanionSidecar(files, folderPath, stem, '.vtube.json');
    if (vtubePath) {
      try {
        const vtubeRaw = JSON.parse(decoder.decode(files.get(vtubePath)!)) as { Name?: string };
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

export function listLive2dModelCandidates(zipBytes: Uint8Array): Live2dModelCandidate[] {
  const files = extractNormalizedZipFiles(zipBytes);
  return buildModelCandidatesFromFiles(files);
}

export function parseLive2dZipBytes(
  zipBytes: Uint8Array,
  opts?: { strictReferencedFiles?: boolean; modelJsonPath?: string }
): Live2dParsedArchive {
  const files = extractNormalizedZipFiles(zipBytes);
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
    const rawText = decoder.decode(files.get(modelJsonPath)!);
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
  const mocResolved = findFileInMap(files, resolveRelativePath(baseDir, refs.Moc));
  if (!mocResolved || (files.get(mocResolved)?.byteLength ?? 0) === 0) {
    throw new Live2dPackValidationError(
      'MISSING_MOC3',
      `필수 모델 파일(.moc3)이 누락되었습니다: ${refs.Moc}`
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
    const found = findFileInMap(files, resolveRelativePath(baseDir, texRel));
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
    const found = findFileInMap(files, resolveRelativePath(baseDir, refs.Physics));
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
    const found = findFileInMap(files, resolveRelativePath(baseDir, refs.Pose));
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
    const found = findFileInMap(files, resolveRelativePath(baseDir, refs.DisplayInfo));
    if (found) cdi3Path = found;
  }
  if (!cdi3Path) {
    cdi3Path = findCompanionSidecar(files, baseDir, modelStem, '.cdi3.json');
  }

  // Optional VTube Studio sidecars (.vtube.json, .items_pinned_to_model.json)
  const vtubeJsonPath = findCompanionSidecar(files, baseDir, modelStem, '.vtube.json');
  const itemsPinnedPath = findCompanionSidecar(files, baseDir, modelStem, '.items_pinned_to_model.json');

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
      const found = findFileInMap(files, resolveRelativePath(baseDir, item.File));
      const exprName = (typeof item.Name === 'string' && item.Name.trim()) || item.File.replace(/\.exp3\.json$/i, '');
      if (!found) {
        if (opts?.strictReferencedFiles) {
          throw new Live2dPackValidationError(
            'MISSING_REFERENCED_FILE',
            `표정 파일(.exp3.json)이 누락되었습니다: ${item.File}`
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

  // Motions (.motion3.json)
  const motionGroups: Record<string, string[]> = {};
  const seenMotionPaths = new Set<string>();
  if (refs.Motions && typeof refs.Motions === 'object') {
    for (const [groupName, entries] of Object.entries(refs.Motions)) {
      if (!Array.isArray(entries)) continue;
      const validPaths: string[] = [];
      for (const entry of entries) {
        if (!entry || typeof entry.File !== 'string' || !entry.File.trim()) continue;
        const found = findFileInMap(files, resolveRelativePath(baseDir, entry.File));
        if (!found) {
          if (opts?.strictReferencedFiles) {
            throw new Live2dPackValidationError(
              'MISSING_REFERENCED_FILE',
              `모션 파일(.motion3.json)이 누락되었습니다: ${entry.File}`
            );
          }
          warnings.push(`모션 파일이 누락되었습니다: ${entry.File}`);
          continue;
        }
        seenMotionPaths.add(found.toLowerCase());
        validPaths.push(found);
      }
      if (validPaths.length > 0) {
        motionGroups[groupName] = validPaths;
      }
    }
  }

  // Parse .cdi3.json if present
  const cdi3Meta = cdi3Path && files.get(cdi3Path)
    ? parseCdi3JsonText(decoder.decode(files.get(cdi3Path)!), cdi3Path)
    : undefined;

  // Parse .items_pinned_to_model.json safely if present
  const pinnedItemsCount = itemsPinnedPath && files.get(itemsPinnedPath)
    ? parsePinnedItemsCount(decoder.decode(files.get(itemsPinnedPath)!))
    : undefined;

  // Parse .vtube.json if present
  const vtsMeta = vtubeJsonPath && files.get(vtubeJsonPath)
    ? parseVtubeJsonText(decoder.decode(files.get(vtubeJsonPath)!), {
        vtubeJsonPath,
        itemsPinnedPath,
        pinnedItemsCount,
        resolveFilePath: (relFile) => {
          const direct = findFileInMap(files, resolveRelativePath(baseDir, relFile));
          if (direct) return direct;
          // Also try matching by basename inside model directory for flat VTS references
          const lowerBase = relFile.replace(/\\/g, '/').split('/').pop()?.toLowerCase();
          if (!lowerBase) return null;
          for (const key of files.keys()) {
            if (folderPrefix && !key.toLowerCase().startsWith(folderPrefix) && modelCandidates.length > 1) {
              continue;
            }
            if (key.split('/').pop()?.toLowerCase() === lowerBase) {
              return key;
            }
          }
          return null;
        },
      })
    : undefined;

  // Register VTS IdleAnimation or hotkey motions into motionGroups if not listed in model3.json
  if (vtsMeta?.idleAnimationFile) {
    const resolvedIdle = findFileInMap(files, vtsMeta.idleAnimationFile);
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

  // Auto-generate quick actions from VTS hotkeys + CDI3 gimmick params + expressions
  const quickActions = buildAutoLive2dQuickActions({
    vtsMeta,
    cdi3Meta,
    expressions,
    motionGroups,
  });

  // Pick thumbnail candidate: prefer VTS icon or explicit preview/icon image, fallback to first texture
  const imageKeys = Array.from(files.keys()).filter((k) => /\.(png|webp|jpe?g)$/i.test(k));
  const previewPath =
    (vtsMeta?.iconPath && files.has(vtsMeta.iconPath) ? vtsMeta.iconPath : undefined) ??
    imageKeys.find((k) => /(preview|thumb|icon|portrait)/i.test(k)) ??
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
    warnings,
    fileCount: files.size,
  };

  return {
    files,
    metadata,
    modelCandidates,
    suggestedMoodBindings: buildSuggestedLive2dMoodBindings(expressions, motionGroups),
    thumbnailCandidate,
  };
}
