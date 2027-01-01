import { unzipSync } from 'fflate';
import type {
  Live2dExpressionEntry,
  Live2dMoodBinding,
  Live2dPackMetadata,
} from '../types/companion.ts';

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

export interface Live2dParsedArchive {
  files: Map<string, Uint8Array>;
  metadata: Live2dPackMetadata;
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
    Expressions?: Array<{ Name?: string; File?: string }>;
    Motions?: Record<string, Array<{ File?: string }>>;
  };
}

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
  return null;
}

function guessMimeTypeFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

const MOOD_MATCH_RULES: ReadonlyArray<{ moodKey: string; patterns: RegExp[] }> = [
  { moodKey: 'neutral', patterns: [/neutral/i, /normal/i, /default/i, /idle/i, /기본/, /평온/] },
  { moodKey: 'happy', patterns: [/happy/i, /smile/i, /joy/i, /laugh/i, /fun/i, /기쁨/, /웃/, /행복/] },
  { moodKey: 'shy', patterns: [/shy/i, /blush/i, /embarrass/i, /bashful/i, /수줍/, /부끄/, /홍조/] },
  { moodKey: 'surprised', patterns: [/surpris/i, /shock/i, /astonish/i, /wow/i, /놀람/, /깜짝/] },
  { moodKey: 'sad', patterns: [/sad/i, /cry/i, /tear/i, /depress/i, /sorry/i, /슬픔/, /울/] },
  { moodKey: 'angry', patterns: [/angry/i, /mad/i, /furious/i, /pout/i, /annoy/i, /화남/, /분노/, /짜증/] },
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

export function parseLive2dZipBytes(
  zipBytes: Uint8Array,
  opts?: { strictReferencedFiles?: boolean }
): Live2dParsedArchive {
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
    const normalized = normalizeZipPath(rawKey);
    if (!normalized || normalized.endsWith('/')) continue;
    if (normalized.startsWith('__MACOSX/') || normalized.endsWith('/.DS_Store') || normalized === '.DS_Store') {
      continue;
    }
    files.set(normalized, content);
  }

  // Locate .model3.json (prefer shallowest path)
  const modelCandidates = Array.from(files.keys())
    .filter((p) => p.toLowerCase().endsWith('.model3.json'))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));

  if (modelCandidates.length === 0) {
    throw new Live2dPackValidationError(
      'MISSING_MODEL3',
      '압축 파일 안에서 .model3.json 설정 파일을 찾을 수 없습니다.'
    );
  }

  const modelJsonPath = modelCandidates[0];
  const baseDir = modelJsonPath.includes('/') ? modelJsonPath.slice(0, modelJsonPath.lastIndexOf('/')) : '';

  let parsedModel: RawModel3Json;
  try {
    const rawText = new TextDecoder('utf-8').decode(files.get(modelJsonPath)!);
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
  }

  // Expressions (.exp3.json)
  const expressions: Live2dExpressionEntry[] = [];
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
      expressions.push({ name: exprName, file: found });
    }
  }

  // Also discover standalone .exp3.json files if model3 did not list them
  if (expressions.length === 0) {
    for (const key of files.keys()) {
      if (key.toLowerCase().endsWith('.exp3.json')) {
        const baseName = key.split('/').pop()?.replace(/\.exp3\.json$/i, '') || key;
        expressions.push({ name: baseName, file: key });
      }
    }
  }

  // Motions (.motion3.json)
  const motionGroups: Record<string, string[]> = {};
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
        validPaths.push(found);
      }
      if (validPaths.length > 0) {
        motionGroups[groupName] = validPaths;
      }
    }
  }

  // Pick thumbnail candidate: prefer explicit preview/icon image outside texture atlas, fallback to first texture
  const imageKeys = Array.from(files.keys()).filter((k) => /\.(png|webp|jpe?g)$/i.test(k));
  const previewPath =
    imageKeys.find((k) => /(preview|thumb|icon|portrait)/i.test(k)) ?? texturePaths[0];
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
    expressions,
    motionGroups,
    warnings,
    fileCount: files.size,
  };

  return {
    files,
    metadata,
    suggestedMoodBindings: buildSuggestedLive2dMoodBindings(expressions, motionGroups),
    thumbnailCandidate,
  };
}
