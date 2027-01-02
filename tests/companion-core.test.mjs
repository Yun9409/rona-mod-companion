import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

import {
  CompanionStorageService,
  KEY_BLOB_FREELIST,
  KEY_BLOB_MANIFEST,
  createMemoryStorageDriver,
} from '../src/services/companionStorage.ts';
import {
  Live2dPackValidationError,
  classifyLive2dHitAreaRegion,
  extractNormalizedLive2dZipIndex,
  extractPhysicsOutputParamIdsFromText,
  listLive2dModelCandidates,
  normalizeLive2dArchivePath,
  parseLive2dFromZipIndex,
  parseLive2dZipBytes,
} from '../src/avatars/live2dPackParser.ts';
import {
  Live2dExpressionManager,
  applySafeParamValue,
  applySafePartOpacity,
  computeEmotionIntensityParams,
  computeGpuSafeTextureDimensions,
  computeLive2dProjection,
  computeModelVertexBounds,
  detectAndRecoverAbnormalInvisibleFrame,
  evaluateLive2dFramingCalibration,
  evaluateMotionCurve,
  normalizeVtsInitialViewerTransform,
  parseExp3JsonText,
  releaseCubismResources,
  resolveCubismRenderOrders,
  stepCubismPoseGroups,
  verifyMocConsistency,
} from '../src/avatars/live2dWebglRenderer.ts';
import {
  Live2dPhysicsSolver,
  directionToRadian,
  normalizePhysicsParameterValue,
  parsePhysics3JsonText,
} from '../src/avatars/live2dPhysicsSolver.ts';
import {
  buildAutoLive2dQuickActions,
  parseCdi3JsonText,
  parseVtubeJsonText,
  resolveCdi3ParameterLabel,
} from '../src/avatars/vtsPackParser.ts';
import {
  buildCompanionSystemPrompt,
  buildIdleOutreachPrompt,
  clampEmotionIntensity,
  evaluateIdleOutreachGuard,
  isWithinQuietHours,
  parseCompanionResponse,
  runCompanionDialogueTurn,
  selectActiveLorebookEntries,
  selectOutreachMemorySnippets,
  splitDialogueIntoQueue,
} from '../src/services/dialogueEngine.ts';
import {
  extractPngCardJson,
  mergeLorebookEntries,
  normalizeCharacterCardPayload,
  normalizeLorebookEntries,
  parseCompanionLorebookJson,
} from '../src/services/cardImporter.ts';
import {
  DEFAULT_TOUCH_COOLDOWN_MS,
  ReservedAvatarAdapter,
  buildAvatarMountKey,
  clampViewerTransform,
  computeTypingLipSyncLevel,
  evaluateAvatarGesture,
  evaluateAvatarTouchInteraction,
  getAvatarTypeSupportInfo,
  resolveAvatarHitTarget,
  resolveAvatarTouchZone,
} from '../src/avatars/avatarAdapter.ts';
import {
  analyzeArchiveTextureOptimization,
  inspectLive2dZipTextureReport,
  optimizeLive2dZipTextures,
  readImageDimensions,
  rewriteModel3Textures,
} from '../src/services/textureOptimizer.ts';
import {
  DEFAULT_GIMMICK_LLM_CHUNK_SIZE,
  DEFAULT_GIMMICK_LLM_CHUNK_TIMEOUT_MS,
  DEFAULT_GIMMICK_LLM_FIRST_CHUNK_TIMEOUT_MS,
  DEFAULT_GIMMICK_LLM_REINFORCE_CHUNK_SIZE,
  MAX_GIMMICK_LLM_MAX_TOKENS,
  MIN_GIMMICK_LLM_MAX_TOKENS,
  applyKeyTxtEntriesToQuickActions,
  decodeKeyTxtBytes,
  expandEquivalentHotkeys,
  extractKeyTxtEntriesFromZipFiles,
  formatGimmickTranslationToast,
  inferLive2dMoodBindingsFromLabels,
  normalizeHotkeySpec,
  parseGimmickKeyTxt,
  resolveGimmickDisplayLabel,
  translateGimmickLabelOffline,
  translatePackGimmickLabels,
  tryParseLlmGimmickPayload,
  tryRecoverLlmGimmickPayloadFromThinking,
  validateLlmTranslatedLabel,
} from '../src/services/gimmickLabelService.ts';
import {
  COMPANION_OVERLAY_ALLOWED_ACTIONS,
  createDesktopOverlayBridge,
  sanitizeCompanionOverlayRequest,
} from '../src/services/desktopOverlayBridge.ts';
import {
  findMatchingQuickActionForKeyEvent,
  formatHotkeyDisplay,
  formatHotkeyKeycaps,
  isEditableKeyboardTarget,
  isRegisteredChordPrefixKey,
  matchesHotkeyBinding,
  parseHotkeyHint,
} from '../src/services/hotkeyMatcher.ts';
import { createAvatarAdapter } from '../src/avatars/avatarFactory.ts';
import {
  SpinePackValidationError,
  parseSpineZipBytes,
} from '../src/avatars/spinePackParser.ts';
import {
  VrmPackValidationError,
  parseVrmBytes,
} from '../src/avatars/vrmPackParser.ts';
import {
  AvatarPackTransferError,
  exportAvatarPackToZipBytes,
  importAvatarPackFromZipBytes,
} from '../src/services/avatarPackTransfer.ts';
import {
  analyzeSpeechCharViseme,
  buildSpeechLipSyncTimeline,
  computeAudioRmsLevel,
  evaluateSpeechLipSyncCurve,
} from '../src/services/lipSyncEngine.ts';
import {
  AVATAR_PACK_OVERSIZE_BYTES,
  DEFAULT_STAGE_SETTINGS,
  resolveStageLightingTone,
} from '../src/types/companion.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function utf8Bytes(str) {
  return new TextEncoder().encode(str);
}

test('companionStorage: 0-byte blob reclaim, freelist reuse, and storage usage total', async () => {
  const driver = createMemoryStorageDriver();
  const storage = new CompanionStorageService(driver);

  const pack = await storage.createStaticAvatarPack({ name: 'Test Avatar' });
  const imgA = new Uint8Array(1024).fill(7);
  const imgB = new Uint8Array(2048).fill(9);

  const updated1 = await storage.upsertStaticExpression({
    packId: pack.id,
    moodKey: 'neutral',
    label: '기본',
    bytes: imgA,
    mimeType: 'image/webp',
    source: 'upload',
  });
  const keyNeutral = updated1.expressions?.neutral?.blobKey;
  assert.equal(keyNeutral, 'companion:blob:item:1');
  assert.equal(driver.blobs.get(keyNeutral)?.bytes.byteLength, 1024);

  const updated2 = await storage.upsertStaticExpression({
    packId: pack.id,
    moodKey: 'happy',
    label: '기쁨',
    bytes: imgB,
    mimeType: 'image/webp',
    source: 'upload',
  });
  const keyHappy = updated2.expressions?.happy?.blobKey;
  assert.equal(keyHappy, 'companion:blob:item:2');
  assert.equal(updated2.totalBytes, 3072);

  const summaryBefore = await storage.getStorageUsageSummary();
  assert.equal(summaryBefore.totalBytes, 3072);
  assert.equal(summaryBefore.avatarBytes, 3072);
  assert.equal(summaryBefore.freelistCount, 0);

  // Delete single expression -> 0-byte overwrite + returned to freelist
  await storage.deleteStaticExpression(pack.id, 'neutral');
  assert.equal(driver.blobs.get(keyNeutral)?.bytes.byteLength, 0);
  const freelistAfterSingle = await storage.getBlobFreelist();
  assert.deepEqual(freelistAfterSingle, ['companion:blob:item:1']);

  // Next allocation must reuse companion:blob:item:1 from freelist
  const imgC = new Uint8Array(512).fill(3);
  const updated3 = await storage.upsertStaticExpression({
    packId: pack.id,
    moodKey: 'shy',
    label: '수줍음',
    bytes: imgC,
    mimeType: 'image/png',
    source: 'generated',
  });
  assert.equal(updated3.expressions?.shy?.blobKey, 'companion:blob:item:1');
  assert.equal(driver.blobs.get('companion:blob:item:1')?.bytes.byteLength, 512);
  assert.deepEqual(await storage.getBlobFreelist(), []);
  assert.equal(updated3.totalBytes, 2560);

  // Delete entire avatar pack -> all blobs overwritten to 0 bytes and returned to freelist
  const delRes = await storage.deleteAvatarPack(pack.id);
  assert.equal(delRes.deleted, true);
  assert.equal(delRes.reclaimedBytes, 2560);
  assert.equal(driver.blobs.get('companion:blob:item:1')?.bytes.byteLength, 0);
  assert.equal(driver.blobs.get('companion:blob:item:2')?.bytes.byteLength, 0);

  const freelistFinal = await driver.get(KEY_BLOB_FREELIST);
  assert.deepEqual(new Set(freelistFinal), new Set(['companion:blob:item:1', 'companion:blob:item:2']));

  const summaryAfter = await storage.getStorageUsageSummary();
  assert.equal(summaryAfter.totalBytes, 0);
  assert.equal(summaryAfter.freelistCount, 2);

  // Verify orphan cleanup reclaims unreferenced manifest entries
  await storage.saveManagedBlob(new Uint8Array(400).fill(5), 'application/octet-stream', {
    ownerType: 'avatar-expression',
    ownerId: 'deleted-pack-id',
  });
  const orphanSummary = await storage.getStorageUsageSummary();
  assert.equal(orphanSummary.orphanCount, 1);
  assert.equal(orphanSummary.orphanBytes, 400);

  const cleanup = await storage.cleanupOrphanedStorage();
  assert.equal(cleanup.reclaimedKeys.length, 1);
  assert.equal(cleanup.reclaimedBytes, 400);
  assert.deepEqual(await driver.get(KEY_BLOB_MANIFEST), {});
});

test('live2dPackParser: validates model3.json, extracts expressions/motions, and rejects missing required files', () => {
  const model3 = {
    Version: 3,
    FileReferences: {
      Moc: 'heroine.moc3',
      Textures: ['textures/texture_00.png'],
      Physics: 'heroine.physics3.json',
      Expressions: [
        { Name: 'Smile', File: 'exp/smile.exp3.json' },
        { Name: 'Blush', File: 'exp/blush.exp3.json' },
      ],
      Motions: {
        Idle: [{ File: 'motions/idle_01.motion3.json' }],
        TapHappy: [{ File: 'motions/happy_01.motion3.json' }],
      },
    },
  };

  const validZip = zipSync({
    'heroine/heroine.model3.json': utf8Bytes(JSON.stringify(model3)),
    'heroine/heroine.moc3': new Uint8Array([0x4d, 0x4f, 0x43, 0x33, 0x01, 0x02]),
    'heroine/textures/texture_00.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    'heroine/heroine.physics3.json': utf8Bytes('{"Version":3}'),
    'heroine/exp/smile.exp3.json': utf8Bytes('{"Type":"Live2D Expression","Parameters":[]}'),
    'heroine/exp/blush.exp3.json': utf8Bytes('{"Type":"Live2D Expression","Parameters":[]}'),
    'heroine/motions/idle_01.motion3.json': utf8Bytes('{"Version":3,"Meta":{"Duration":2},"Curves":[]}'),
    'heroine/motions/happy_01.motion3.json': utf8Bytes('{"Version":3,"Meta":{"Duration":1.5},"Curves":[]}'),
  });

  const parsed = parseLive2dZipBytes(validZip);
  assert.equal(parsed.metadata.modelJsonPath, 'heroine/heroine.model3.json');
  assert.equal(parsed.metadata.moc3Path, 'heroine/heroine.moc3');
  assert.deepEqual(parsed.metadata.texturePaths, ['heroine/textures/texture_00.png']);
  assert.equal(parsed.metadata.physicsPath, 'heroine/heroine.physics3.json');
  assert.equal(parsed.metadata.expressions.length, 2);
  assert.deepEqual(Object.keys(parsed.metadata.motionGroups), ['Idle', 'TapHappy']);
  assert.equal(parsed.suggestedMoodBindings.happy?.expressionName, 'Smile');
  assert.equal(parsed.suggestedMoodBindings.shy?.expressionName, 'Blush');
  assert.equal(parsed.metadata.warnings.length, 0);

  // Missing .model3.json
  const noModelZip = zipSync({ 'readme.txt': utf8Bytes('hello') });
  assert.throws(
    () => parseLive2dZipBytes(noModelZip),
    (err) => err instanceof Live2dPackValidationError && err.code === 'MISSING_MODEL3'
  );

  // Missing .moc3
  const missingMocZip = zipSync({
    'heroine.model3.json': utf8Bytes(JSON.stringify(model3)),
    'textures/texture_00.png': new Uint8Array([1, 2, 3]),
  });
  assert.throws(
    () => parseLive2dZipBytes(missingMocZip),
    (err) => err instanceof Live2dPackValidationError && err.code === 'MISSING_MOC3'
  );

  // Missing texture
  const missingTexZip = zipSync({
    'heroine.model3.json': utf8Bytes(JSON.stringify(model3)),
    'heroine.moc3': new Uint8Array([1, 2, 3, 4]),
  });
  assert.throws(
    () => parseLive2dZipBytes(missingTexZip),
    (err) => err instanceof Live2dPackValidationError && err.code === 'MISSING_TEXTURE'
  );

  // Missing optional expression produces warning in lenient mode and throws in strict mode
  const missingExpZip = zipSync({
    'heroine.model3.json': utf8Bytes(JSON.stringify(model3)),
    'heroine.moc3': new Uint8Array([1, 2, 3, 4]),
    'textures/texture_00.png': new Uint8Array([1, 2, 3, 4]),
  });
  const lenient = parseLive2dZipBytes(missingExpZip);
  assert.ok(lenient.metadata.warnings.length > 0);
  assert.throws(
    () => parseLive2dZipBytes(missingExpZip, { strictReferencedFiles: true }),
    (err) => err instanceof Live2dPackValidationError && err.code === 'MISSING_REFERENCED_FILE'
  );
});

test('dialogueEngine: parses JSON, inline mood tags, innerThought separation, and neutral fallback', () => {
  // 1) Structured JSON with innerThought
  const jsonInput = '```json\n{"mood":"happy","text":"반가워요! 오늘 날씨 정말 좋네요. 같이 산책할까요?","innerThought":"기분이 좋아 보여서 다행이다."}\n```';
  const parsedJson = parseCompanionResponse(jsonInput);
  assert.equal(parsedJson.parseMode, 'json');
  assert.equal(parsedJson.mood, 'happy');
  assert.equal(parsedJson.innerThought, '기분이 좋아 보여서 다행이다.');
  assert.ok(parsedJson.text.includes('반가워요'));

  // 2) Inline [mood:...] and [thought:...] tags
  const tagInput = '[mood:shy] [thought:너무 가까이 오면 떨리는데...] 아, 안녕하세요. 기다리고 있었어요.';
  const parsedTag = parseCompanionResponse(tagInput);
  assert.equal(parsedTag.parseMode, 'tag');
  assert.equal(parsedTag.mood, 'shy');
  assert.equal(parsedTag.innerThought, '너무 가까이 오면 떨리는데...');
  assert.equal(parsedTag.text, '아, 안녕하세요. 기다리고 있었어요.');

  // 3) Malformed JSON -> graceful neutral fallback
  const brokenInput = '{"mood": "surprised", "text": "중간에 끊긴 출력';
  const parsedBroken = parseCompanionResponse(brokenInput);
  assert.equal(parsedBroken.parseMode, 'fallback');
  assert.equal(parsedBroken.mood, 'neutral');
  assert.equal(parsedBroken.text, brokenInput);

  // 4) Queue splitting bounds long text into 2..4 segments
  const longText =
    '첫 번째 문장은 오늘 하루를 돌아보는 인사입니다. 두 번째 문장은 맛있는 저녁 메뉴를 고민하는 이야기입니다. 세 번째 문장은 내일 일정을 함께 정리하자는 제안입니다. 네 번째 문장은 편안한 밤을 보내라는 마무리 인사입니다. 다섯 번째 문장은 내일 다시 만나자는 약속입니다.';
  const segments = splitDialogueIntoQueue(longText, 4);
  assert.ok(segments.length >= 2 && segments.length <= 4);

  // 5) Stage 3 avatar types (spine & vrm) are now supported and wired to real adapters
  assert.equal(getAvatarTypeSupportInfo('spine').supported, true);
  assert.equal(getAvatarTypeSupportInfo('vrm').supported, true);
  const spineAdapter = createAvatarAdapter('spine');
  const vrmAdapter = createAvatarAdapter('vrm');
  assert.equal(spineAdapter.type, 'spine');
  assert.equal(vrmAdapter.type, 'vrm');
  assert.equal(spineAdapter instanceof ReservedAvatarAdapter, false);
  assert.equal(vrmAdapter instanceof ReservedAvatarAdapter, false);
});

test('avatarAdapter: touch zone mapping, temporary moods, cooldown guard, and lip-sync level', () => {
  // Zone boundaries and clamping
  assert.equal(resolveAvatarTouchZone(-0.2), 'head');
  assert.equal(resolveAvatarTouchZone(0.18), 'head');
  assert.equal(resolveAvatarTouchZone(0.35), 'head');
  assert.equal(resolveAvatarTouchZone(0.5), 'center');
  assert.equal(resolveAvatarTouchZone(0.71), 'center');
  assert.equal(resolveAvatarTouchZone(0.72), 'lower');
  assert.equal(resolveAvatarTouchZone(1.4), 'lower');
  assert.equal(resolveAvatarTouchZone(Number.NaN), 'center');

  // Disabled toggle rejects interaction
  const disabledRes = evaluateAvatarTouchInteraction({
    enabled: false,
    relativeY: 0.2,
    nowMs: 10_000,
    lastTouchAtMs: 0,
  });
  assert.equal(disabledRes.allowed, false);
  assert.equal(disabledRes.reaction, undefined);

  // Head tap -> happy mood
  const t0 = 10_000;
  const headRes = evaluateAvatarTouchInteraction({
    enabled: true,
    relativeY: 0.2,
    nowMs: t0,
    lastTouchAtMs: 0,
    reactionIndex: 0,
  });
  assert.equal(headRes.allowed, true);
  assert.equal(headRes.reaction?.zone, 'head');
  assert.equal(headRes.reaction?.mood, 'happy');
  assert.ok((headRes.reaction?.line.length ?? 0) > 4);
  assert.equal(headRes.nextLastTouchAt, t0);

  // Rapid tap within cooldown is blocked
  const blockedRes = evaluateAvatarTouchInteraction({
    enabled: true,
    relativeY: 0.5,
    nowMs: t0 + 500,
    lastTouchAtMs: headRes.nextLastTouchAt,
    cooldownMs: DEFAULT_TOUCH_COOLDOWN_MS,
  });
  assert.equal(blockedRes.allowed, false);
  assert.equal(blockedRes.remainingCooldownMs, DEFAULT_TOUCH_COOLDOWN_MS - 500);
  assert.equal(blockedRes.nextLastTouchAt, t0);

  // Center tap after cooldown -> shy mood
  const t1 = t0 + DEFAULT_TOUCH_COOLDOWN_MS;
  const centerRes = evaluateAvatarTouchInteraction({
    enabled: true,
    relativeY: 0.52,
    nowMs: t1,
    lastTouchAtMs: headRes.nextLastTouchAt,
    cooldownMs: DEFAULT_TOUCH_COOLDOWN_MS,
    reactionIndex: 1,
  });
  assert.equal(centerRes.allowed, true);
  assert.equal(centerRes.reaction?.zone, 'center');
  assert.equal(centerRes.reaction?.mood, 'shy');

  // Lower tap after cooldown -> surprised mood
  const t2 = t1 + DEFAULT_TOUCH_COOLDOWN_MS + 100;
  const lowerRes = evaluateAvatarTouchInteraction({
    enabled: true,
    relativeY: 0.85,
    nowMs: t2,
    lastTouchAtMs: centerRes.nextLastTouchAt,
    cooldownMs: DEFAULT_TOUCH_COOLDOWN_MS,
    reactionIndex: 2,
  });
  assert.equal(lowerRes.allowed, true);
  assert.equal(lowerRes.reaction?.zone, 'lower');
  assert.equal(lowerRes.reaction?.mood, 'surprised');

  // Lip-sync level modulation
  assert.equal(computeTypingLipSyncLevel('안녕하세요!', 3, false), 0);
  assert.equal(computeTypingLipSyncLevel('안녕하세요!', 6, true), 0.12);
  const activeLevel = computeTypingLipSyncLevel('안녕하세요!', 2, true);
  assert.ok(activeLevel >= 0.42 && activeLevel <= 0.88);
});

test('dialogueEngine: idle outreach pause conditions, quiet hours window, cooldown, and memory selection', () => {
  // Default safety invariant: idle outreach starts OFF
  assert.equal(DEFAULT_STAGE_SETTINGS.idleOutreachEnabled, false);
  assert.equal(DEFAULT_STAGE_SETTINGS.touchReactionEnabled, true);
  assert.equal(DEFAULT_STAGE_SETTINGS.compactMode, false);

  // Overnight quiet hours (23:00 ~ 07:00)
  assert.equal(isWithinQuietHours(22, 23, 7, true), false);
  assert.equal(isWithinQuietHours(23, 23, 7, true), true);
  assert.equal(isWithinQuietHours(0, 23, 7, true), true);
  assert.equal(isWithinQuietHours(6, 23, 7, true), true);
  assert.equal(isWithinQuietHours(7, 23, 7, true), false);

  // Same-day quiet hours (13:00 ~ 17:00)
  assert.equal(isWithinQuietHours(12, 13, 17, true), false);
  assert.equal(isWithinQuietHours(13, 13, 17, true), true);
  assert.equal(isWithinQuietHours(16, 13, 17, true), true);
  assert.equal(isWithinQuietHours(17, 13, 17, true), false);

  // Equal start/end or disabled flag -> never quiet
  assert.equal(isWithinQuietHours(23, 23, 23, true), false);
  assert.equal(isWithinQuietHours(1, 23, 7, false), false);

  const daytimeMs = new Date(2027, 0, 1, 14, 30, 0).getTime();
  const midnightMs = new Date(2027, 0, 1, 1, 15, 0).getTime();

  const baseInput = {
    enabled: true,
    isDocumentHidden: false,
    isGenerating: false,
    isComposingInput: false,
    hasOpenModal: false,
    nowMs: daytimeMs,
    lastOutreachAtMs: 0,
    cooldownMs: 5 * 60 * 1000,
    quietHoursEnabled: true,
    quietHoursStartHour: 23,
    quietHoursEndHour: 7,
  };

  // All pause conditions
  assert.deepEqual(evaluateIdleOutreachGuard({ ...baseInput, enabled: false }), {
    shouldPauseTimer: true,
    canTriggerNow: false,
    pauseReason: 'disabled',
    remainingCooldownMs: 0,
  });
  assert.equal(
    evaluateIdleOutreachGuard({ ...baseInput, isDocumentHidden: true }).pauseReason,
    'hidden'
  );
  assert.equal(
    evaluateIdleOutreachGuard({ ...baseInput, isDocumentHidden: true }).shouldPauseTimer,
    true
  );
  assert.equal(
    evaluateIdleOutreachGuard({ ...baseInput, isGenerating: true }).pauseReason,
    'generating'
  );
  assert.equal(
    evaluateIdleOutreachGuard({ ...baseInput, isComposingInput: true }).pauseReason,
    'composing'
  );
  assert.equal(
    evaluateIdleOutreachGuard({ ...baseInput, hasOpenModal: true }).pauseReason,
    'modal-open'
  );
  assert.equal(
    evaluateIdleOutreachGuard({ ...baseInput, nowMs: midnightMs }).pauseReason,
    'quiet-hours'
  );
  assert.equal(
    evaluateIdleOutreachGuard({ ...baseInput, nowMs: midnightMs }).shouldPauseTimer,
    true
  );

  // Cooldown prevents consecutive triggers
  const cooldownRes = evaluateIdleOutreachGuard({
    ...baseInput,
    lastOutreachAtMs: daytimeMs - 60_000,
    cooldownMs: 300_000,
  });
  assert.equal(cooldownRes.shouldPauseTimer, false);
  assert.equal(cooldownRes.canTriggerNow, false);
  assert.equal(cooldownRes.pauseReason, 'cooldown');
  assert.equal(cooldownRes.remainingCooldownMs, 240_000);

  // Ready to trigger once clear
  const readyRes = evaluateIdleOutreachGuard({
    ...baseInput,
    lastOutreachAtMs: daytimeMs - 301_000,
    cooldownMs: 300_000,
  });
  assert.equal(readyRes.shouldPauseTimer, false);
  assert.equal(readyRes.canTriggerNow, true);
  assert.equal(readyRes.pauseReason, null);

  // Memory prioritization & prompt building
  const selectedMemories = selectOutreachMemorySnippets(
    [
      { primaryCharId: 'other-char', summary: '다른 캐릭터 기억', importance: 5 },
      { primaryCharId: 'char-arona', summary: '비 오는 날 카페 약속', importance: 3, pinned: false },
      { primaryCharId: 'char-arona', summary: '딸기 우유를 좋아함', importance: 2, pinned: true },
      { summary: '공통 일상 메모', importance: 4 },
    ],
    'char-arona',
    2
  );
  assert.deepEqual(selectedMemories, ['딸기 우유를 좋아함', '비 오는 날 카페 약속']);

  const prompt = buildIdleOutreachPrompt({
    character: {
      id: 'char-arona',
      source: 'local',
      name: '아로나',
      description: '',
      personality: '',
      scenario: '',
      firstMessage: '',
      tags: [],
      createdAt: '',
      updatedAt: '',
    },
    idleMinutes: 15,
    memorySnippets: selectedMemories,
    showInnerThought: true,
  });
  assert.ok(prompt.includes('아로나'));
  assert.ok(prompt.includes('딸기 우유를 좋아함'));
  assert.ok(prompt.includes('속마음'));
});

test('manifest.json: enforces 6 minimal permissions and excludes models permission', () => {
  const manifestPath = path.join(rootDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.schemaVersion, '1.0');
  assert.equal(manifest.id, 'rona-mod-companion');
  assert.equal(manifest.version, '1.3.10');
  assert.equal(manifest.entry, 'index.html');
  assert.equal(manifest.mode, 'workspace-tile');
  assert.equal(manifest.repo, 'Yun9409/rona-mod-companion');
  assert.equal(manifest.minBridgeVersion, '1.5.1');

  const expectedPermissions = ['llm', 'images', 'gallery', 'characters', 'memories', 'ui'];
  assert.deepEqual(manifest.permissions, expectedPermissions);
  assert.equal(manifest.permissions.includes('models'), false);
});

function buildTestGlb(gltfObj, binBytes = null) {
  const rawJson = utf8Bytes(JSON.stringify(gltfObj));
  const jsonPad = (4 - (rawJson.byteLength % 4)) % 4;
  const jsonChunkLen = rawJson.byteLength + jsonPad;
  const hasBin = binBytes && binBytes.byteLength > 0;
  const binPad = hasBin ? (4 - (binBytes.byteLength % 4)) % 4 : 0;
  const binChunkLen = hasBin ? binBytes.byteLength + binPad : 0;
  const totalLen = 12 + 8 + jsonChunkLen + (hasBin ? 8 + binChunkLen : 0);

  const out = new Uint8Array(totalLen);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true); // version 2
  dv.setUint32(8, totalLen, true);

  dv.setUint32(12, jsonChunkLen, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  out.set(rawJson, 20);
  for (let i = 0; i < jsonPad; i++) out[20 + rawJson.byteLength + i] = 0x20;

  if (hasBin) {
    const binOffset = 20 + jsonChunkLen;
    dv.setUint32(binOffset, binChunkLen, true);
    dv.setUint32(binOffset + 4, 0x004e4942, true); // 'BIN\0'
    out.set(binBytes, binOffset + 8);
  }
  return out;
}

test('vrmPackParser: validates GLB/VRM 1.0 & 0.x metadata, zip unwrap, expressions, and error cases', () => {
  const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const vrm1Glb = buildTestGlb(
    {
      asset: { version: '2.0' },
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pngHeader.byteLength }],
      images: [{ bufferView: 0, mimeType: 'image/png' }],
      extensions: {
        VRMC_vrm: {
          specVersion: '1.0',
          meta: {
            name: 'Arona 3D',
            authors: ['RONA Team'],
            thumbnailImage: 0,
          },
          humanoid: { humanBones: {} },
          lookAt: { type: 'bone' },
          expressions: {
            preset: {
              neutral: {},
              happy: {},
              sad: {},
              angry: {},
              surprised: {},
              relaxed: {},
              aa: {},
              ih: {},
              ou: {},
              blink: {},
            },
            custom: {
              shy_blush: {},
            },
          },
        },
      },
    },
    pngHeader
  );

  const parsed1 = parseVrmBytes(vrm1Glb, 'arona.vrm');
  assert.equal(parsed1.metadata.vrmVersion, '1.0');
  assert.equal(parsed1.metadata.title, 'Arona 3D');
  assert.deepEqual(parsed1.metadata.authors, ['RONA Team']);
  assert.equal(parsed1.metadata.sourceFormat, 'vrm');
  assert.equal(parsed1.metadata.hasHumanoid, true);
  assert.equal(parsed1.metadata.hasLookAt, true);
  assert.ok(parsed1.metadata.expressions.includes('happy'));
  assert.ok(parsed1.metadata.expressions.includes('shy_blush'));
  assert.equal(parsed1.suggestedMoodBindings.happy?.expressionName, 'happy');
  assert.equal(parsed1.suggestedMoodBindings.shy?.expressionName, 'shy_blush');
  assert.equal(parsed1.suggestedMoodBindings.surprised?.expressionName, 'surprised');
  assert.equal(parsed1.thumbnailCandidate?.mimeType, 'image/png');
  assert.equal(parsed1.thumbnailCandidate?.bytes.byteLength, pngHeader.byteLength);

  // VRM 0.x wrapped inside .zip
  const vrm0Glb = buildTestGlb({
    asset: { version: '2.0' },
    extensions: {
      VRM: {
        specVersion: '0.0',
        meta: { title: 'Plana VRM0', author: 'Studio' },
        humanoid: { humanBones: [] },
        firstPerson: {},
        blendShapeMaster: {
          blendShapeGroups: [
            { name: 'Neutral', presetName: 'neutral' },
            { name: 'Joy', presetName: 'joy' },
            { name: 'Sorrow', presetName: 'sorrow' },
            { name: 'Fun', presetName: 'fun' },
            { name: 'Angry', presetName: 'angry' },
            { name: 'A', presetName: 'a' },
            { name: 'I', presetName: 'i' },
            { name: 'U', presetName: 'u' },
          ],
        },
      },
    },
  });
  const vrmZip = zipSync({
    'models/plana.vrm': vrm0Glb,
    'models/preview.png': pngHeader,
  });
  const parsed0 = parseVrmBytes(vrmZip, 'plana-bundle.zip');
  assert.equal(parsed0.metadata.vrmVersion, '0.x');
  assert.equal(parsed0.metadata.sourceFormat, 'zip');
  assert.equal(parsed0.metadata.entryPath, 'models/plana.vrm');
  assert.equal(parsed0.metadata.title, 'Plana VRM0');
  assert.ok(parsed0.metadata.expressions.includes('happy'));
  assert.ok(parsed0.metadata.expressions.includes('sad'));
  assert.ok(parsed0.metadata.expressions.includes('relaxed'));
  assert.equal(parsed0.suggestedMoodBindings.happy?.expressionName, 'happy');
  assert.equal(parsed0.suggestedMoodBindings.sad?.expressionName, 'sad');
  assert.equal(parsed0.thumbnailCandidate?.path, 'models/preview.png');

  // Error cases
  assert.throws(
    () => parseVrmBytes(new Uint8Array(0), 'empty.vrm'),
    (err) => err instanceof VrmPackValidationError && err.code === 'INVALID_FILE'
  );
  assert.throws(
    () => parseVrmBytes(utf8Bytes('not a glb file at all 1234567890'), 'bad.vrm'),
    (err) => err instanceof VrmPackValidationError && err.code === 'INVALID_GLB_HEADER'
  );
  const plainGlb = buildTestGlb({ asset: { version: '2.0' } });
  assert.throws(
    () => parseVrmBytes(plainGlb, 'plain.glb'),
    (err) => err instanceof VrmPackValidationError && err.code === 'MISSING_VRM_EXTENSION'
  );
  const zipNoVrm = zipSync({ 'readme.txt': utf8Bytes('hello') });
  assert.throws(
    () => parseVrmBytes(zipNoVrm, 'empty.zip'),
    (err) => err instanceof VrmPackValidationError && err.code === 'MISSING_VRM'
  );
});

test('spinePackParser: validates .json/.skel, .atlas, textures, extracts skins/animations, and rejects missing files', () => {
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 5, 6]);
  const atlasText = [
    '',
    'hero.png',
    'size: 512,512',
    'format: RGBA8888',
    'filter: Linear,Linear',
    'repeat: none',
    'head',
    '  rotate: false',
    '  xy: 2, 2',
  ].join('\n');

  const spine4Json = {
    skeleton: { spine: '4.1.24', width: 400, height: 600 },
    bones: [{ name: 'root' }, { name: 'head', parent: 'root' }],
    skins: [{ name: 'default' }, { name: 'summer' }],
    animations: {
      idle_loop: {},
      happy_smile: {},
      shy_blush: {},
      surprised_jump: {},
      sad_cry: {},
      angry_mad: {},
    },
  };

  const validSpine4Zip = zipSync({
    'hero/hero.json': utf8Bytes(JSON.stringify(spine4Json)),
    'hero/hero.atlas': utf8Bytes(atlasText),
    'hero/hero.png': pngBytes,
  });

  const parsed4 = parseSpineZipBytes(validSpine4Zip);
  assert.equal(parsed4.metadata.skeletonFormat, 'json');
  assert.equal(parsed4.metadata.spineVersion, '4.1.24');
  assert.deepEqual(parsed4.metadata.skins, ['default', 'summer']);
  assert.equal(parsed4.metadata.animations.length, 6);
  assert.deepEqual(parsed4.metadata.texturePaths, ['hero/hero.png']);
  assert.equal(parsed4.suggestedMoodBindings.neutral?.animationName, 'idle_loop');
  assert.equal(parsed4.suggestedMoodBindings.happy?.animationName, 'happy_smile');
  assert.equal(parsed4.suggestedMoodBindings.shy?.animationName, 'shy_blush');
  assert.equal(parsed4.suggestedMoodBindings.surprised?.animationName, 'surprised_jump');
  assert.equal(parsed4.suggestedMoodBindings.sad?.animationName, 'sad_cry');
  assert.equal(parsed4.suggestedMoodBindings.angry?.animationName, 'angry_mad');
  assert.equal(parsed4.thumbnailCandidate?.path, 'hero/hero.png');

  // Spine 3.8 object-map skins
  const spine3Json = {
    skeleton: { spine: '3.8.99' },
    bones: [{ name: 'root' }],
    skins: { default: {}, winter: {} },
    animations: { idle: {} },
  };
  const parsed3 = parseSpineZipBytes(
    zipSync({
      'char.json': utf8Bytes(JSON.stringify(spine3Json)),
      'char.atlas': utf8Bytes(atlasText),
      'hero.png': pngBytes,
    })
  );
  assert.deepEqual(parsed3.metadata.skins, ['default', 'winter']);
  assert.deepEqual(parsed3.metadata.animations, ['idle']);

  // Binary .skel format
  const skelBytes = utf8Bytes('\x04hash\x064.2.10\x00\x01\x02\x03');
  const parsedSkel = parseSpineZipBytes(
    zipSync({
      'char.skel': skelBytes,
      'char.atlas': utf8Bytes(atlasText),
      'hero.png': pngBytes,
    })
  );
  assert.equal(parsedSkel.metadata.skeletonFormat, 'skel');
  assert.equal(parsedSkel.metadata.spineVersion, '4.2.10');
  assert.ok(parsedSkel.metadata.warnings.length > 0);

  // Error cases
  assert.throws(
    () => parseSpineZipBytes(zipSync({ 'hero.json': utf8Bytes(JSON.stringify(spine4Json)), 'hero.png': pngBytes })),
    (err) => err instanceof SpinePackValidationError && err.code === 'MISSING_ATLAS'
  );
  assert.throws(
    () => parseSpineZipBytes(zipSync({ 'hero.atlas': utf8Bytes(atlasText), 'hero.png': pngBytes })),
    (err) => err instanceof SpinePackValidationError && err.code === 'MISSING_SKELETON'
  );
  assert.throws(
    () => parseSpineZipBytes(zipSync({ 'hero.json': utf8Bytes(JSON.stringify(spine4Json)), 'hero.atlas': utf8Bytes(atlasText) })),
    (err) => err instanceof SpinePackValidationError && err.code === 'MISSING_TEXTURE'
  );
  assert.throws(
    () => parseSpineZipBytes(zipSync({ 'hero.json': utf8Bytes('{bad json'), 'hero.atlas': utf8Bytes(atlasText), 'hero.png': pngBytes })),
    (err) => err instanceof SpinePackValidationError && err.code === 'INVALID_SKELETON_JSON'
  );
});

test('avatarPackTransfer: static/archive zip roundtrip, duplicate rename, freelist reuse, and 0-byte rollback on corruption', async () => {
  const driver = createMemoryStorageDriver();
  const storage = new CompanionStorageService(driver);

  // 1) Static avatar roundtrip + duplicate name disambiguation
  const staticPack = await storage.createStaticAvatarPack({ name: '아로나', basePrompt: 'blue hair' });
  const exprNeutral = new Uint8Array(640).fill(11);
  const exprHappy = new Uint8Array(768).fill(22);
  await storage.upsertStaticExpression({
    packId: staticPack.id,
    moodKey: 'neutral',
    label: '기본',
    bytes: exprNeutral,
    mimeType: 'image/webp',
    source: 'upload',
  });
  await storage.upsertStaticExpression({
    packId: staticPack.id,
    moodKey: 'happy',
    label: '기쁨',
    bytes: exprHappy,
    mimeType: 'image/webp',
    source: 'upload',
  });

  const exportedStatic = await exportAvatarPackToZipBytes(storage, staticPack.id);
  assert.equal(exportedStatic.manifest.pack.avatarType, 'static');
  assert.equal(exportedStatic.manifest.assets.expressions?.length, 2);

  const importedStatic = await importAvatarPackFromZipBytes(storage, exportedStatic.zipBytes);
  assert.equal(importedStatic.pack.name, '아로나 2');
  assert.equal(importedStatic.renamedFrom, '아로나');
  assert.equal(importedStatic.pack.totalBytes, 640 + 768);
  const readHappy = await storage.readBlobBytes(importedStatic.pack.expressions.happy.blobKey);
  assert.deepEqual(readHappy?.bytes, exprHappy);

  // 2) Archive avatar (VRM) roundtrip + freelist key reuse
  const pngThumb = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 8, 9]);
  const vrmGlb = buildTestGlb({
    asset: { version: '2.0' },
    extensions: {
      VRMC_vrm: {
        specVersion: '1.0',
        meta: { name: 'Plana3D' },
        humanoid: { humanBones: {} },
        expressions: { preset: { happy: {}, neutral: {} } },
      },
    },
  });
  const parsedVrm = parseVrmBytes(vrmGlb, 'plana.vrm');
  const vrmPack = await storage.createVrmAvatarPack({
    name: '프라나 3D',
    vrmBytes: parsedVrm.vrmBytes,
    archiveFileName: 'plana.vrm',
    vrmMeta: parsedVrm.metadata,
    vrmMoodBindings: parsedVrm.suggestedMoodBindings,
    thumbnailBytes: pngThumb,
    thumbnailMimeType: 'image/png',
  });
  const exportedVrm = await exportAvatarPackToZipBytes(storage, vrmPack.id);
  await storage.deleteAvatarPack(vrmPack.id);
  const freelistBeforeImport = await storage.getBlobFreelist();
  assert.ok(freelistBeforeImport.length >= 2);

  const importedVrm = await importAvatarPackFromZipBytes(storage, exportedVrm.zipBytes);
  assert.equal(importedVrm.pack.name, '프라나 3D');
  assert.equal(importedVrm.pack.avatarType, 'vrm');
  assert.ok(freelistBeforeImport.includes(importedVrm.pack.archiveBlobKey));
  const vrmArchiveRead = await storage.readBlobBytes(importedVrm.pack.archiveBlobKey);
  assert.deepEqual(vrmArchiveRead?.bytes, parsedVrm.vrmBytes);

  // 3) Corrupted pack rollback: first expression saved, second expression corrupted -> immediate 0-byte reclaim!
  const driver2 = createMemoryStorageDriver();
  const storage2 = new CompanionStorageService(driver2);
  const { unzipSync } = await import('fflate');
  const unzippedStatic = unzipSync(exportedStatic.zipBytes);
  const secondExprPath = exportedStatic.manifest.assets.expressions[1].path;
  // Flip bytes in 2nd expression so SHA-256 fails after 1st expression was allocated
  const corruptedExpr = unzippedStatic[secondExprPath].slice();
  corruptedExpr[0] ^= 0xff;
  unzippedStatic[secondExprPath] = corruptedExpr;
  const corruptedZip = zipSync(unzippedStatic);

  await assert.rejects(
    () => importAvatarPackFromZipBytes(storage2, corruptedZip),
    (err) => err instanceof AvatarPackTransferError && err.code === 'CORRUPTED_ASSET'
  );

  // Verify 0-byte reclamation rollback left zero orphan bytes and returned key to freelist
  assert.equal((await storage2.listAvatarPacks()).length, 0);
  const summaryAfterRollback = await storage2.getStorageUsageSummary();
  assert.equal(summaryAfterRollback.totalBytes, 0);
  assert.equal(summaryAfterRollback.orphanCount, 0);
  assert.ok(summaryAfterRollback.freelistCount >= 1);
  for (const blobEntry of driver2.blobs.values()) {
    assert.equal(blobEntry.bytes.byteLength, 0);
  }
  assert.deepEqual(await driver2.get(KEY_BLOB_MANIFEST), {});
});

test('lipSyncEngine: syllable/vowel rhythm curve range 0..1, pause dips, end reset to 0, and audio RMS', () => {
  // Hangul viseme discrimination
  const aaChar = analyzeSpeechCharViseme('아', 1, 0.1);
  const ouChar = analyzeSpeechCharViseme('오', 2, 0.2);
  const ihChar = analyzeSpeechCharViseme('이', 3, 0.3);
  assert.ok(aaChar.aa > aaChar.ou && aaChar.aa > aaChar.ih);
  assert.ok(ouChar.ou > ouChar.aa && ouChar.ou > ouChar.ih);
  assert.ok(ihChar.ih > ihChar.aa && ihChar.ih > ihChar.ou);

  // Punctuation attenuation
  const commaFrame = evaluateSpeechLipSyncCurve('안녕, 반가워!', 3, true, 0.12);
  const bangFrame = evaluateSpeechLipSyncCurve('안녕, 반가워!', 8, true, 0.32);
  assert.equal(commaFrame.isPause, true);
  assert.ok(commaFrame.level <= 0.12);
  assert.equal(bangFrame.isPause, true);
  assert.ok(bangFrame.level <= 0.08);

  // Full speech timeline stays strictly inside 0..1 and terminates at exact 0
  const timeline = buildSpeechLipSyncTimeline('안녕하세요, Hello world! 오늘 기분이 어때요?');
  assert.ok(timeline.length > 10);
  for (const frame of timeline) {
    assert.ok(frame.level >= 0 && frame.level <= 1);
    assert.ok(frame.aa >= 0 && frame.aa <= 1);
    assert.ok(frame.ih >= 0 && frame.ih <= 1);
    assert.ok(frame.ou >= 0 && frame.ou <= 1);
  }
  const endFrame = timeline[timeline.length - 1];
  assert.equal(endFrame.level, 0);
  assert.equal(endFrame.aa, 0);
  assert.equal(endFrame.ih, 0);
  assert.equal(endFrame.ou, 0);

  // Stopped speaking returns exact 0
  const stopped = evaluateSpeechLipSyncCurve('안녕하세요', 3, false, 0.2);
  assert.equal(stopped.level, 0);
  assert.equal(stopped.aa, 0);

  // Web Audio RMS helper: silence -> 0, active signal -> (0, 1], loud signal clamped <= 1
  const silentBuf = new Float32Array(256);
  assert.equal(computeAudioRmsLevel(silentBuf), 0);

  const toneBuf = new Float32Array(256);
  for (let i = 0; i < toneBuf.length; i++) {
    toneBuf[i] = Math.sin((i / 256) * Math.PI * 8) * 0.2;
  }
  const toneLevel = computeAudioRmsLevel(toneBuf);
  assert.ok(toneLevel > 0.1 && toneLevel <= 1);

  const loudBuf = new Float32Array(256).fill(1.0);
  assert.equal(computeAudioRmsLevel(loudBuf), 1);

  const silentBytes = new Uint8Array(128).fill(128);
  assert.equal(computeAudioRmsLevel(silentBytes), 0);
});

test('companionStorage: Spine runtime local registration, storage summary, and 0-byte removal', async () => {
  const driver = createMemoryStorageDriver();
  const storage = new CompanionStorageService(driver);

  const fakeRuntime = utf8Bytes('window.spine = { SkeletonJson: function(){}, TextureAtlas: function(){} };'.repeat(30));
  const meta = await storage.saveSpineRuntime(fakeRuntime, 'spine-webgl.js');
  assert.equal(meta.fileName, 'spine-webgl.js');
  assert.equal(meta.byteLength, fakeRuntime.byteLength);

  const readBack = await storage.readSpineRuntimeBytes();
  assert.deepEqual(readBack, fakeRuntime);

  const summary = await storage.getStorageUsageSummary();
  assert.equal(summary.spineRuntimeBytes, fakeRuntime.byteLength);
  assert.equal(summary.totalBytes, fakeRuntime.byteLength);

  await storage.removeSpineRuntime();
  assert.equal(await storage.getSpineRuntimeMeta(), null);
  assert.equal(await storage.readSpineRuntimeBytes(), null);
  const summaryAfter = await storage.getStorageUsageSummary();
  assert.equal(summaryAfter.spineRuntimeBytes, 0);
  assert.equal(summaryAfter.totalBytes, 0);
});

function makeFakePngWithDimensions(width, height, extraBytes = 0) {
  const bytes = new Uint8Array(24 + extraBytes);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8);
  const dv = new DataView(bytes.buffer);
  dv.setUint32(16, width, false);
  dv.setUint32(20, height, false);
  return bytes;
}

test('live2dWebglRenderer: Cubism 5 R5 renderOrders fallback, moc._release, hasMocConsistency, and CanvasOrigin projection', () => {
  // 1) Core 4.x style drawables.renderOrders direct property
  const core4Model = {
    drawables: {
      count: 3,
      renderOrders: new Int32Array([2, 0, 1]),
      drawOrders: new Int32Array([0, 1, 2]),
    },
  };
  assert.deepEqual(Array.from(resolveCubismRenderOrders(core4Model)), [2, 0, 1]);

  // 2) Cubism 5 R5 (Core 6.x) where drawables.renderOrders is undefined and model.getRenderOrders() is used
  const core6R5Model = {
    drawables: {
      count: 3,
      renderOrders: undefined,
      drawOrders: new Int32Array([0, 1, 2]),
    },
    getRenderOrders() {
      return new Int32Array([10, 30, 20]);
    },
  };
  assert.deepEqual(Array.from(resolveCubismRenderOrders(core6R5Model)), [10, 30, 20]);

  // 3) moc._release native cleanup verification
  let mocNativeReleased = 0;
  let mocLegacyReleased = 0;
  let modelNativeReleased = 0;
  releaseCubismResources(
    { _release: () => { modelNativeReleased += 1; } },
    { _release: () => { mocNativeReleased += 1; }, release: () => { mocLegacyReleased += 1; } }
  );
  assert.equal(mocNativeReleased, 1);
  assert.equal(mocLegacyReleased, 0);
  assert.equal(modelNativeReleased, 1);

  // 4) Live2DCubismCore.Moc.prototype.hasMocConsistency guard
  let checkedBufferLen = 0;
  const fakeCorePass = {
    Moc: {
      fromArrayBuffer: () => null,
      prototype: {
        hasMocConsistency(buf) {
          checkedBufferLen = buf.byteLength;
          return true;
        },
      },
    },
    Model: { fromMoc: () => null },
  };
  const sampleBuf = new Uint8Array([0x4d, 0x4f, 0x43, 0x33]).buffer;
  assert.equal(verifyMocConsistency(fakeCorePass, sampleBuf), true);
  assert.equal(checkedBufferLen, 4);

  const fakeCoreFail = {
    Moc: {
      fromArrayBuffer: () => null,
      prototype: {
        hasMocConsistency() {
          return false;
        },
      },
    },
    Model: { fromMoc: () => null },
  };
  assert.equal(verifyMocConsistency(fakeCoreFail, sampleBuf), false);

  // 5) CanvasOriginX / CanvasOriginY reflection in projection
  const centeredProj = computeLive2dProjection({
    canvasInfo: { CanvasWidth: 1000, CanvasHeight: 1000, CanvasOriginX: 500, CanvasOriginY: 500, PixelsPerUnit: 500 },
    viewportWidth: 800,
    viewportHeight: 800,
  });
  const shiftedProj = computeLive2dProjection({
    canvasInfo: { CanvasWidth: 1000, CanvasHeight: 1000, CanvasOriginX: 700, CanvasOriginY: 800, PixelsPerUnit: 500 },
    viewportWidth: 800,
    viewportHeight: 800,
  });
  assert.equal(centeredProj.offsetX, 0);
  assert.ok(shiftedProj.offsetX > centeredProj.offsetX);
  assert.ok(shiftedProj.offsetY < centeredProj.offsetY);
});

test('vtsPackParser: parses .vtube.json, .cdi3.json display names, and auto-extracts quick action buttons', () => {
  const vtubeJson = {
    Version: 1,
    Name: '아로나 VTS',
    FileReferences: {
      Icon: 'icon.png',
      Model: 'arona.model3.json',
      IdleAnimation: 'motions/idle.motion3.json',
    },
    SavedModelPosition: {
      Position: { x: 0.12, y: -0.08, z: 0 },
      Rotation: 2,
      Size: 25,
    },
    ModelBounds: { Width: 1024, Height: 1536 },
    Hotkeys: [
      {
        HotkeyID: 'hk-glasses',
        Name: '안경 착용',
        Action: 'ToggleExpression',
        File: 'exp/glasses.exp3.json',
        Triggers: { Trigger1: 'Alt', Trigger2: 'G', ScreenButton: 1 },
        FadeSecondsAmount: 0.4,
        IsActive: true,
      },
      {
        HotkeyID: 'hk-wave',
        Name: '손 흔들기',
        Action: 'TriggerAnimation',
        File: 'motions/wave.motion3.json',
        Triggers: { Trigger1: 'W' },
        IsActive: true,
      },
    ],
    ParameterSettings: [
      {
        Name: 'Head Turn',
        Input: 'FaceAngleX',
        OutputLive2D: 'ParamAngleX',
        InputRangeLower: -30,
        InputRangeUpper: 30,
        OutputRangeLower: -30,
        OutputRangeUpper: 30,
        Smoothing: 12,
      },
    ],
  };

  const cdi3Json = {
    Version: 3,
    ParameterGroups: [
      { Id: 'GroupFace', Name: '얼굴' },
      { Id: 'GroupGimmick', Name: '소품' },
    ],
    Parameters: [
      { Id: 'ParamAngleX', GroupId: 'GroupFace', Name: '고개 좌우' },
      { Id: 'Param123', GroupId: 'GroupGimmick', Name: '고양이 귀 토글' },
      { Id: 'Param124', GroupId: 'GroupGimmick', Name: '홍조 강도' },
      { Id: 'ParamCoat', GroupId: 'GroupGimmick', Name: '외투 의상 전환' },
    ],
    Parts: [{ Id: 'PartAcc', Name: '장식' }],
  };

  const vtsMeta = parseVtubeJsonText(JSON.stringify(vtubeJson), {
    vtubeJsonPath: 'arona/arona.vtube.json',
    itemsPinnedPath: 'arona/arona.items_pinned_to_model.json',
    pinnedItemsCount: 2,
    resolveFilePath: (rel) => `arona/${rel}`,
  });

  assert.equal(vtsMeta.modelName, '아로나 VTS');
  assert.equal(vtsMeta.hotkeys.length, 2);
  assert.equal(vtsMeta.hotkeys[0].name, '안경 착용');
  assert.deepEqual(vtsMeta.hotkeys[0].triggers, ['Alt', 'G', 'B1']);
  assert.equal(vtsMeta.parameterMappings.length, 1);
  assert.equal(vtsMeta.initialTransform?.x, 0.12);
  assert.equal(vtsMeta.initialTransform?.y, -0.08);
  assert.equal(vtsMeta.initialTransform?.scale, 1.2);
  assert.deepEqual(vtsMeta.initialTransform?.bounds, { width: 1024, height: 1536 });
  assert.equal(vtsMeta.pinnedItemsCount, 2);

  const cdi3Meta = parseCdi3JsonText(JSON.stringify(cdi3Json), 'arona/arona.cdi3.json');
  assert.equal(resolveCdi3ParameterLabel('Param123', cdi3Meta), '고양이 귀 토글');
  assert.equal(resolveCdi3ParameterLabel('Param124', cdi3Meta), '홍조 강도');
  assert.equal(resolveCdi3ParameterLabel('UnknownParam', cdi3Meta), 'UnknownParam');

  const quickActions = buildAutoLive2dQuickActions({
    vtsMeta,
    cdi3Meta,
    expressions: [{ name: 'glasses', file: 'arona/exp/glasses.exp3.json' }],
    motionGroups: { Idle: ['arona/motions/idle.motion3.json'] },
  });

  const glassesBtn = quickActions.find((a) => a.label === '안경 착용');
  const waveBtn = quickActions.find((a) => a.label === '손 흔들기');

  assert.equal(glassesBtn?.controlType, 'toggle');
  assert.equal(glassesBtn?.expressionName, 'glasses');
  assert.equal(waveBtn?.controlType, 'trigger');
  // Models with formal .vtube.json hotkeys or .exp3.json expressions must NEVER leak raw cdi3 params
  assert.equal(quickActions.some((a) => a.source === 'cdi3'), false);

  // Pure .cdi3.json fallback model (no .vtube.json hotkeys and no .exp3.json expressions)
  const cdiOnlyActions = buildAutoLive2dQuickActions({
    cdi3Meta,
    expressions: [],
    motionGroups: {},
  });
  const catEarBtn = cdiOnlyActions.find((a) => a.parameterId === 'Param123');
  const blushSlider = cdiOnlyActions.find((a) => a.parameterId === 'Param124');
  const coatBtn = cdiOnlyActions.find((a) => a.parameterId === 'ParamCoat');
  assert.equal(catEarBtn?.label, '고양이 귀 토글');
  assert.equal(catEarBtn?.controlType, 'toggle');
  assert.equal(blushSlider?.label, '홍조 강도');
  assert.equal(blushSlider?.controlType, 'slider');
  assert.equal(coatBtn?.category, 'outfit');
  // Standard face angle parameter must NOT clutter quick actions
  assert.equal(cdiOnlyActions.some((a) => a.parameterId === 'ParamAngleX'), false);
});

test('live2dPackParser: multi-model3.json discovery, UTF-8 path normalization (Korean/Japanese/spaces), and VTS sidecars', () => {
  // Verify NFD -> NFC normalization and backslash / redundant slash cleanup
  const nfdKorean = '모델 폴더\\아로나 의상/한글 파일.model3.json'.normalize('NFD');
  const normalized = normalizeLive2dArchivePath(nfdKorean);
  assert.equal(normalized, '모델 폴더/아로나 의상/한글 파일.model3.json'.normalize('NFC'));

  const modelA = {
    Version: 3,
    FileReferences: {
      Moc: '학생 아로나.moc3',
      Textures: ['텍스처 폴더/메인 텍스처.png'],
      DisplayInfo: '학생 아로나.cdi3.json',
      Expressions: [{ Name: '미소', File: '표정/미소.exp3.json' }],
    },
    Groups: [
      { Target: 'Parameter', Name: 'EyeBlink', Ids: ['ParamEyeLOpen', 'ParamEyeROpen'] },
      { Target: 'Parameter', Name: 'LipSync', Ids: ['ParamMouthOpenY', 'ParamMouthForm'] },
    ],
    HitAreas: [
      { Id: 'HitAreaHead', Name: '머리' },
      { Id: 'HitAreaFace', Name: '얼굴' },
      { Id: 'HitAreaAcc', Name: '리본 장식' },
    ],
  };

  const modelB = {
    Version: 3,
    FileReferences: {
      Moc: 'プラナ モデル.moc3',
      Textures: ['textures/本体 00.png'],
    },
  };

  const multiZip = zipSync({
    '외부 래퍼/학생 아로나/학생 아로나.model3.json': utf8Bytes(JSON.stringify(modelA)),
    '외부 래퍼/학생 아로나/학생 아로나.moc3': new Uint8Array([0x4d, 0x4f, 0x43, 0x33, 1, 2]),
    '외부 래퍼/학생 아로나/텍스처 폴더/메인 텍스처.png': makeFakePngWithDimensions(1024, 1024),
    '외부 래퍼/학생 아로나/표정/미소.exp3.json': utf8Bytes('{"Type":"Live2D Expression","Parameters":[]}'),
    '외부 래퍼/학생 아로나/학생 아로나.vtube.json': utf8Bytes(JSON.stringify({ Name: '아로나 학생복', Hotkeys: [] })),
    '외부 래퍼/학생 아로나/학생 아로나.cdi3.json': utf8Bytes(JSON.stringify({ Version: 3, Parameters: [{ Id: 'Param201', Name: '헤일로 빛남' }] })),
    '외부 래퍼/학생 아로나/학생 아로나.items_pinned_to_model.json': utf8Bytes('[{"id":"pin1"}]'),
    '외부 래퍼/プラナ 衣装/プラナ モデル.model3.json': utf8Bytes(JSON.stringify(modelB)),
    '외부 래퍼/プラナ 衣装/プラナ モデル.moc3': new Uint8Array([0x4d, 0x4f, 0x43, 0x33, 3, 4]),
    '외부 래퍼/プラナ 衣装/textures/本体 00.png': makeFakePngWithDimensions(1024, 1024),
  });

  const candidates = listLive2dModelCandidates(multiZip);
  assert.equal(candidates.length, 2);
  const aronaCand = candidates.find((c) => c.modelJsonPath.includes('학생 아로나'));
  const planaCand = candidates.find((c) => c.modelJsonPath.includes('プラナ'));
  assert.ok(aronaCand);
  assert.ok(planaCand);
  assert.equal(aronaCand.displayName, '아로나 학생복');
  assert.equal(aronaCand.hasVtubeJson, true);
  assert.equal(aronaCand.hasCdi3, true);

  // Parse specifically selected model A
  const parsedA = parseLive2dZipBytes(multiZip, { modelJsonPath: aronaCand.modelJsonPath });
  assert.equal(parsedA.metadata.modelJsonPath, aronaCand.modelJsonPath);
  assert.equal(parsedA.metadata.vtubeJsonPath, '외부 래퍼/학생 아로나/학생 아로나.vtube.json');
  assert.equal(parsedA.metadata.cdi3Path, '외부 래퍼/학생 아로나/학생 아로나.cdi3.json');
  assert.equal(parsedA.metadata.itemsPinnedPath, '외부 래퍼/학생 아로나/학생 아로나.items_pinned_to_model.json');
  assert.deepEqual(parsedA.metadata.eyeBlinkParameterIds, ['ParamEyeLOpen', 'ParamEyeROpen']);
  assert.deepEqual(parsedA.metadata.lipSyncParameterIds, ['ParamMouthOpenY', 'ParamMouthForm']);
  assert.equal(parsedA.metadata.hitAreas?.length, 3);
  assert.equal(parsedA.metadata.hitAreas?.[2].region, 'accessory');
  assert.equal(parsedA.metadata.cdi3Meta?.parameterDisplayNames.Param201, '헤일로 빛남');
  assert.ok(parsedA.metadata.quickActions?.some((a) => a.expressionName === '미소'));
  assert.equal(parsedA.metadata.quickActions?.some((a) => a.source === 'cdi3'), false);

  // Parse specifically selected Japanese model B
  const parsedB = parseLive2dZipBytes(multiZip, { modelJsonPath: planaCand.modelJsonPath });
  assert.equal(parsedB.metadata.modelJsonPath, planaCand.modelJsonPath);
  assert.equal(parsedB.metadata.moc3Path, '외부 래퍼/プラナ 衣装/プラナ モデル.moc3');
  assert.deepEqual(parsedB.metadata.texturePaths, ['외부 래퍼/プラナ 衣装/textures/本体 00.png']);
});

test('avatarAdapter: HitAreas priority hit-testing and head/center/lower zone fallback', () => {
  assert.equal(classifyLive2dHitAreaRegion('HitAreaHead', 'Head'), 'head');
  assert.equal(classifyLive2dHitAreaRegion('HitAreaCheek', 'Face'), 'face');
  assert.equal(classifyLive2dHitAreaRegion('HitAreaEyes', '눈'), 'eyes');
  assert.equal(classifyLive2dHitAreaRegion('HitAreaMouth', '입'), 'mouth');
  assert.equal(classifyLive2dHitAreaRegion('HitAreaBody', 'Body'), 'body');
  assert.equal(classifyLive2dHitAreaRegion('HitAreaRibbon', '장식'), 'accessory');

  // HitArea match takes precedence even if relativeY falls in lower zone
  const hitPriority = resolveAvatarHitTarget({
    hitAreaMatch: { id: 'HitAreaMouth', name: 'Mouth', region: 'mouth' },
    relativeY: 0.85,
  });
  assert.equal(hitPriority.source, 'hit-area');
  assert.equal(hitPriority.region, 'mouth');
  assert.equal(hitPriority.hitAreaId, 'HitAreaMouth');

  const hitGesture = evaluateAvatarGesture({
    enabled: true,
    gesture: 'single-tap',
    relativeY: 0.85,
    hitAreaMatch: { id: 'HitAreaAcc', name: 'Ribbon', region: 'accessory' },
    nowMs: 10_000,
    lastTouchAtMs: 0,
  });
  assert.equal(hitGesture.allowed, true);
  assert.equal(hitGesture.reaction?.hitSource, 'hit-area');
  assert.equal(hitGesture.reaction?.region, 'accessory');
  assert.equal(hitGesture.reaction?.mood, 'happy');

  // Without HitArea match, falls back cleanly to head / center / lower
  const fbHead = resolveAvatarHitTarget({ hitAreaMatch: null, relativeY: 0.15 });
  const fbCenter = resolveAvatarHitTarget({ hitAreaMatch: null, relativeY: 0.55 });
  const fbLower = resolveAvatarHitTarget({ hitAreaMatch: null, relativeY: 0.88 });
  assert.equal(fbHead.source, 'zone-fallback');
  assert.equal(fbHead.fallbackZone, 'head');
  assert.equal(fbCenter.fallbackZone, 'center');
  assert.equal(fbLower.fallbackZone, 'lower');

  const fbGesture = evaluateAvatarGesture({
    enabled: true,
    gesture: 'single-tap',
    relativeY: 0.88,
    hitAreaMatch: null,
    nowMs: 20_000,
    lastTouchAtMs: 0,
  });
  assert.equal(fbGesture.allowed, true);
  assert.equal(fbGesture.reaction?.hitSource, 'zone-fallback');
  assert.equal(fbGesture.reaction?.zone, 'lower');
  assert.equal(fbGesture.reaction?.mood, 'surprised');
});

test('avatarAdapter: single-tap, double-tap, rapid-tap streak, long-press pet-drag branching and cooldown', () => {
  // 1) Single tap triggers & starts cooldown
  const t0 = 50_000;
  const single = evaluateAvatarGesture({
    enabled: true,
    gesture: 'single-tap',
    relativeY: 0.2,
    nowMs: t0,
    lastTouchAtMs: 0,
    recentTapTimestamps: [],
  });
  assert.equal(single.allowed, true);
  assert.equal(single.gesture, 'single-tap');
  assert.equal(single.reaction?.mood, 'happy');

  // Single tap within cooldown is blocked
  const blocked = evaluateAvatarGesture({
    enabled: true,
    gesture: 'single-tap',
    relativeY: 0.5,
    nowMs: t0 + 300,
    lastTouchAtMs: single.nextLastTouchAt,
    recentTapTimestamps: single.nextTapTimestamps,
  });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.remainingCooldownMs > 0);

  // 2) Double tap triggers surprised reaction
  const dbl = evaluateAvatarGesture({
    enabled: true,
    gesture: 'double-tap',
    relativeY: 0.5,
    nowMs: t0 + 1000,
    lastTouchAtMs: single.nextLastTouchAt,
    recentTapTimestamps: single.nextTapTimestamps,
  });
  assert.equal(dbl.allowed, true);
  assert.equal(dbl.gesture, 'double-tap');
  assert.equal(dbl.reaction?.mood, 'surprised');
  assert.equal(dbl.reaction?.action, 'startle');

  // 3) Rapid multi-tap streak (4+ taps in window) triggers pout/annoyed/flustered reaction
  const streakBase = 80_000;
  const rapid = evaluateAvatarGesture({
    enabled: true,
    gesture: 'single-tap',
    relativeY: 0.5,
    nowMs: streakBase + 900,
    lastTouchAtMs: streakBase,
    recentTapTimestamps: [streakBase, streakBase + 250, streakBase + 550],
    reactionIndex: 0,
  });
  assert.equal(rapid.allowed, true);
  assert.equal(rapid.gesture, 'rapid-tap');
  assert.equal(rapid.reaction?.action, 'pout');
  assert.equal(rapid.reaction?.mood, 'angry');
  assert.deepEqual(rapid.nextTapTimestamps, []);

  // 4) Long-press / drag petting triggers sustained happy/shy blush reaction
  const petHead = evaluateAvatarGesture({
    enabled: true,
    gesture: 'pet-drag',
    relativeY: 0.2,
    hitAreaMatch: { id: 'HitAreaHead', name: 'Head', region: 'head' },
    nowMs: 90_000,
    lastTouchAtMs: 89_800,
  });
  assert.equal(petHead.allowed, true);
  assert.equal(petHead.gesture, 'pet-drag');
  assert.equal(petHead.reaction?.action, 'pet');
  assert.equal(petHead.reaction?.mood, 'happy');

  const petFace = evaluateAvatarGesture({
    enabled: true,
    gesture: 'pet-drag',
    relativeY: 0.3,
    hitAreaMatch: { id: 'HitAreaFace', name: 'Face', region: 'face' },
    nowMs: 95_000,
    lastTouchAtMs: 90_000,
  });
  assert.equal(petFace.reaction?.mood, 'shy');

  // Viewer transform clamping check
  assert.deepEqual(clampViewerTransform({ scale: 5, offsetX: -2, offsetY: 2 }), {
    scale: 2.4,
    offsetX: -0.8,
    offsetY: 0.8,
  });
});

test('dialogueEngine & textureOptimizer: intensity 0.0..1.0 clamping, auxiliary params, lighting tones, and 2048px texture guard', async () => {
  // 1) Emotion intensity clamping
  assert.equal(clampEmotionIntensity(-0.4), 0);
  assert.equal(clampEmotionIntensity(0), 0);
  assert.equal(clampEmotionIntensity(0.85), 0.85);
  assert.equal(clampEmotionIntensity(2.5), 1);
  assert.equal(clampEmotionIntensity('0.42'), 0.42);
  assert.equal(clampEmotionIntensity(Number.NaN, 0.6), 0.6);

  const highJson = parseCompanionResponse('{"mood":"happy","intensity":1.9,"text":"정말 신나요!"}');
  assert.equal(highJson.mood, 'happy');
  assert.equal(highJson.intensity, 1);

  const lowJson = parseCompanionResponse('{"mood":"shy","intensity":-0.25,"text":"조금 부끄러워요."}');
  assert.equal(lowJson.intensity, 0);

  const tagIntensity = parseCompanionResponse('[mood:surprised] [intensity:0.82] 깜짝 놀랐어요!');
  assert.equal(tagIntensity.mood, 'surprised');
  assert.equal(tagIntensity.intensity, 0.82);

  const shyParams = computeEmotionIntensityParams('shy', 0.8);
  assert.ok(shyParams.ParamCheek > 0.5);
  assert.ok(shyParams.ParamAngleZ > 0);
  assert.deepEqual(computeEmotionIntensityParams('neutral', 0.8), {});

  // 2) Stage time-of-day lighting tone resolution
  assert.equal(resolveStageLightingTone('off', 'morning', 10), null);
  assert.equal(resolveStageLightingTone('fixed', 'evening', 10), 'evening');
  assert.equal(resolveStageLightingTone('auto', 'night', 9), 'morning');
  assert.equal(resolveStageLightingTone('auto', 'morning', 18), 'evening');
  assert.equal(resolveStageLightingTone('auto', 'morning', 23), 'night');

  // 3) Texture optimization guard: detects 4096px / 8192px textures & >40MB packs and resizes <=2048px
  const tex4k = makeFakePngWithDimensions(4096, 4096, 200);
  const tex8k = makeFakePngWithDimensions(8192, 4096, 200);
  const texSmall = makeFakePngWithDimensions(1024, 1024, 100);
  assert.deepEqual(readImageDimensions(tex4k), { width: 4096, height: 4096, format: 'png' });
  assert.deepEqual(readImageDimensions(tex8k), { width: 8192, height: 4096, format: 'png' });

  const fileMap = new Map([
    ['model/tex_00.png', tex4k],
    ['model/tex_01.png', tex8k],
    ['model/tex_small.png', texSmall],
  ]);
  const report = analyzeArchiveTextureOptimization(fileMap, AVATAR_PACK_OVERSIZE_BYTES + 1024, 2048);
  assert.equal(report.needsOptimization, true);
  assert.deepEqual(report.reasons, ['high-res', 'oversize']);
  assert.equal(report.maxDetectedDimension, 8192);
  assert.equal(report.oversizedTextures.length, 2);

  // End-to-end ZIP repackaging with injected resize callback & .model3.json texture path rewrite
  const rawModel3 = {
    Version: 3,
    FileReferences: {
      Moc: 'hero.moc3',
      Textures: ['textures/tex_00.png', 'textures/tex_01.png'],
    },
  };
  const hiResZip = zipSync({
    'hero/hero.model3.json': utf8Bytes(JSON.stringify(rawModel3)),
    'hero/hero.moc3': new Uint8Array([0x4d, 0x4f, 0x43, 0x33, 1, 2]),
    'hero/textures/tex_00.png': tex4k,
    'hero/textures/tex_01.png': tex8k,
  });

  const optRes = await optimizeLive2dZipTextures(hiResZip, {
    maxDimension: 4096, // must be strictly clamped to 2048 max guard!
    format: 'image/webp',
    resizeImageFn: async (input) => {
      assert.ok(input.targetWidth <= 2048 && input.targetHeight <= 2048);
      return {
        bytes: makeFakePngWithDimensions(input.targetWidth, input.targetHeight, 10),
        mimeType: 'image/webp',
        width: input.targetWidth,
        height: input.targetHeight,
      };
    },
  });

  assert.equal(optRes.maxDimensionApplied, 2048);
  assert.equal(optRes.resizedCount, 2);
  assert.equal(optRes.convertedCount, 2);
  assert.equal(optRes.updatedPaths[0].width, 2048);
  assert.equal(optRes.updatedPaths[0].height, 2048);
  assert.equal(optRes.updatedPaths[1].width, 2048);
  assert.equal(optRes.updatedPaths[1].height, 1024);

  // Verify optimized archive parses cleanly with rewritten .webp texture references
  const reparsed = parseLive2dZipBytes(optRes.zipBytes);
  assert.deepEqual(reparsed.metadata.texturePaths, [
    'hero/textures/tex_00.webp',
    'hero/textures/tex_01.webp',
  ]);
});

test('live2dPhysicsSolver: resting gravity converges to 0 without hair flip, sway stays bounded, and reset/reflect work', () => {
  assert.equal(DEFAULT_STAGE_SETTINGS.physicsEnabled, true);
  assert.equal(directionToRadian(0, 1, 0, 1), 0);
  assert.ok(Math.abs(directionToRadian(0, 1, 1, 0) + Math.PI / 2) < 1e-6);
  assert.equal(normalizePhysicsParameterValue(0, -30, 30, -10, 10, 0, false), 0);

  // Hiyori-equivalent multi-chain physics3.json: front bangs (2 vertices) + cascaded side hair (8 vertices)
  const hiyoriLikePhysics = {
    Version: 3,
    Meta: {
      PhysicsSettingCount: 2,
      EffectiveForces: {
        Gravity: { X: 0, Y: -1 },
        Wind: { X: 0, Y: 0 },
      },
    },
    PhysicsSettings: [
      {
        Id: 'FrontHair',
        Input: [
          { Source: { Target: 'Parameter', Id: 'ParamAngleX' }, Weight: 60, Type: 'X', Reflect: false },
          { Source: { Target: 'Parameter', Id: 'ParamAngleZ' }, Weight: 60, Type: 'Angle', Reflect: false },
          { Source: { Target: 'Parameter', Id: 'ParamBodyAngleX' }, Weight: 40, Type: 'X', Reflect: false },
        ],
        Output: [
          { Destination: { Target: 'Parameter', Id: 'ParamHairFront' }, VertexIndex: 1, Scale: 1.522, Weight: 100, Type: 'Angle', Reflect: false },
          { Destination: { Target: 'Parameter', Id: 'ParamHairFrontReflect' }, VertexIndex: 1, Scale: 1.522, Weight: 100, Type: 'Angle', Reflect: true },
        ],
        Vertices: [
          { Position: { X: 0, Y: 0 }, Mobility: 1, Delay: 1, Acceleration: 1, Radius: 0 },
          { Position: { X: 0, Y: 3 }, Mobility: 0.95, Delay: 0.9, Acceleration: 1.5, Radius: 3 },
        ],
        Normalization: {
          Position: { Minimum: -10, Default: 0, Maximum: 10 },
          Angle: { Minimum: -10, Default: 0, Maximum: 10 },
        },
      },
      {
        Id: 'SideHairChain',
        Input: [
          { Source: { Target: 'Parameter', Id: 'ParamAngleX' }, Weight: 60, Type: 'X', Reflect: false },
          { Source: { Target: 'Parameter', Id: 'ParamAngleZ' }, Weight: 60, Type: 'Angle', Reflect: false },
        ],
        Output: [1, 2, 3, 4, 5, 6, 7].map((idx) => ({
          Destination: { Target: 'Parameter', Id: `ParamSideHair${idx}` },
          VertexIndex: idx,
          Scale: idx <= 2 ? 5 : idx === 3 ? 10 : idx === 4 ? 20 : idx === 5 ? 25 : 30,
          Weight: 100,
          Type: 'Angle',
          Reflect: false,
        })),
        Vertices: Array.from({ length: 8 }, (_, idx) => ({
          Position: { X: 0, Y: idx * 15 },
          Mobility: idx === 0 ? 1 : 0.9,
          Delay: idx === 0 ? 1 : 0.85,
          Acceleration: idx === 0 ? 1 : 1.2,
          Radius: 15,
        })),
        Normalization: {
          Position: { Minimum: -10, Default: 0, Maximum: 10 },
          Angle: { Minimum: -10, Default: 0, Maximum: 10 },
        },
      },
    ],
  };

  const rig = parsePhysics3JsonText(JSON.stringify(hiyoriLikePhysics));
  assert.ok(rig);
  assert.equal(rig.settings.length, 2);

  const ids = [
    'ParamAngleX',
    'ParamAngleZ',
    'ParamBodyAngleX',
    'ParamHairFront',
    'ParamHairFrontReflect',
    'ParamSideHair1',
    'ParamSideHair2',
    'ParamSideHair3',
    'ParamSideHair4',
    'ParamSideHair5',
    'ParamSideHair6',
    'ParamSideHair7',
  ];
  const mins = new Float32Array([-30, -30, -10, -1, -1, -30, -30, -30, -30, -30, -30, -30]);
  const maxs = new Float32Array([30, 30, 10, 1, 1, 30, 30, 30, 30, 30, 30, 30]);
  const defs = new Float32Array(ids.length);
  const vals = new Float32Array(ids.length);
  const idxMap = new Map(ids.map((id, i) => [id, i]));
  const store = { count: ids.length, ids, minimumValues: mins, maximumValues: maxs, defaultValues: defs, values: vals };

  const solver = new Live2dPhysicsSolver(rig);

  // 1) At rest (gravity only) across 180 frames + tab-resume spike (dt=10s): all outputs stay near 0 and never flip upward
  for (let frame = 0; frame < 180; frame++) {
    vals.fill(0);
    const dt = frame === 90 ? 10.0 : 1 / 30;
    solver.evaluate(store, idxMap, dt);
    for (let i = 3; i < ids.length; i++) {
      assert.ok(Number.isFinite(vals[i]), `Output ${ids[i]} must be finite`);
      assert.ok(Math.abs(vals[i]) < 1e-4, `Resting output ${ids[i]} drifted to ${vals[i]}`);
    }
    // Vertices must stay hanging along +Y (never inverted upward to -Y)
    for (const setting of solver.rig.settings) {
      for (let v = 1; v < setting.particles.length; v++) {
        assert.ok(setting.particles[v].y > setting.particles[v - 1].y);
      }
    }
  }

  // 2) Active head tilt produces bounded natural sway with Reflect sign inversion, then settles back to ~0
  let peakFront = 0;
  let peakSide7 = 0;
  for (let frame = 0; frame < 60; frame++) {
    vals.fill(0);
    vals[idxMap.get('ParamAngleX')] = Math.sin(frame / 10) * 20;
    vals[idxMap.get('ParamAngleZ')] = Math.sin(frame / 10) * 10;
    solver.evaluate(store, idxMap, 1 / 30);
    const front = vals[idxMap.get('ParamHairFront')];
    const frontRef = vals[idxMap.get('ParamHairFrontReflect')];
    const side7 = vals[idxMap.get('ParamSideHair7')];
    assert.ok(Math.abs(front + frontRef) < 1e-5, 'Reflect must negate output');
    peakFront = Math.max(peakFront, Math.abs(front));
    peakSide7 = Math.max(peakSide7, Math.abs(side7));
  }
  assert.ok(peakFront > 0.05 && peakFront < 0.9, `Front hair sway should be natural (got ${peakFront})`);
  assert.ok(peakSide7 > 0.5 && peakSide7 < 20, `Side hair tip sway should stay bounded (got ${peakSide7})`);

  // Return inputs to 0 -> must damp smoothly back near 0
  for (let frame = 0; frame < 240; frame++) {
    vals.fill(0);
    solver.evaluate(store, idxMap, 1 / 30);
  }
  for (let i = 3; i < ids.length; i++) {
    assert.ok(Math.abs(vals[i]) < 0.01, `Settled output ${ids[i]} did not converge near 0: ${vals[i]}`);
  }

  // 3) Reset clears state immediately
  solver.reset();
  vals.fill(0);
  solver.evaluate(store, idxMap, 1 / 60);
  assert.equal(vals[idxMap.get('ParamHairFront')], 0);
});

function buildLegacyRawNameZip(entries) {
  const zipInput = {};
  const patches = [];
  let seq = 0;

  for (const entry of entries) {
    if (entry.rawNameBytes) {
      const placeholder = `P${String(seq++).padStart(4, '0')}`.padEnd(entry.rawNameBytes.length, 'X');
      assert.equal(placeholder.length, entry.rawNameBytes.length);
      zipInput[placeholder] = entry.data;
      patches.push({ placeholderBytes: utf8Bytes(placeholder), replacementBytes: entry.rawNameBytes });
    } else {
      zipInput[entry.name] = entry.data;
    }
  }

  const zipped = zipSync(zipInput).slice();
  for (const { placeholderBytes, replacementBytes } of patches) {
    let matches = 0;
    for (let i = 0; i <= zipped.length - placeholderBytes.length; i++) {
      let ok = true;
      for (let j = 0; j < placeholderBytes.length; j++) {
        if (zipped[i + j] !== placeholderBytes[j]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        zipped.set(replacementBytes, i);
        matches += 1;
        i += placeholderBytes.length - 1;
      }
    }
    assert.ok(matches >= 2, 'Expected both LFH and CDH placeholder occurrences to be patched');
  }
  return zipped;
}

function concatBytes(...chunks) {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

test('live2dPackParser v1.3.2 Case 1 (A.雪芽2.0.zip): legacy GBK ZIP names, parent folder, multi-dot files, BOM, and 10x4096 referenced textures', async () => {
  // Verify exact GBK byte sequences for 雪芽, 脸红, 生气
  const gbkXueYa = new Uint8Array([0xd1, 0xa9, 0xd1, 0xbf]);
  const gbkLianHong = new Uint8Array([0xc1, 0xb3, 0xba, 0xec]);
  const gbkShengQi = new Uint8Array([0xc9, 0xfa, 0xc6, 0xf8]);
  const gbkDecoder = new TextDecoder('gb18030', { fatal: true });
  assert.equal(gbkDecoder.decode(gbkXueYa), '雪芽');
  assert.equal(gbkDecoder.decode(gbkLianHong), '脸红');
  assert.equal(gbkDecoder.decode(gbkShengQi), '生气');

  const gbkPrefix = concatBytes(utf8Bytes('A.'), gbkXueYa, utf8Bytes('2.0'));
  const gbkPath = (...parts) => concatBytes(gbkPrefix, utf8Bytes('/'), ...parts);

  // Path traversal normalization guard
  assert.equal(
    normalizeLive2dArchivePath('../A.雪芽2.0/./A.雪芽2.0.model3.json'),
    'A.雪芽2.0/A.雪芽2.0.model3.json'
  );

  const textureRefs = Array.from({ length: 10 }, (_, idx) =>
    `A.雪芽2.0.4096/texture_${String(idx).padStart(2, '0')}.png`
  );
  const model3 = {
    Version: 3,
    FileReferences: {
      Moc: 'A.雪芽2.0.moc3',
      Textures: textureRefs,
      Physics: 'A.雪芽2.0.physics3.json',
      DisplayInfo: 'A.雪芽2.0.cdi3.json',
    },
  };

  const vtube = {
    Name: '雪芽2.0',
    FileReferences: { Icon: 'icon.png', Model: 'A.雪芽2.0.model3.json' },
    Hotkeys: [
      { HotkeyID: 'hk-blush', Name: '脸红', Action: 'ToggleExpression', File: '脸红.exp3.json' },
      { HotkeyID: 'hk-angry', Name: '生气', Action: 'ToggleExpression', File: '生气.exp3.json' },
      { HotkeyID: 'hk-soya', Name: 'Soya Motion', Action: 'TriggerAnimation', File: 'soya.motion3.json' },
    ],
  };

  const entries = [
    {
      // Include UTF-8 BOM in .model3.json to verify BOM stripping
      rawNameBytes: gbkPath(gbkPrefix, utf8Bytes('.model3.json')),
      data: utf8Bytes('\uFEFF' + JSON.stringify(model3)),
    },
    {
      rawNameBytes: gbkPath(gbkPrefix, utf8Bytes('.moc3')),
      data: new Uint8Array([0x4d, 0x4f, 0x43, 0x33, 0x05, 0x00, 0x01, 0x02]),
    },
    {
      rawNameBytes: gbkPath(gbkPrefix, utf8Bytes('.physics3.json')),
      data: utf8Bytes('{"Version":3,"Meta":{"EffectiveForces":{"Gravity":{"X":0,"Y":-1}}},"PhysicsSettings":[]}'),
    },
    {
      rawNameBytes: gbkPath(gbkPrefix, utf8Bytes('.cdi3.json')),
      data: utf8Bytes(JSON.stringify({ Version: 3, Parameters: [{ Id: 'Param101', Name: '发饰开关' }] })),
    },
    {
      rawNameBytes: gbkPath(gbkPrefix, utf8Bytes('.vtube.json')),
      data: utf8Bytes('\uFEFF' + JSON.stringify(vtube)),
    },
    {
      rawNameBytes: gbkPath(gbkPrefix, utf8Bytes('.xyplugin.json')),
      data: utf8Bytes('{"plugin":"xy","enabled":true}'),
    },
    {
      rawNameBytes: gbkPath(utf8Bytes('items_pinned_to_model.json')),
      data: utf8Bytes('[{"item":"pin-a"}]'),
    },
    {
      rawNameBytes: gbkPath(utf8Bytes('icon.png')),
      data: makeFakePngWithDimensions(256, 256, 40),
    },
    {
      rawNameBytes: gbkPath(utf8Bytes('soya.motion3.json')),
      data: utf8Bytes('{"Version":3,"Meta":{"Duration":1.5},"Curves":[]}'),
    },
    {
      rawNameBytes: gbkPath(gbkLianHong, utf8Bytes('.exp3.json')),
      data: utf8Bytes('{"Type":"Live2D Expression","Parameters":[]}'),
    },
    {
      rawNameBytes: gbkPath(gbkShengQi, utf8Bytes('.exp3.json')),
      data: utf8Bytes('{"Type":"Live2D Expression","Parameters":[]}'),
    },
  ];

  for (let i = 0; i < 10; i++) {
    entries.push({
      rawNameBytes: gbkPath(
        gbkPrefix,
        utf8Bytes(`.4096/texture_${String(i).padStart(2, '0')}.png`)
      ),
      data: makeFakePngWithDimensions(4096, 4096, 64),
    });
  }

  const gbkZip = buildLegacyRawNameZip(entries);

  // Single unified ZIP index detects GB18030 / GBK encoding and recovers all multi-dot & Chinese names
  const zipIndex = extractNormalizedLive2dZipIndex(gbkZip);
  assert.equal(zipIndex.detectedEncoding, 'gb18030');
  assert.ok(zipIndex.files.has('A.雪芽2.0/A.雪芽2.0.model3.json'));
  assert.ok(zipIndex.files.has('A.雪芽2.0/脸红.exp3.json'));
  assert.ok(zipIndex.files.has('A.雪芽2.0/生气.exp3.json'));

  const parsed = parseLive2dFromZipIndex(zipIndex);
  assert.equal(parsed.metadata.modelJsonPath, 'A.雪芽2.0/A.雪芽2.0.model3.json');
  assert.equal(parsed.metadata.moc3Path, 'A.雪芽2.0/A.雪芽2.0.moc3');
  assert.equal(parsed.metadata.physicsPath, 'A.雪芽2.0/A.雪芽2.0.physics3.json');
  assert.equal(parsed.metadata.cdi3Path, 'A.雪芽2.0/A.雪芽2.0.cdi3.json');
  assert.equal(parsed.metadata.vtubeJsonPath, 'A.雪芽2.0/A.雪芽2.0.vtube.json');
  assert.equal(parsed.metadata.itemsPinnedPath, 'A.雪芽2.0/items_pinned_to_model.json');
  assert.equal(parsed.metadata.texturePaths.length, 10);
  assert.equal(parsed.metadata.expressions.length, 2);
  assert.ok(parsed.metadata.expressions.some((e) => e.name === '脸红'));
  assert.ok(parsed.metadata.expressions.some((e) => e.name === '生气'));
  assert.ok(Object.values(parsed.metadata.motionGroups).flat().includes('A.雪芽2.0/soya.motion3.json'));
  assert.equal(parsed.thumbnailCandidate?.path, 'A.雪芽2.0/icon.png');

  // Texture inspection scoped to model3 references counts exact 10x4096 textures and excludes icon.png
  const simulatedTotalBytes = Math.round(44.35 * 1024 * 1024);
  const texReport = inspectLive2dZipTextureReport(zipIndex, {
    maxDimension: 2048,
    totalZipBytes: simulatedTotalBytes,
    referencedTexturePaths: parsed.metadata.texturePaths,
  });
  assert.equal(texReport.needsOptimization, true);
  assert.deepEqual(texReport.reasons, ['high-res', 'oversize']);
  assert.equal(texReport.textureCount, 10);
  assert.equal(texReport.oversizedTextures.length, 10);
  assert.equal(texReport.excludedImageCount, 1);
  assert.equal(texReport.maxDetectedDimension, 4096);

  // Optimize referenced textures only -> repackages cleanly with UTF-8 paths and updates model3.json
  const optRes = await optimizeLive2dZipTextures(zipIndex, {
    maxDimension: 2048,
    format: 'image/webp',
    referencedTexturePaths: parsed.metadata.texturePaths,
    modelJsonPath: parsed.metadata.modelJsonPath,
    resizeImageFn: async (input) => {
      assert.equal(input.targetWidth, 2048);
      assert.equal(input.targetHeight, 2048);
      return {
        bytes: makeFakePngWithDimensions(2048, 2048, 12),
        mimeType: 'image/webp',
        width: 2048,
        height: 2048,
      };
    },
  });
  assert.equal(optRes.resizedCount, 10);
  const reparsed = parseLive2dZipBytes(optRes.zipBytes);
  assert.equal(reparsed.metadata.texturePaths.length, 10);
  assert.ok(reparsed.metadata.texturePaths.every((p) => p.endsWith('.webp')));
  assert.equal(reparsed.thumbnailCandidate?.path, 'A.雪芽2.0/icon.png');
});

test('live2dPackParser v1.3.2 Case 2 (dua.zip): 2-level nested folder, 8K referenced textures, unreferenced preview PNG, and 43 naturally sorted expressions', async () => {
  const letters = 'ABCDEFGHIJKLMNOPQRS'.split(''); // 19
  const fKeys = Array.from({ length: 12 }, (_, i) => `F${i + 1}`); // 12
  const nKeys = Array.from({ length: 10 }, (_, i) => `N${i}`); // 10
  const allExpNames = [...letters, ...fKeys, ...nKeys, 'LT', 'RT']; // 43 expressions

  const duaModel3 = {
    Version: 3,
    FileReferences: {
      Moc: 'Dua.moc3',
      Textures: ['Dua.8192/texture_00.png', 'Dua.8192/texture_01.png'],
      Physics: 'Dua.physics3.json',
      DisplayInfo: 'Dua.cdi3.json',
    },
  };

  const previewPng = makeFakePngWithDimensions(1024, 1536, 300);
  const zipFiles = {
    'dua/dua/Dua.model3.json': utf8Bytes(JSON.stringify(duaModel3)),
    'dua/dua/Dua.moc3': new Uint8Array([0x4d, 0x4f, 0x43, 0x33, 1, 2, 3, 4]),
    'dua/dua/Dua.physics3.json': utf8Bytes('{"Version":3,"Meta":{"EffectiveForces":{"Gravity":{"X":0,"Y":-1}}},"PhysicsSettings":[]}'),
    'dua/dua/Dua.cdi3.json': utf8Bytes(JSON.stringify({ Version: 3, Parameters: [{ Id: 'Param222', Name: 'Wing Toggle' }] })),
    'dua/dua/Dua.vtube.json': utf8Bytes(JSON.stringify({ Name: 'Dua', Hotkeys: [] })),
    'dua/dua/items_pinned_to_model.json': utf8Bytes('[]'),
    'dua/dua/lei.motion3.json': utf8Bytes('{"Version":3,"Meta":{"Duration":1.2},"Curves":[]}'),
    'dua/dua/sleep.motion3.json': utf8Bytes('{"Version":3,"Meta":{"Duration":2.0},"Curves":[]}'),
    'dua/dua/QQ20260120-215646.png': previewPng,
    'dua/dua/Dua.8192/texture_00.png': makeFakePngWithDimensions(8192, 8192, 80),
    'dua/dua/Dua.8192/texture_01.png': makeFakePngWithDimensions(8192, 8192, 80),
  };

  // Deliberately insert in reverse order to test natural sorting
  for (const name of [...allExpNames].reverse()) {
    zipFiles[`dua/dua/${name}.exp3.json`] = utf8Bytes('{"Type":"Live2D Expression","Parameters":[]}');
  }

  const duaZip = zipSync(zipFiles);
  const candidates = listLive2dModelCandidates(duaZip);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].modelJsonPath, 'dua/dua/Dua.model3.json');
  assert.equal(candidates[0].depth, 2);

  const parsed = parseLive2dZipBytes(duaZip);
  assert.equal(parsed.metadata.modelJsonPath, 'dua/dua/Dua.model3.json');
  assert.equal(parsed.metadata.moc3Path, 'dua/dua/Dua.moc3');
  assert.equal(parsed.metadata.itemsPinnedPath, 'dua/dua/items_pinned_to_model.json');
  assert.deepEqual(parsed.metadata.texturePaths, [
    'dua/dua/Dua.8192/texture_00.png',
    'dua/dua/Dua.8192/texture_01.png',
  ]);
  const allMotions = Object.values(parsed.metadata.motionGroups).flat();
  assert.ok(allMotions.includes('dua/dua/lei.motion3.json'));
  assert.ok(allMotions.includes('dua/dua/sleep.motion3.json'));

  // Smart thumbnail must pick unreferenced preview PNG, NOT 8K texture atlas
  assert.equal(parsed.thumbnailCandidate?.path, 'dua/dua/QQ20260120-215646.png');

  // Natural sorting check: F1, F2, ..., F9, F10, F11, F12 (not F1, F10, F11, F12, F2)
  assert.equal(parsed.metadata.expressions.length, 43);
  const fNames = parsed.metadata.expressions.map((e) => e.name).filter((n) => /^F\d+$/.test(n));
  assert.deepEqual(fNames, fKeys);
  const nNames = parsed.metadata.expressions.map((e) => e.name).filter((n) => /^N\d+$/.test(n));
  assert.deepEqual(nNames, nKeys);

  // Quick actions must preserve all 43+ expressions without 16/24 truncation
  const quickActionLabels = (parsed.metadata.quickActions ?? []).map((a) => a.label);
  assert.ok(quickActionLabels.length >= 43);
  assert.ok(quickActionLabels.includes('F12'));
  assert.ok(quickActionLabels.includes('N9'));
  assert.ok(quickActionLabels.includes('RT'));

  // 8K texture report excludes unreferenced preview QQ20260120-215646.png
  const texReport = inspectLive2dZipTextureReport(duaZip, {
    maxDimension: 2048,
    referencedTexturePaths: parsed.metadata.texturePaths,
  });
  assert.equal(texReport.maxDetectedDimension, 8192);
  assert.equal(texReport.textureCount, 2);
  assert.equal(texReport.oversizedTextures.length, 2);
  assert.equal(texReport.excludedImageCount, 1);

  // Optimize only the 2 referenced 8K textures, verify progress callbacks & untouched preview PNG
  const progressLog = [];
  const optRes = await optimizeLive2dZipTextures(duaZip, {
    maxDimension: 2048,
    format: 'image/webp',
    referencedTexturePaths: parsed.metadata.texturePaths,
    modelJsonPath: parsed.metadata.modelJsonPath,
    onProgress: (done, total, p) => progressLog.push({ done, total, p }),
    resizeImageFn: async (input) => {
      assert.ok(!input.path.includes('QQ20260120-215646.png'), 'Unreferenced preview PNG must not be resized');
      assert.equal(input.width, 8192);
      assert.equal(input.targetWidth, 2048);
      return {
        bytes: makeFakePngWithDimensions(2048, 2048, 16),
        mimeType: 'image/webp',
        width: 2048,
        height: 2048,
      };
    },
  });
  assert.equal(optRes.resizedCount, 2);
  assert.equal(progressLog.length, 2);
  assert.equal(progressLog[0].done, 1);
  assert.equal(progressLog[1].done, 2);

  const reparsed = parseLive2dZipBytes(optRes.zipBytes);
  assert.deepEqual(reparsed.metadata.texturePaths, [
    'dua/dua/Dua.8192/texture_00.webp',
    'dua/dua/Dua.8192/texture_01.webp',
  ]);
  assert.deepEqual(reparsed.files.get('dua/dua/QQ20260120-215646.png'), previewPng);

  // Error-state guard: archive with 4096px PNG but missing/broken .model3.json fails validation first
  const noModelWith4k = zipSync({
    'broken/big.png': makeFakePngWithDimensions(4096, 4096, 32),
  });
  assert.throws(
    () => parseLive2dZipBytes(noModelWith4k),
    (err) => err instanceof Live2dPackValidationError && err.code === 'MISSING_MODEL3'
  );
  const brokenJsonWith4k = zipSync({
    'broken/broken.model3.json': utf8Bytes('{not valid json'),
    'broken/big.png': makeFakePngWithDimensions(4096, 4096, 32),
  });
  assert.throws(
    () => parseLive2dZipBytes(brokenJsonWith4k),
    (err) => err instanceof Live2dPackValidationError && err.code === 'INVALID_MODEL3_JSON'
  );
});

test('v1.3.3 regression 1: dua/dua/Dua.model3.json 7x8K texture rewrite, MAX_TEXTURE_SIZE downscale, and off-screen framing recalibration', async () => {
  // 1) 2-level nested dua/dua/Dua.model3.json with mixed-case / backslash / ./ relative paths across 7x8192 textures
  const duaModel3 = {
    Version: 3,
    FileReferences: {
      Moc: 'Dua.moc3',
      Textures: [
        './Dua.8192\\texture_00.PNG',
        'dua.8192/Texture_01.png',
        'Dua.8192/texture_02.png',
        'Dua.8192/texture_03.png',
        'Dua.8192/texture_04.png',
        'Dua.8192/texture_05.png',
        'Dua.8192/texture_06.png',
      ],
    },
  };

  const zipFiles = {
    'dua/dua/Dua.model3.json': utf8Bytes('\uFEFF' + JSON.stringify(duaModel3)),
    'dua/dua/Dua.moc3': new Uint8Array([0x4d, 0x4f, 0x43, 0x33, 5, 0, 1, 2]),
    'dua/dua/QQ20260120-215646.png': makeFakePngWithDimensions(800, 1200, 64),
  };
  for (let i = 0; i < 7; i++) {
    zipFiles[`dua/dua/Dua.8192/texture_0${i}.png`] = makeFakePngWithDimensions(8192, 8192, 120);
  }
  const duaZip = zipSync(zipFiles);

  // Direct rewriteModel3Textures check with case & backslash normalization
  const renameMap = new Map([
    ['dua/dua/Dua.8192/texture_00.png', 'dua/dua/Dua.8192/texture_00.webp'],
    ['dua/dua/Dua.8192/texture_01.png', 'dua/dua/Dua.8192/texture_01.webp'],
  ]);
  const rewrittenBytes = rewriteModel3Textures(
    zipFiles['dua/dua/Dua.model3.json'],
    'dua/dua/Dua.model3.json',
    renameMap
  );
  const rewrittenJson = JSON.parse(new TextDecoder('utf-8').decode(rewrittenBytes));
  assert.equal(rewrittenJson.FileReferences.Textures[0], 'Dua.8192/texture_00.webp');
  assert.equal(rewrittenJson.FileReferences.Textures[1], 'Dua.8192/texture_01.webp');

  // Full 2048px WebP optimization + immediate parseLive2dFromZipIndex verification (0 missing textures)
  const optWebp = await optimizeLive2dZipTextures(duaZip, {
    maxDimension: 2048,
    format: 'image/webp',
    resizeImageFn: async (input) => ({
      bytes: makeFakePngWithDimensions(input.targetWidth, input.targetHeight, 24),
      mimeType: 'image/webp',
      width: input.targetWidth,
      height: input.targetHeight,
    }),
  });
  assert.equal(optWebp.resizedCount, 7);
  assert.equal(optWebp.convertedCount, 7);
  const reparsedWebp = parseLive2dFromZipIndex(extractNormalizedLive2dZipIndex(optWebp.zipBytes));
  assert.equal(reparsedWebp.metadata.texturePaths.length, 7);
  assert.ok(reparsedWebp.metadata.texturePaths.every((p) => p.startsWith('dua/dua/Dua.8192/') && p.endsWith('.webp')));

  // Full 2048px PNG optimization also succeeds cleanly with 0 missing textures
  const optPng = await optimizeLive2dZipTextures(duaZip, {
    maxDimension: 2048,
    format: 'image/png',
    resizeImageFn: async (input) => ({
      bytes: makeFakePngWithDimensions(input.targetWidth, input.targetHeight, 32),
      mimeType: 'image/png',
      width: input.targetWidth,
      height: input.targetHeight,
    }),
  });
  assert.equal(optPng.resizedCount, 7);
  const reparsedPng = parseLive2dFromZipIndex(extractNormalizedLive2dZipIndex(optPng.zipBytes));
  assert.equal(reparsedPng.metadata.texturePaths.length, 7);

  // Guard: 0-byte resize output must throw rather than silently writing blank textures
  await assert.rejects(
    () =>
      optimizeLive2dZipTextures(duaZip, {
        maxDimension: 2048,
        format: 'image/webp',
        resizeImageFn: async () => ({
          bytes: new Uint8Array(0),
          mimeType: 'image/webp',
          width: 2048,
          height: 2048,
        }),
      }),
    /비어 있습니다/
  );

  // 2) GPU MAX_TEXTURE_SIZE downscale calculation
  assert.deepEqual(computeGpuSafeTextureDimensions(8192, 8192, 4096), {
    width: 4096,
    height: 4096,
    downscaled: true,
  });
  assert.deepEqual(computeGpuSafeTextureDimensions(8192, 4096, 2048), {
    width: 2048,
    height: 1024,
    downscaled: true,
  });
  assert.deepEqual(computeGpuSafeTextureDimensions(2048, 2048, 4096), {
    width: 2048,
    height: 2048,
    downscaled: false,
  });

  // 3) VTS initialTransform ignores corner x/y offsets and always centers at (0, 0)
  const safeInit = normalizeVtsInitialViewerTransform({ x: 0.8, y: -0.8, scale: 0.55 });
  assert.ok(safeInit.scale >= 0.82 && safeInit.scale <= 1.45);
  assert.equal(safeInit.offsetX, 0);
  assert.equal(safeInit.offsetY, 0);

  // 4) First-frame vertex bounding box off-screen / tiny-scale auto-recalibration
  const fakeDrawables = {
    count: 1,
    dynamicFlags: new Uint8Array([0x01]),
    opacities: new Float32Array([1.0]),
    indices: [new Uint16Array([0, 1, 2])],
    // Vertices shifted far away from origin (simulating misconfigured CanvasOrigin / PPU)
    vertexPositions: [new Float32Array([10.0, 12.0, 11.5, 12.0, 10.75, 14.2])],
  };
  const bounds = computeModelVertexBounds(fakeDrawables);
  assert.ok(bounds);
  const calibration = evaluateLive2dFramingCalibration({
    canvasInfo: { CanvasWidth: 2000, CanvasHeight: 2000, CanvasOriginX: 1000, CanvasOriginY: 1000, PixelsPerUnit: 1000 },
    bounds,
    viewportWidth: 412,
    viewportHeight: 800,
    viewerTransform: { scale: 1, offsetX: 0, offsetY: 0 },
    topSafeInsetRatio: 0.21,
  });
  assert.equal(calibration.needsRecalibration, true);
  // After recalibration, model center maps cleanly inside NDC [-1, 1] and top stays below top bubble
  const calMinX = bounds.minX * calibration.calibratedProjection.scaleX + calibration.calibratedProjection.offsetX;
  const calMaxX = bounds.maxX * calibration.calibratedProjection.scaleX + calibration.calibratedProjection.offsetX;
  const calMinY = bounds.minY * calibration.calibratedProjection.scaleY + calibration.calibratedProjection.offsetY;
  const calMaxY = bounds.maxY * calibration.calibratedProjection.scaleY + calibration.calibratedProjection.offsetY;
  assert.ok(calMinX >= -1 && calMaxX <= 1);
  assert.ok(calMinY >= -1 && calMaxY <= 0.65);
});

test('v1.3.3 regression 2: .exp3.json BOM strip, case-insensitive Blend, exact 0.0/1.0 convergence, and mutually exclusive arm/pose swap', () => {
  // 1) UTF-8 BOM + lowercase blend + explicit FadeInTime/FadeOutTime
  const expNormalHandOff = parseExp3JsonText(
    '\uFEFF' +
      JSON.stringify({
        Type: 'Live2D Expression',
        FadeInTime: 0.3,
        FadeOutTime: 0.3,
        Parameters: [
          { Id: 'ParamNormalHand', Value: 0, Blend: 'overwrite' },
          { Id: 'ParamNormalHandAlpha', Value: 0, Blend: 'multiply' },
        ],
      }),
    '正常手关闭'
  );
  const expLongHairOff = parseExp3JsonText(
    '\uFEFF' +
      JSON.stringify({
        Type: 'Live2D Expression',
        FadeInTime: 0.25,
        FadeOutTime: 0.25,
        Parameters: [{ Id: 'ParamLongHair', Value: -1, Blend: 'add' }],
      }),
    '长发关闭'
  );
  const expGamepad = parseExp3JsonText(
    JSON.stringify({
      Type: 'Live2D Expression',
      FadeInTime: 0.2,
      FadeOutTime: 0.2,
      Parameters: [
        { Id: 'ParamNormalHand', Value: 0, Blend: 'Overwrite' },
        { Id: 'ParamGamepad', Value: 1, Blend: 'Overwrite' },
      ],
    }),
    '手势游戏机'
  );
  const expPhone = parseExp3JsonText(
    JSON.stringify({
      Type: 'Live2D Expression',
      FadeInTime: 0.2,
      FadeOutTime: 0.2,
      Parameters: [
        { Id: 'ParamNormalHand', Value: 0, Blend: 'Overwrite' },
        { Id: 'ParamGamepad', Value: 0, Blend: 'Overwrite' },
        { Id: 'ParamPhone', Value: 1, Blend: 'Overwrite' },
      ],
    }),
    '手势-拿电话'
  );

  assert.ok(expNormalHandOff && expLongHairOff && expGamepad && expPhone);
  assert.equal(expNormalHandOff.parameters[0].blend, 'Overwrite');
  assert.equal(expNormalHandOff.parameters[1].blend, 'Multiply');
  assert.equal(expLongHairOff.parameters[0].blend, 'Add');

  const ids = ['ParamNormalHand', 'ParamNormalHandAlpha', 'ParamLongHair', 'ParamGamepad', 'ParamPhone'];
  const mins = new Float32Array([0, 0, 0, 0, 0]);
  const maxs = new Float32Array([1, 1, 1, 1, 1]);
  const defs = new Float32Array([1, 1, 1, 0, 0]);
  const vals = new Float32Array(defs);
  const paramMap = new Map(ids.map((id, i) => [id, i]));
  const store = { count: ids.length, ids, minimumValues: mins, maximumValues: maxs, defaultValues: defs, values: vals };

  const mgr = new Live2dExpressionManager();
  mgr.registerExpression(expNormalHandOff);
  mgr.registerExpression(expLongHairOff);
  mgr.registerExpression(expGamepad);
  mgr.registerExpression(expPhone);

  const stepFrames = (frames, dt = 1 / 30) => {
    let pinned = new Set();
    for (let f = 0; f < frames; f++) {
      vals.set(defs);
      pinned = mgr.stepAndApply(store, paramMap, dt);
    }
    return pinned;
  };

  // Toggle ON 正常手关闭 & 长发关闭 -> Overwrite, Multiply, and Add must all converge to EXACT 0.0 (never ~0.5)
  mgr.setQuickExpression('正常手关闭', true);
  mgr.setQuickExpression('长发关闭', true);
  const pinnedOn = stepFrames(20, 1 / 30);
  assert.equal(mgr.getWeight('正常手关闭', 'quick'), 1);
  assert.equal(mgr.getWeight('长发关闭', 'quick'), 1);
  assert.equal(vals[paramMap.get('ParamNormalHand')], 0);
  assert.equal(vals[paramMap.get('ParamNormalHandAlpha')], 0);
  assert.equal(vals[paramMap.get('ParamLongHair')], 0);
  assert.ok(pinnedOn.has('ParamNormalHand'));
  assert.ok(pinnedOn.has('ParamNormalHandAlpha'));

  // Toggle OFF 正常手关闭 & 长发关闭 -> weights reach EXACT 0.0 and parameters return cleanly to default 1.0 with zero residue
  mgr.setQuickExpression('正常手关闭', false);
  mgr.setQuickExpression('长发关闭', false);
  stepFrames(20, 1 / 30);
  assert.equal(mgr.getWeight('正常手关闭', 'quick'), 0);
  assert.equal(mgr.getWeight('长发关闭', 'quick'), 0);
  assert.equal(vals[paramMap.get('ParamNormalHand')], 1);
  assert.equal(vals[paramMap.get('ParamNormalHandAlpha')], 1);
  assert.equal(vals[paramMap.get('ParamLongHair')], 1);

  // Mutually exclusive gesture switch: 手势游戏机 -> 手势-拿电话 reaches exact 0.0 / 1.0 boundaries
  mgr.setQuickExpression('手势游戏机', true);
  stepFrames(15, 1 / 30);
  assert.equal(vals[paramMap.get('ParamNormalHand')], 0);
  assert.equal(vals[paramMap.get('ParamGamepad')], 1);
  assert.equal(vals[paramMap.get('ParamPhone')], 0);

  mgr.setQuickExpression('手势-拿电话', true);
  stepFrames(15, 1 / 30);
  assert.equal(vals[paramMap.get('ParamNormalHand')], 0);
  assert.equal(vals[paramMap.get('ParamGamepad')], 0);
  assert.equal(vals[paramMap.get('ParamPhone')], 1);

  // Pose group mutual exclusion converges to exact 1.0 / 0.0 when switching away from index 0
  const poseConfig = {
    fadeInTime: 0.2,
    groups: [[{ id: 'PartArmNormal', links: [] }, { id: 'PartArmGamepad', links: [] }]],
  };
  const parts = {
    count: 2,
    ids: ['PartArmNormal', 'PartArmGamepad'],
    opacities: new Float32Array([1, 0]),
  };
  const partMap = new Map([
    ['PartArmNormal', 0],
    ['PartArmGamepad', 1],
  ]);
  const groupStates = [];
  stepCubismPoseGroups({ poseConfig, parts, partIndexMap: partMap, groupStates, dtSec: 0.05 });
  assert.equal(groupStates[0].lastVisibleIndex, 0);
  // Activate PartArmGamepad -> must take over cleanly instead of sticking on PartArmNormal at 0.5
  parts.opacities[1] = 0.6;
  for (let i = 0; i < 12; i++) {
    stepCubismPoseGroups({ poseConfig, parts, partIndexMap: partMap, groupStates, dtSec: 1 / 30 });
  }
  assert.equal(parts.opacities[0], 0);
  assert.equal(parts.opacities[1], 1);
});

test('v1.3.3 regression 3: buildAutoLive2dQuickActions vtube > exp3 > motion > cdi3 deduplication and strict F9..F12 natural sort', () => {
  const actions = buildAutoLive2dQuickActions({
    vtsMeta: {
      hotkeys: [
        { id: 'hk-w', name: 'W', action: 'ToggleExpression', file: 'W.exp3.json', triggers: ['W'] },
        { id: 'hk-r', name: 'R', action: 'ToggleExpression', file: 'R.exp3.json', triggers: ['R'] },
        { id: 'hk-t', name: 'T', action: 'ToggleExpression', file: 'T.exp3.json', triggers: ['T'] },
        { id: 'hk-y', name: 'Y', action: 'ToggleExpression', file: 'Y.exp3.json', triggers: ['Y'] },
        { id: 'hk-f10', name: 'F10', action: 'ToggleExpression', file: 'F10.exp3.json', triggers: ['F10'] },
        { id: 'hk-f11', name: 'F11', action: 'ToggleExpression', file: 'F11.exp3.json', triggers: ['F11'] },
        { id: 'hk-f12', name: 'F12', action: 'ToggleExpression', file: 'F12.exp3.json', triggers: ['F12'] },
        { id: 'hk-f9', name: 'F9', action: 'ToggleExpression', file: 'F9.exp3.json', triggers: ['F9'] },
        { id: 'hk-q', name: '?', action: 'ToggleExpression', file: 'q.exp3.json', triggers: ['1'] },
        { id: 'hk-cat', name: '猫耳开', action: 'ToggleExpression', file: 'cat.exp3.json', triggers: ['2'] },
      ],
      parameterMappings: [],
    },
    cdi3Meta: {
      parameters: [
        // Duplicates of vtube hotkeys `?` and `猫耳开` must be suppressed
        { id: 'Param101', name: '?' },
        { id: 'Param102', name: '猫耳开' },
        // Duplicate of formal .exp3.json `发饰开关` -> .exp3.json must win over single cdi3 param (v1.3.8 priority)
        { id: 'Param103', name: '发饰开关' },
      ],
      parameterGroups: [],
      parts: [],
      parameterDisplayNames: { Param101: '?', Param102: '猫耳开', Param103: '发饰开关' },
    },
    expressions: [
      { name: 'W', file: 'W.exp3.json' },
      { name: 'R', file: 'R.exp3.json' },
      { name: 'T', file: 'T.exp3.json' },
      { name: 'Y', file: 'Y.exp3.json' },
      { name: 'F10', file: 'F10.exp3.json' },
      { name: 'F11', file: 'F11.exp3.json' },
      { name: 'F12', file: 'F12.exp3.json' },
      { name: 'F9', file: 'F9.exp3.json' },
      { name: 'q', file: 'q.exp3.json' },
      { name: 'cat', file: 'cat.exp3.json' },
      // Duplicate label with CDI3 `发饰开关` -> formal .exp3.json must win over single cdi3 param
      { name: '发饰开关', file: '发饰开关.exp3.json' },
    ],
    motionGroups: {},
  });

  // Deduplication checks: exact 1 occurrence of `?`, `猫耳开`, and `发饰开关` with strict priority vtube > exp3 > motion > cdi3
  const qActions = actions.filter((a) => a.label === '?');
  assert.equal(qActions.length, 1);
  assert.equal(qActions[0].source, 'vtube');

  const catActions = actions.filter((a) => a.label === '猫耳开');
  assert.equal(catActions.length, 1);
  assert.equal(catActions[0].source, 'vtube');

  const hairAccActions = actions.filter((a) => a.label === '发饰开关');
  assert.equal(hairAccActions.length, 1);
  assert.equal(hairAccActions[0].source, 'expression');
  assert.equal(hairAccActions[0].expressionName, '发饰开关');

  // Strict numeric: true natural sort across entire list -> F9 -> F10 -> F11 -> F12 and R -> T -> W -> Y
  const fLabels = actions.map((a) => a.label).filter((l) => /^F\d+$/.test(l));
  assert.deepEqual(fLabels, ['F9', 'F10', 'F11', 'F12']);
  const letterLabels = actions.map((a) => a.label).filter((l) => /^[RTWY]$/.test(l));
  assert.deepEqual(letterLabels, ['R', 'T', 'W', 'Y']);
});

test('v1.3.3 regression 4: gimmickLabelService offline dictionary, key.txt parsing, and 6-emotion auto mapping', async () => {
  // 1) Offline dictionary translation covers core CJK & English terms
  assert.equal(translateGimmickLabelOffline('正常手关闭'), '기본 손 끄기');
  assert.equal(translateGimmickLabelOffline('长发关闭'), '긴 머리 끄기');
  assert.equal(translateGimmickLabelOffline('水印打开'), '워터마크 켜기');
  assert.equal(translateGimmickLabelOffline('外套关闭'), '겉옷 끄기');
  assert.equal(translateGimmickLabelOffline('发饰开关'), '머리 장식 전환');
  assert.equal(translateGimmickLabelOffline('哭泣'), '울기');
  assert.equal(translateGimmickLabelOffline('生气'), '화남');
  assert.equal(translateGimmickLabelOffline('脸红'), '볼 붉히기');
  assert.equal(translateGimmickLabelOffline('手势游戏机'), '손짓 게임기');
  assert.equal(translateGimmickLabelOffline('手势-拿电话'), '손짓 전화 들기');

  // 2) key.txt parsing including tight format `Ctrl+F1脸红` and GBK byte decoding
  const sampleKeyTxt = [
    'Ctrl+F1脸红',
    'Ctrl+F2 开心',
    'F3: 哭泣',
    'F4 - 生气',
    'F5 惊讶',
    'F6 默认',
    'Alt+1 外套关闭',
  ].join('\n');
  const parsedEntries = parseGimmickKeyTxt(sampleKeyTxt, 'key.txt');
  assert.equal(parsedEntries.length, 7);
  assert.equal(parsedEntries[0].hotkey, 'Ctrl+F1');
  assert.equal(parsedEntries[0].rawKeyToken, 'F1');
  assert.equal(parsedEntries[0].rawDescription, '脸红');
  assert.equal(parsedEntries[0].koreanLabel, '볼 붉히기');

  // Verify UTF-8 BOM decoding helper
  const decodedBom = decodeKeyTxtBytes(utf8Bytes('\uFEFFCtrl+F1脸红'));
  assert.equal(decodedBom, 'Ctrl+F1脸红');

  // 3) Apply key.txt to Dua-style key-code expressions (F1..F6) without altering internal expressionName
  const duaExpressions = [
    { name: 'F1', file: 'dua/dua/F1.exp3.json' },
    { name: 'F2', file: 'dua/dua/F2.exp3.json' },
    { name: 'F3', file: 'dua/dua/F3.exp3.json' },
    { name: 'F4', file: 'dua/dua/F4.exp3.json' },
    { name: 'F5', file: 'dua/dua/F5.exp3.json' },
    { name: 'F6', file: 'dua/dua/F6.exp3.json' },
  ];
  const duaActions = duaExpressions.map((e) => ({
    id: `exp-${e.name}`,
    label: e.name,
    originalLabel: e.name,
    category: 'expression',
    controlType: 'toggle',
    source: 'expression',
    expressionName: e.name,
  }));

  const applied = applyKeyTxtEntriesToQuickActions({
    quickActions: duaActions,
    expressions: duaExpressions,
    entries: parsedEntries,
  });
  assert.equal(applied.matchedCount, 6);
  // Internal expressionName stays untouched while display label & hotkeyHint update cleanly
  assert.equal(applied.quickActions[0].expressionName, 'F1');
  assert.equal(applied.quickActions[0].hotkeyHint, 'Ctrl+F1');
  assert.equal(resolveGimmickDisplayLabel(applied.quickActions[0], applied.displayLabels), '볼 붉히기');

  // 4) Auto-mapping all 6 dialogue emotions (neutral, happy, sad, angry, shy, surprised)
  const inferred = inferLive2dMoodBindingsFromLabels({
    expressions: duaExpressions,
    quickActions: applied.quickActions,
    displayLabels: applied.displayLabels,
    keyTxtEntries: parsedEntries,
  });
  assert.equal(inferred.shy?.expressionName, 'F1');
  assert.equal(inferred.happy?.expressionName, 'F2');
  assert.equal(inferred.sad?.expressionName, 'F3');
  assert.equal(inferred.angry?.expressionName, 'F4');
  assert.equal(inferred.surprised?.expressionName, 'F5');
  assert.equal(inferred.neutral?.expressionName, 'F6');

  // 5) Batch translation falls back cleanly to offline dictionary when LLM fails, and maps emotions
  const xueyaExpressions = [
    { name: '正常手关闭', file: '正常手关闭.exp3.json' },
    { name: '脸红', file: '脸红.exp3.json' },
    { name: '生气', file: '生气.exp3.json' },
    { name: '哭泣', file: '哭泣.exp3.json' },
    { name: '微笑', file: '微笑.exp3.json' },
    { name: '惊讶', file: '惊讶.exp3.json' },
  ];
  const xueyaActions = xueyaExpressions.map((e) => ({
    id: `exp-${e.name}`,
    label: e.name,
    originalLabel: e.name,
    category: 'expression',
    controlType: 'toggle',
    source: 'expression',
    expressionName: e.name,
  }));
  const translated = await translatePackGimmickLabels({
    quickActions: xueyaActions,
    expressions: xueyaExpressions,
    llmChatFn: async () => {
      throw new Error('offline test');
    },
  });
  assert.equal(translated.usedLlm, false);
  assert.equal(translated.displayLabels['exp-正常手关闭'], '기본 손 끄기');
  assert.equal(translated.displayLabels['exp-脸红'], '볼 붉히기');
  assert.equal(translated.moodBindings.shy?.expressionName, '脸红');
  assert.equal(translated.moodBindings.angry?.expressionName, '生气');
  assert.equal(translated.moodBindings.sad?.expressionName, '哭泣');
  assert.equal(translated.moodBindings.happy?.expressionName, '微笑');
  assert.equal(translated.moodBindings.surprised?.expressionName, '惊讶');

  // 6) In-zip key.txt auto-discovery inside parseLive2dZipBytes
  const zipWithKeyTxt = zipSync({
    'dua/dua/Dua.model3.json': utf8Bytes(
      JSON.stringify({
        Version: 3,
        FileReferences: { Moc: 'Dua.moc3', Textures: ['tex.png'] },
      })
    ),
    'dua/dua/Dua.moc3': new Uint8Array([0x4d, 0x4f, 0x43, 0x33, 1, 2]),
    'dua/dua/tex.png': makeFakePngWithDimensions(512, 512, 16),
    'dua/dua/F1.exp3.json': utf8Bytes('{"Type":"Live2D Expression","Parameters":[]}'),
    'dua/dua/key.txt': utf8Bytes('Ctrl+F1脸红'),
  });
  const parsedWithKeyTxt = parseLive2dZipBytes(zipWithKeyTxt);
  assert.deepEqual(parsedWithKeyTxt.metadata.detectedKeyTxtFiles, ['dua/dua/key.txt']);
  assert.equal(parsedWithKeyTxt.metadata.suggestedGimmickLabels?.['exp-F1'], '볼 붉히기');
  assert.equal(parsedWithKeyTxt.suggestedMoodBindings.shy?.expressionName, 'F1');
});

test('v1.3.3 regression 5: top speech bubble framing headroom lowers fitScale and shifts initial camera Y downward', () => {
  const canvasInfo = {
    CanvasWidth: 2000,
    CanvasHeight: 3000,
    CanvasOriginX: 1000,
    CanvasOriginY: 1500,
    PixelsPerUnit: 1000,
  };
  const noBubbleProj = computeLive2dProjection({
    canvasInfo,
    viewportWidth: 412,
    viewportHeight: 800,
    topSafeInsetRatio: 0,
  });
  const topBubbleProj = computeLive2dProjection({
    canvasInfo,
    viewportWidth: 412,
    viewportHeight: 800,
    topSafeInsetRatio: 0.22,
  });

  // Top speech bubble mode must reduce vertical fitScale and shift offsetY downward so head/face clear the bubble
  assert.ok(topBubbleProj.scaleY < noBubbleProj.scaleY);
  assert.ok(topBubbleProj.offsetY < noBubbleProj.offsetY);

  // Top of the model (modelY = +1.5) must stay strictly below the bottom edge of the 22% top speech bubble (NDC = 1 - 0.44 = 0.56)
  const modelTopNdc = 1.5 * topBubbleProj.scaleY + topBubbleProj.offsetY;
  assert.ok(modelTopNdc < 0.56, `Model top (${modelTopNdc}) should sit cleanly below top bubble (0.56)`);

  // User pinch-zoom & pan transform still shifts cleanly relative to the safe top framing
  const zoomed = computeLive2dProjection({
    canvasInfo,
    viewportWidth: 412,
    viewportHeight: 800,
    topSafeInsetRatio: 0.22,
    viewerTransform: { scale: 1.3, offsetX: 0.1, offsetY: -0.05 },
  });
  assert.ok(zoomed.scaleY > topBubbleProj.scaleY);
  assert.ok(zoomed.offsetX > topBubbleProj.offsetX);
  assert.ok(zoomed.offsetY > topBubbleProj.offsetY);
});

function encodeUtf16Le(text, withBom = true) {
  const out = new Uint8Array((withBom ? 2 : 0) + text.length * 2);
  let off = 0;
  if (withBom) {
    out[0] = 0xff;
    out[1] = 0xfe;
    off = 2;
  }
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[off + i * 2] = code & 0xff;
    out[off + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return out;
}

function encodeUtf16Be(text, withBom = true) {
  const out = new Uint8Array((withBom ? 2 : 0) + text.length * 2);
  let off = 0;
  if (withBom) {
    out[0] = 0xfe;
    out[1] = 0xff;
    off = 2;
  }
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[off + i * 2] = (code >> 8) & 0xff;
    out[off + i * 2 + 1] = code & 0xff;
  }
  return out;
}

test('v1.3.4 regression 1: universal key file format matrix (37-entry single line, tabular, brackets, tight, reversed, symbols, multi-encoding, zip formats)', () => {
  // 1) Single-line concatenated 37 entries including Ctrl+F10..F12 and tight symbol `Ctrl+F！`
  const singleLineEntries = [
    'Ctrl+1脸红',
    'Ctrl+2开心',
    'Ctrl+3哭泣',
    'Ctrl+4生气',
    'Ctrl+5惊讶',
    'Ctrl+6默认',
    'Ctrl+7黑脸',
    'Ctrl+8流汗',
    'Ctrl+9星星眼',
    'Ctrl+0爱心眼',
    'Ctrl+F1外套关闭',
    'Ctrl+F2长发关闭',
    'Ctrl+F3猫耳开',
    'Ctrl+F4兔耳开',
    'Ctrl+F5翅膀打开',
    'Ctrl+F6尾巴打开',
    'Ctrl+F7光环打开',
    'Ctrl+F8眼镜打开',
    'Ctrl+F9帽子打开',
    'Ctrl+F10贝雷帽',
    'Ctrl+F11双马尾',
    'Ctrl+F12水印关闭',
    'Ctrl+A害羞',
    'Ctrl+B眯眼',
    'Ctrl+C眨眼',
    'Ctrl+D吐舌',
    'Ctrl+E鼓嘴',
    'Ctrl+F！',
    'Ctrl+G?',
    'Ctrl+H♥',
    'Ctrl+I★',
    'Ctrl+J😭',
    'Ctrl+K手势游戏机',
    'Ctrl+L拿电话',
    'Ctrl+M举手',
    'Ctrl+N比心',
    'Ctrl+O咖啡',
  ];
  assert.equal(singleLineEntries.length, 37);
  const singleLineText = singleLineEntries.join('');
  const parsedSingleLine = parseGimmickKeyTxt(singleLineText, 'key.txt');
  assert.equal(parsedSingleLine.length, 37);
  assert.equal(parsedSingleLine.find((e) => e.normalizedHotkey === 'ctrl+f10')?.rawDescription, '贝雷帽');
  assert.equal(parsedSingleLine.find((e) => e.normalizedHotkey === 'ctrl+f11')?.rawDescription, '双马尾');
  assert.equal(parsedSingleLine.find((e) => e.normalizedHotkey === 'ctrl+f12')?.rawDescription, '水印关闭');
  const exclEntry = parsedSingleLine.find((e) => e.normalizedHotkey === 'ctrl+f');
  assert.equal(exclEntry?.rawDescription, '！');
  assert.equal(exclEntry?.koreanLabel, '느낌표');
  assert.equal(parsedSingleLine.find((e) => e.normalizedHotkey === 'ctrl+g')?.koreanLabel, '물음표');
  assert.equal(parsedSingleLine.find((e) => e.normalizedHotkey === 'ctrl+h')?.koreanLabel, '하트');
  assert.equal(parsedSingleLine.find((e) => e.normalizedHotkey === 'ctrl+i')?.koreanLabel, '별');
  assert.equal(parsedSingleLine.find((e) => e.normalizedHotkey === 'ctrl+j')?.rawDescription, '😭');

  // 2) Multi-column tabular rows (tabs, semicolons, pipes, multi-space)
  const tabularText = [
    'F1\t脸红\tF2\t开心',
    'F3 哭泣; F4 生气; F5 惊讶',
    'F6 默认 | F7 眼镜 | F8 猫耳',
    'F9 翅膀    F10 光环',
  ].join('\n');
  const parsedTab = parseGimmickKeyTxt(tabularText, 'controls.txt');
  assert.equal(parsedTab.length, 10);
  assert.equal(parsedTab.find((e) => e.normalizedHotkey === 'f1')?.koreanLabel, '볼 붉히기');
  assert.equal(parsedTab.find((e) => e.normalizedHotkey === 'f4')?.koreanLabel, '화남');
  assert.equal(parsedTab.find((e) => e.normalizedHotkey === 'f10')?.koreanLabel, '헤일로');

  // 3) Brackets, numbered lists, tight non-spaced, reversed, modifier variants, dividers/headers skipped
  const mixedText = [
    '========',
    '// comment line',
    '[표정 목록]',
    '[Ctrl+F1] 脸红',
    '【F2】 开心',
    '1. LeftControl + LeftShift - Numpad3 星星眼',
    '2) Alt & Alpha4 哭泣',
    '• Win+5 惊讶',
    'F6默认',
    'E外套',
    '화남 표정: RightControl+F7',
    '고양이 귀 [Cmd+F8]',
    '---',
  ].join('\n');
  const parsedMixed = parseGimmickKeyTxt(mixedText, 'guide.md');
  assert.equal(parsedMixed.length, 9);
  assert.equal(parsedMixed.find((e) => e.normalizedHotkey === 'ctrl+f1')?.koreanLabel, '볼 붉히기');
  assert.equal(parsedMixed.find((e) => e.normalizedHotkey === 'f2')?.koreanLabel, '기쁨');
  assert.equal(parsedMixed.find((e) => e.normalizedHotkey === 'ctrl+shift+n3')?.koreanLabel, '별 눈');
  assert.equal(parsedMixed.find((e) => e.normalizedHotkey === 'alt+4')?.koreanLabel, '울기');
  assert.equal(parsedMixed.find((e) => e.normalizedHotkey === 'meta+5')?.koreanLabel, '놀람');
  assert.equal(parsedMixed.find((e) => e.normalizedHotkey === 'f6')?.koreanLabel, '기본');
  assert.equal(parsedMixed.find((e) => e.normalizedHotkey === 'e')?.koreanLabel, '겉옷');
  assert.equal(parsedMixed.find((e) => e.normalizedHotkey === 'ctrl+f7')?.rawDescription, '화남 표정');
  assert.equal(parsedMixed.find((e) => e.normalizedHotkey === 'meta+f8')?.rawDescription, '고양이 귀');

  // 4) Encoding auto-decoder: UTF-16LE (BOM & BOM-less), UTF-16BE (BOM & BOM-less), GB18030, Shift-JIS, EUC-KR
  const utf16Sample = 'Ctrl+F1 脸红\nCtrl+F2 开心';
  assert.equal(decodeKeyTxtBytes(encodeUtf16Le(utf16Sample, true)), utf16Sample);
  assert.equal(decodeKeyTxtBytes(encodeUtf16Le(utf16Sample, false)), utf16Sample);
  assert.equal(decodeKeyTxtBytes(encodeUtf16Be(utf16Sample, true)), utf16Sample);
  assert.equal(decodeKeyTxtBytes(encodeUtf16Be(utf16Sample, false)), utf16Sample);

  // GB18030 bytes for `Ctrl+F1 脸红\nCtrl+F2 开心` (`脸`=C1 B3, `红`=BA EC, `开`=BF AA, `心`=D0 C4)
  const gb18030Bytes = new Uint8Array([
    ...utf8Bytes('Ctrl+F1 '),
    0xc1, 0xb3, 0xba, 0xec,
    0x0a,
    ...utf8Bytes('Ctrl+F2 '),
    0xbf, 0xaa, 0xd0, 0xc4,
  ]);
  assert.equal(decodeKeyTxtBytes(gb18030Bytes), 'Ctrl+F1 脸红\nCtrl+F2 开心');

  // Shift-JIS bytes for `Ctrl+F1 赤面\nCtrl+F2 ウインク` (`赤`=90 D4, `面`=96 CA, `ウ`=83 45, `イ`=83 43, `ン`=83 93, `ク`=83 4E)
  const sjisBytes = new Uint8Array([
    ...utf8Bytes('Ctrl+F1 '),
    0x90, 0xd4, 0x96, 0xca,
    0x0a,
    ...utf8Bytes('Ctrl+F2 '),
    0x83, 0x45, 0x83, 0x43, 0x83, 0x93, 0x83, 0x4e,
  ]);
  assert.equal(decodeKeyTxtBytes(sjisBytes), 'Ctrl+F1 赤面\nCtrl+F2 ウインク');

  // EUC-KR bytes for `Ctrl+F1 표정 기쁨\nCtrl+F2 표정 슬픔` (`표`=C7 A5, `정`=C1 A4, `기`=B1 E2, `쁨`=BB DD, `슬`=BD BD, `픔`=C7 C4)
  const eucKrBytes = new Uint8Array([
    ...utf8Bytes('Ctrl+F1 '),
    0xc7, 0xa5, 0xc1, 0xa4, 0x20, 0xb1, 0xe2, 0xbb, 0xdd,
    0x0a,
    ...utf8Bytes('Ctrl+F2 '),
    0xc7, 0xa5, 0xc1, 0xa4, 0x20, 0xbd, 0xbd, 0xc7, 0xc4,
  ]);
  assert.equal(decodeKeyTxtBytes(eucKrBytes), 'Ctrl+F1 표정 기쁨\nCtrl+F2 표정 슬픔');

  // 5) ZIP auto-discovery supports .md, .csv, .ini (>=2 entries) while excluding LICENSE & CHANGELOG
  const zipMap = new Map([
    ['model/LICENSE.txt', utf8Bytes('Ctrl+F1 fake1\nCtrl+F2 fake2')],
    ['model/CHANGELOG.md', utf8Bytes('Ctrl+F3 fake3\nCtrl+F4 fake4')],
    ['model/hotkeys.csv', utf8Bytes('Ctrl+1,脸红\nCtrl+2,开心')],
    ['model/shortcuts.ini', utf8Bytes('F3=哭泣\nF4=生气')],
    ['model/notes.md', utf8Bytes('Only one F9 line')],
  ]);
  const extracted = extractKeyTxtEntriesFromZipFiles(zipMap, 'model', true);
  assert.ok(extracted.detectedFiles.includes('model/hotkeys.csv'));
  assert.ok(extracted.detectedFiles.includes('model/shortcuts.ini'));
  assert.equal(extracted.detectedFiles.includes('model/LICENSE.txt'), false);
  assert.equal(extracted.detectedFiles.includes('model/CHANGELOG.md'), false);
  assert.equal(extracted.detectedFiles.includes('model/notes.md'), false);
  assert.equal(extracted.entries.length, 4);
});

test('v1.3.4 regression 2: 4-stage hotkey cross-matching, existing label protection, LLM mood extraction, and 6-mood mapping across naming schemes', async () => {
  // Stage 2 equivalent expansion check
  assert.ok(expandEquivalentHotkeys('ctrl+1').includes('ctrl+n1'));
  assert.ok(expandEquivalentHotkeys('ctrl+n1').includes('ctrl+1'));
  assert.ok(expandEquivalentHotkeys('ctrl+alpha1').includes('ctrl+n1'));
  assert.ok(expandEquivalentHotkeys('rightmousebutton').includes('rt'));
  assert.ok(expandEquivalentHotkeys('leftmousebutton').includes('lt'));
  assert.equal(normalizeHotkeySpec('LeftControl + Numpad3'), 'ctrl+n3');

  const keyEntries = parseGimmickKeyTxt(
    [
      'Ctrl+1 脸红',
      'Ctrl+2 开心',
      'Ctrl+3 哭泣',
      'Ctrl+4 生气',
      'Ctrl+5 ！',
      'Ctrl+6 默认',
      'E 外套',
      'RightMouseButton 眨眼',
      'LeftMouseButton 挥手',
    ].join('\n'),
    'key.txt'
  );

  const expressions = [
    { name: '01', file: 'exp/01.exp3.json' },
    { name: 'exp_a', file: 'exp/exp_a.exp3.json' },
    { name: 'F3', file: 'exp/F3.exp3.json' },
    { name: 'angry_04', file: 'exp/angry_04.exp3.json' },
    { name: 'F5', file: 'exp/F5.exp3.json' },
    { name: 'N6', file: 'exp/N6.exp3.json' },
    { name: 'E', file: 'exp/E.exp3.json' },
    { name: 'RT', file: 'exp/RT.exp3.json' },
    { name: 'LT', file: 'exp/LT.exp3.json' },
  ];

  const actions = [
    // Stage 2: LeftControl+N1 <-> Ctrl+1
    { id: 'a1', label: '01', originalLabel: '01', category: 'expression', controlType: 'toggle', source: 'vtube', expressionName: '01', hotkeyHint: 'LeftControl+N1' },
    // Stage 2: LeftControl+Alpha2 <-> Ctrl+2
    { id: 'a2', label: 'exp_a', originalLabel: 'exp_a', category: 'expression', controlType: 'toggle', source: 'vtube', expressionName: 'exp_a', hotkeyHint: 'LeftControl+Alpha2' },
    // Stage 2: LeftControl+Numpad3 <-> Ctrl+3
    { id: 'a3', label: 'F3', originalLabel: 'F3', category: 'expression', controlType: 'toggle', source: 'vtube', expressionName: 'F3', hotkeyHint: 'LeftControl+Numpad3' },
    // Stage 2: Ctrl+N4 <-> Ctrl+4
    { id: 'a4', label: 'angry_04', originalLabel: 'angry_04', category: 'expression', controlType: 'toggle', source: 'vtube', expressionName: 'angry_04', hotkeyHint: 'Ctrl+N4' },
    // Stage 2: Ctrl+N5 <-> Ctrl+5 (`！` -> `느낌표`)
    { id: 'a5', label: 'F5', originalLabel: 'F5', category: 'expression', controlType: 'toggle', source: 'vtube', expressionName: 'F5', hotkeyHint: 'Ctrl+N5' },
    // Stage 3: standalone `N6` matches `Ctrl+6`
    { id: 'a6', label: 'N6', originalLabel: 'N6', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'N6' },
    // Stage 3: modifier-omitted `E` matches `LeftControl+E`
    { id: 'a7', label: 'E', originalLabel: 'E', category: 'outfit', controlType: 'toggle', source: 'vtube', expressionName: 'E', hotkeyHint: 'LeftControl+E' },
    // Stage 2: mouse button `RT` <-> `RightMouseButton`, `LT` <-> `LeftMouseButton`
    { id: 'a8', label: 'RT', originalLabel: 'RT', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'RT' },
    { id: 'a9', label: 'LT', originalLabel: 'LT', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'LT' },
  ];

  const applied = applyKeyTxtEntriesToQuickActions({
    quickActions: actions,
    expressions,
    entries: keyEntries,
  });

  assert.equal(applied.matchedCount, 9);
  assert.equal(applied.displayLabels.a1, '볼 붉히기');
  assert.equal(applied.displayLabels['expr:01'], '볼 붉히기');
  assert.equal(applied.displayLabels.a2, '기쁨');
  assert.equal(applied.displayLabels.a3, '울기');
  assert.equal(applied.displayLabels.a4, '화남');
  assert.equal(applied.displayLabels.a5, '느낌표');
  assert.equal(applied.displayLabels.a6, '기본');
  assert.equal(applied.displayLabels.a7, '겉옷');
  assert.equal(applied.displayLabels.a8, '윙크');
  assert.equal(applied.displayLabels.a9, '손 흔들기');

  // All 6 dialogue moods auto-mapped regardless of arbitrary .exp3.json filenames (`01`, `exp_a`, `F3`, `F5`, `N6`)
  const bindings = inferLive2dMoodBindingsFromLabels({
    expressions,
    quickActions: applied.quickActions,
    displayLabels: applied.displayLabels,
    keyTxtEntries: keyEntries,
  });
  assert.equal(bindings.shy?.expressionName, '01');
  assert.equal(bindings.happy?.expressionName, 'exp_a');
  assert.equal(bindings.sad?.expressionName, 'F3');
  assert.equal(bindings.angry?.expressionName, 'angry_04');
  assert.equal(bindings.surprised?.expressionName, 'F5');
  assert.equal(bindings.neutral?.expressionName, 'N6');

  // Existing meaningful display label protection when offline fallback cannot translate a key code
  const protectedActions = [
    { id: 'exp-F1', label: 'F1', originalLabel: 'F1', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'F1' },
    { id: 'exp-X1', label: 'CustomUniqueProp', originalLabel: 'CustomUniqueProp', category: 'prop', controlType: 'toggle', source: 'expression', expressionName: 'CustomUniqueProp' },
  ];
  const protectedRes = await translatePackGimmickLabels({
    quickActions: protectedActions,
    expressions: [
      { name: 'F1', file: 'F1.exp3.json' },
      { name: 'CustomUniqueProp', file: 'CustomUniqueProp.exp3.json' },
    ],
    existingLabels: {
      'exp-F1': '수줍은 홍조',
      'expr:F1': '수줍은 홍조',
      'exp-X1': '특수 소품',
      'expr:CustomUniqueProp': '특수 소품',
    },
    llmChatFn: async () => {
      throw new Error('offline');
    },
  });
  assert.equal(protectedRes.displayLabels['exp-F1'], '수줍은 홍조');
  assert.equal(protectedRes.displayLabels['expr:F1'], '수줍은 홍조');
  assert.equal(protectedRes.displayLabels['exp-X1'], '특수 소품');

  // LLM batch translation uses keyTxt rawDescription and applies returned 6-mood candidates
  let capturedLlmInput = '';
  const llmRes = await translatePackGimmickLabels({
    quickActions: [
      { id: 'exp-F1', label: 'F1', originalLabel: 'F1', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'F1' },
    ],
    expressions: [{ name: 'F1', file: 'F1.exp3.json' }],
    keyTxtEntries: parseGimmickKeyTxt('Ctrl+F1 神秘星光'),
    llmChatFn: async (req) => {
      capturedLlmInput = req.messages[0].content;
      return {
        text: JSON.stringify({
          labels: { 'exp-F1': '신비한 별빛' },
          moods: { happy: 'exp-F1' },
        }),
      };
    },
  });
  assert.ok(capturedLlmInput.includes('神秘星光'));
  assert.equal(llmRes.usedLlm, true);
  assert.equal(llmRes.displayLabels['exp-F1'], '신비한 별빛');
  assert.equal(llmRes.moodBindings.happy?.expressionName, 'F1');
});

test('v1.3.4 regression 3: Live2D NaN/Infinity guards, mount-key stability against metadata edits, and abnormal invisible frame recovery', () => {
  // 1) applySafeParamValue blocks NaN / Infinity / -Infinity and preserves valid values
  const paramStore = {
    count: 2,
    ids: ['ParamAngleX', 'ParamEyeLOpen'],
    minimumValues: new Float32Array([-30, 0]),
    maximumValues: new Float32Array([30, 1]),
    defaultValues: new Float32Array([0, 1]),
    values: new Float32Array([5, 0.8]),
  };
  const paramMap = new Map([
    ['ParamAngleX', 0],
    ['ParamEyeLOpen', 1],
  ]);
  assert.equal(applySafeParamValue(paramStore, paramMap, 'ParamAngleX', Number.NaN, 'set'), false);
  assert.equal(applySafeParamValue(paramStore, paramMap, 'ParamAngleX', Number.POSITIVE_INFINITY, 'add'), false);
  assert.equal(applySafeParamValue(paramStore, paramMap, 'ParamEyeLOpen', Number.NEGATIVE_INFINITY, 'mul'), false);
  assert.equal(paramStore.values[0], 5);
  assert.ok(Math.abs(paramStore.values[1] - 0.8) < 1e-6);
  assert.equal(applySafeParamValue(paramStore, paramMap, 'ParamAngleX', 120, 'set'), true);
  assert.equal(paramStore.values[0], 30);

  // applySafePartOpacity & evaluateMotionCurve & computeLive2dProjection finiteness guards
  const parts = { count: 2, ids: ['PartBody', 'PartHead'], opacities: new Float32Array([1, 1]) };
  const partMap = new Map([['PartBody', 0], ['PartHead', 1]]);
  assert.equal(applySafePartOpacity(parts, partMap, 'PartBody', Number.NaN), false);
  assert.equal(parts.opacities[0], 1);
  assert.equal(evaluateMotionCurve([0, Number.NaN, 0, 1, 1], 0.5), null);
  assert.equal(evaluateMotionCurve([0, 0, 0, 1, 1], Number.NaN), null);
  const safeProj = computeLive2dProjection({
    canvasInfo: { CanvasWidth: Number.NaN, CanvasHeight: Number.POSITIVE_INFINITY, PixelsPerUnit: 0 },
    viewportWidth: Number.NaN,
    viewportHeight: 0,
    viewerTransform: { scale: Number.NaN, offsetX: Number.POSITIVE_INFINITY, offsetY: Number.NEGATIVE_INFINITY },
  });
  assert.ok(Number.isFinite(safeProj.scaleX) && safeProj.scaleX > 0);
  assert.ok(Number.isFinite(safeProj.scaleY) && safeProj.scaleY > 0);
  assert.ok(Number.isFinite(safeProj.offsetX) && Number.isFinite(safeProj.offsetY));

  // 2) Mount key stays identical when updatedAt, viewerTransform, gimmickDisplayLabels, or moodBindings change
  const baseLive2dPack = {
    id: 'pack-live2d-1',
    name: 'Demo',
    avatarType: 'live2d',
    createdAt: '2027-01-01T00:00:00Z',
    updatedAt: '2027-01-01T00:00:00Z',
    totalBytes: 1024,
    oversizeWarning: false,
    archiveBlobKey: 'companion:blob:item:1',
    live2dMeta: {
      modelJsonPath: 'model/demo.model3.json',
      moc3Path: 'model/demo.moc3',
      texturePaths: ['model/tex.png'],
      expressions: [],
      motionGroups: {},
      warnings: [],
      fileCount: 3,
    },
    viewerTransform: { scale: 1, offsetX: 0, offsetY: 0 },
    gimmickDisplayLabels: {},
    moodBindings: {},
  };
  const keyBase = buildAvatarMountKey(baseLive2dPack, 1, 1);
  const keyAfterMetaEdit = buildAvatarMountKey(
    {
      ...baseLive2dPack,
      updatedAt: '2027-01-02T12:00:00Z',
      viewerTransform: { scale: 1.4, offsetX: 0.12, offsetY: -0.08 },
      gimmickDisplayLabels: { 'exp-F1': '볼 붉히기' },
      moodBindings: { shy: { expressionName: 'F1' } },
    },
    1,
    1
  );
  assert.equal(keyAfterMetaEdit, keyBase);

  // Mount key MUST change when archiveBlobKey, modelJsonPath, id, or cubismCoreVersion changes
  assert.notEqual(
    buildAvatarMountKey({ ...baseLive2dPack, archiveBlobKey: 'companion:blob:item:2' }, 1, 1),
    keyBase
  );
  assert.notEqual(
    buildAvatarMountKey(
      { ...baseLive2dPack, live2dMeta: { ...baseLive2dPack.live2dMeta, modelJsonPath: 'alt/alt.model3.json' } },
      1,
      1
    ),
    keyBase
  );
  assert.notEqual(buildAvatarMountKey(baseLive2dPack, 2, 1), keyBase);

  // 3) Abnormal all-zero PartOpacity / zero visible drawables recovery guard
  const defaultPartOpacities = new Float32Array([1, 1]);
  const zeroedParts = { count: 2, ids: ['PartBody', 'PartHead'], opacities: new Float32Array([0, 0]) };
  const invisibleDrawables = {
    count: 2,
    dynamicFlags: new Uint8Array([0x01, 0x01]),
    opacities: new Float32Array([0, 0]),
    indices: [new Uint16Array([0, 1, 2]), new Uint16Array([0, 1, 2])],
  };

  // Explicit user quick hide override active -> guard must NOT override user intent
  const skipped = detectAndRecoverAbnormalInvisibleFrame({
    drawables: invisibleDrawables,
    parts: zeroedParts,
    defaultPartOpacities,
    hasExplicitUserOverrides: true,
    hadVisibleFramePreviously: true,
  });
  assert.equal(skipped.abnormal, false);
  assert.equal(zeroedParts.opacities[0], 0);

  // Regular touch/motion playback (no explicit user override) -> immediately recovers defaultPartOpacities
  const recovered = detectAndRecoverAbnormalInvisibleFrame({
    drawables: invisibleDrawables,
    parts: zeroedParts,
    defaultPartOpacities,
    hasExplicitUserOverrides: false,
    hadVisibleFramePreviously: true,
  });
  assert.equal(recovered.abnormal, true);
  assert.equal(recovered.recoveredParts, true);
  assert.equal(zeroedParts.opacities[0], 1);
  assert.equal(zeroedParts.opacities[1], 1);
});

test('v1.3.4 regression 4: desktopOverlayBridge unsupported false fallback and strict allowed action whitelist', async () => {
  // 1) Unsupported (web/mobile) environment returns supported=false cleanly on timeout
  const silentBridge = createDesktopOverlayBridge({
    postMessage: () => {},
    addMessageListener: () => () => {},
  });
  try {
    const res = await silentBridge.ping(40);
    assert.equal(res.supported, false);
  } finally {
    silentBridge.dispose();
  }

  // 2) Null transport immediately returns supported=false
  const noTransportBridge = createDesktopOverlayBridge(null);
  try {
    const res = await noTransportBridge.ping(40);
    assert.equal(res.supported, false);
  } finally {
    noTransportBridge.dispose();
  }

  // 3) Allowed action whitelist & security field blocking
  assert.equal(COMPANION_OVERLAY_ALLOWED_ACTIONS.length, 11);
  assert.equal(sanitizeCompanionOverlayRequest('open-url', { url: 'https://evil.example' }).ok, false);
  assert.equal(sanitizeCompanionOverlayRequest('exec-script', { script: 'alert(1)' }).ok, false);
  assert.equal(
    sanitizeCompanionOverlayRequest('sync-state', { mood: 'happy', url: 'https://evil.example' }).ok,
    false
  );
  assert.equal(
    sanitizeCompanionOverlayRequest('open', { syncState: { script: 'alert(1)' } }).ok,
    false
  );

  // Valid request round-trip with mock PC desktop host
  let messageHandler = null;
  const mockHostBridge = createDesktopOverlayBridge({
    postMessage: (msg) => {
      if (msg && msg.type === 'rona-desktop-companion:ping') {
        messageHandler?.({
          data: {
            type: 'rona-desktop-companion:response',
            action: 'ping',
            requestId: msg.requestId,
            ok: true,
            data: {
              supported: true,
              state: {
                open: false,
                alwaysOnTop: true,
                roaming: false,
                roamingPaused: false,
                clickThroughLocked: false,
                bounds: { width: 360, height: 480 },
              },
            },
          },
        });
      }
    },
    addMessageListener: (h) => {
      messageHandler = h;
      return () => {
        messageHandler = null;
      };
    },
  });
  try {
    const pingOk = await mockHostBridge.ping(120);
    assert.equal(pingOk.supported, true);
    assert.equal(pingOk.state?.bounds.width, 360);
    const badRes = await mockHostBridge.invoke('open', { url: 'https://evil.example' });
    assert.equal(badRes.ok, false);
  } finally {
    mockHostBridge.dispose();
  }
});

test('v1.3.5 regression 1: gimmick translation skips resolved Korean & complete offline labels, enforces small chunks, timeout fail-fast, AbortSignal cancel, and unclosed <think>/truncated JSON recovery', async () => {
  // v1.3.6 tuned batch size (6..8) and realistic local-LLM timeouts (first 45..55s, subsequent 35..40s)
  assert.ok(DEFAULT_GIMMICK_LLM_CHUNK_SIZE >= 6 && DEFAULT_GIMMICK_LLM_CHUNK_SIZE <= 8);
  assert.ok(
    DEFAULT_GIMMICK_LLM_FIRST_CHUNK_TIMEOUT_MS >= 45_000 &&
      DEFAULT_GIMMICK_LLM_FIRST_CHUNK_TIMEOUT_MS <= 55_000
  );
  assert.ok(
    DEFAULT_GIMMICK_LLM_CHUNK_TIMEOUT_MS >= 35_000 &&
      DEFAULT_GIMMICK_LLM_CHUNK_TIMEOUT_MS <= 40_000
  );

  // 1) Resolved Korean existing labels + complete offline dictionary labels are excluded from LLM calls
  const sentContents = [];
  const skipActions = [
    { id: 'a-existing-ko', label: 'MysticOrb', originalLabel: 'MysticOrb', category: 'prop', controlType: 'toggle', source: 'expression', expressionName: 'MysticOrb' },
    { id: 'a-offline-complete', label: '外套关闭', originalLabel: '外套关闭', category: 'outfit', controlType: 'toggle', source: 'expression', expressionName: '外套关闭' },
    { id: 'a-needs-llm-1', label: '神秘星光', originalLabel: '神秘星光', category: 'effect', controlType: 'toggle', source: 'expression', expressionName: '神秘星光' },
    { id: 'a-needs-llm-2', label: 'AstralHaloV2', originalLabel: 'AstralHaloV2', category: 'prop', controlType: 'toggle', source: 'expression', expressionName: 'AstralHaloV2' },
    { id: 'a-mixed-cjk', label: '볼 붉히기 神秘', originalLabel: '볼 붉히기 神秘', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: '볼 붉히기 神秘' },
  ];
  const skipExprs = skipActions.map((a) => ({ name: a.expressionName, file: `${a.expressionName}.exp3.json` }));
  const skipRes = await translatePackGimmickLabels({
    quickActions: skipActions,
    expressions: skipExprs,
    existingLabels: {
      'a-existing-ko': '신비 구슬',
      'a-mixed-cjk': '볼 붉히기 神秘',
    },
    llmChatFn: async (req) => {
      sentContents.push(req.messages[0].content);
      return {
        text: '1=신비한 별빛\n2=성간 헤일로\n3=신비한 홍조',
      };
    },
  });
  assert.equal(sentContents.length, 1);
  assert.equal(sentContents[0].includes('MysticOrb'), false, '이미 확정된 한국어 표시명은 LLM 전송에서 제외되어야 함');
  assert.equal(sentContents[0].includes('外套关闭'), false, '오프라인 사전으로 완전 확정되는 항목은 LLM 전송에서 제외되어야 함');
  assert.equal(sentContents[0].includes('1=神秘星光'), true);
  assert.equal(sentContents[0].includes('2=AstralHaloV2'), true);
  assert.equal(sentContents[0].includes('3=볼 붉히기 神秘'), true);
  assert.equal(skipRes.skippedResolvedCount, 2);
  assert.equal(skipRes.completedChunks, 1);
  assert.equal(skipRes.totalChunks, 1);
  assert.equal(skipRes.llmTranslatedCount, 3);
  assert.equal(skipRes.displayLabels['a-existing-ko'], '신비 구슬');
  assert.equal(skipRes.displayLabels['a-offline-complete'], '겉옷 끄기');
  assert.equal(skipRes.displayLabels['a-needs-llm-1'], '신비한 별빛');
  assert.equal(skipRes.displayLabels['a-needs-llm-2'], '성간 헤일로');
  assert.equal(skipRes.displayLabels['a-mixed-cjk'], '신비한 홍조');
  assert.equal(skipRes.fallbackReason, undefined);

  // 2) Fail-fast on first chunk timeout: remaining chunks are NOT requested
  const manyActions = Array.from({ length: 20 }, (_, idx) => ({
    id: `unk-${idx}`,
    label: `NebulaArtifact${idx}`,
    originalLabel: `NebulaArtifact${idx}`,
    category: 'prop',
    controlType: 'toggle',
    source: 'expression',
    expressionName: `NebulaArtifact${idx}`,
  }));
  const manyExprs = manyActions.map((a) => ({ name: a.expressionName, file: `${a.expressionName}.exp3.json` }));
  let timeoutCallCount = 0;
  const progressEvents = [];
  const timeoutStartedAt = Date.now();
  const timeoutRes = await translatePackGimmickLabels({
    quickActions: manyActions,
    expressions: manyExprs,
    chunkSize: 7,
    chunkTimeoutMs: 80,
    onProgress: (p) => progressEvents.push(p),
    llmChatFn: async () => {
      timeoutCallCount += 1;
      return new Promise(() => {}); // Never resolves -> must timeout fail-fast
    },
  });
  const elapsedMs = Date.now() - timeoutStartedAt;
  assert.equal(timeoutCallCount, 1, '첫 청크 타임아웃 시 남은 청크를 추가로 대기하지 않고 즉시 fail-fast 해야 함');
  assert.equal(timeoutRes.fallbackReason, 'timeout');
  assert.equal(timeoutRes.usedLlm, false);
  assert.equal(timeoutRes.completedChunks, 0);
  assert.equal(timeoutRes.totalChunks, 3);
  assert.ok(elapsedMs < 1500, `fail-fast 타임아웃이 지연되지 않아야 함 (elapsed=${elapsedMs}ms)`);
  assert.equal(progressEvents.length, 1);
  assert.equal(progressEvents[0].currentChunk, 1);
  assert.equal(progressEvents[0].totalChunks, 3);

  // 3) External AbortSignal cancellation immediately aborts pending LLM request and preserves existing labels
  const abortCtrl = new AbortController();
  let abortCalls = 0;
  let observedSignalAborted = false;
  setTimeout(() => abortCtrl.abort(), 40);
  const abortRes = await translatePackGimmickLabels({
    quickActions: [
      { id: 'ab-1', label: 'CelestialRibbon', originalLabel: 'CelestialRibbon', category: 'prop', controlType: 'toggle', source: 'expression', expressionName: 'CelestialRibbon' },
      { id: 'ab-2', label: 'SolarCrown', originalLabel: 'SolarCrown', category: 'prop', controlType: 'toggle', source: 'expression', expressionName: 'SolarCrown' },
    ],
    expressions: [
      { name: 'CelestialRibbon', file: 'CelestialRibbon.exp3.json' },
      { name: 'SolarCrown', file: 'SolarCrown.exp3.json' },
    ],
    existingLabels: { 'ab-1': '기존 영문 라벨' },
    chunkSize: 1,
    chunkTimeoutMs: 5000,
    signal: abortCtrl.signal,
    llmChatFn: async (req) => {
      abortCalls += 1;
      req.signal?.addEventListener('abort', () => {
        observedSignalAborted = true;
      });
      return new Promise(() => {});
    },
  });
  assert.equal(abortCalls, 1);
  assert.equal(observedSignalAborted, true);
  assert.equal(abortRes.aborted, true);
  assert.equal(abortRes.fallbackReason, 'aborted');
  assert.equal(abortRes.displayLabels['ab-1'], '기존 영문 라벨');

  // 4) tryParseLlmGimmickPayload strips closed & unclosed <think>/<thought> and recovers truncated JSON pairs
  const closedThoughtTruncated = tryParseLlmGimmickPayload(
    '<thought>번역을 정리합니다.</thought>\n{"labels": {"k1": "별빛 눈", "k2": "신비한 날개", "k3": "중간에 잘린'
  );
  assert.ok(closedThoughtTruncated);
  assert.equal(closedThoughtTruncated.labels.k1, '별빛 눈');
  assert.equal(closedThoughtTruncated.labels.k2, '신비한 날개');
  assert.equal(closedThoughtTruncated.labels.k3, undefined);

  const unclosedThinkThenTruncated = tryParseLlmGimmickPayload(
    '<think>생각을 정리하다가 닫는 태그를 놓쳤습니다.\n{"labels": {"k1": "은하 헤일로", "k2": "초승달 리본", "k3": "미완성'
  );
  assert.ok(unclosedThinkThenTruncated);
  assert.equal(unclosedThinkThenTruncated.labels.k1, '은하 헤일로');
  assert.equal(unclosedThinkThenTruncated.labels.k2, '초승달 리본');
  assert.equal(unclosedThinkThenTruncated.labels.k3, undefined);

  const strayClosingThink = tryParseLlmGimmickPayload(
    '모델이 먼저 생각만 출력함...</think>\n```json\n{"labels": {"k1": "달빛 망토"}, "moods": {"happy": "k1"}}\n```'
  );
  assert.ok(strayClosingThink);
  assert.equal(strayClosingThink.labels.k1, '달빛 망토');
  assert.equal(strayClosingThink.moods.happy, 'k1');

  const pureUnclosedThinkNoJson = tryParseLlmGimmickPayload(
    '<think>아직 생각만 하는 중에 토큰 한도에 도달했습니다...'
  );
  assert.equal(pureUnclosedThinkNoJson, null);

  // 5) End-to-end truncated JSON recovery inside translatePackGimmickLabels
  const partialLlmRes = await translatePackGimmickLabels({
    quickActions: [
      { id: 'p1', label: 'StarlightAura', originalLabel: 'StarlightAura', category: 'effect', controlType: 'toggle', source: 'expression', expressionName: 'StarlightAura' },
      { id: 'p2', label: 'MoonlitCape', originalLabel: 'MoonlitCape', category: 'outfit', controlType: 'toggle', source: 'expression', expressionName: 'MoonlitCape' },
      { id: 'p3', label: 'NovaCrown', originalLabel: 'NovaCrown', category: 'prop', controlType: 'toggle', source: 'expression', expressionName: 'NovaCrown' },
    ],
    expressions: [
      { name: 'StarlightAura', file: 'StarlightAura.exp3.json' },
      { name: 'MoonlitCape', file: 'MoonlitCape.exp3.json' },
      { name: 'NovaCrown', file: 'NovaCrown.exp3.json' },
    ],
    llmChatFn: async () => ({
      text: '<think>reasoning...\n{"labels": {"p1": "별빛 오라", "p2": "달빛 망토", "p3": "짤린',
    }),
  });
  assert.equal(partialLlmRes.usedLlm, true);
  assert.equal(partialLlmRes.displayLabels.p1, '별빛 오라');
  assert.equal(partialLlmRes.displayLabels.p2, '달빛 망토');
});

test('v1.3.6 regression 1: numbered line parsing, 6~8 small batching, partial chunk success preservation, unclosed <think> line recovery, toast guardrails, and overlay color-scheme normal', async () => {
  // 1) Line-based `번호=번역` and `번호: 번역` parsing (both standalone and with indexToKey)
  const directLines = tryParseLlmGimmickPayload('1=신비한 별빛\n2: 성간 헤일로\n- 3) "달빛 망토"\n4=神秘 -> 신비한 기운');
  assert.ok(directLines);
  assert.equal(directLines.labels['1'], '신비한 별빛');
  assert.equal(directLines.labels['2'], '성간 헤일로');
  assert.equal(directLines.labels['3'], '달빛 망토');
  assert.equal(directLines.labels['4'], '신비한 기운');

  const idxMap = new Map([
    ['1', 'act-a'],
    ['2', 'act-b'],
  ]);
  const allowed = new Set(['act-a', 'act-b']);
  const unclosedThinkWithLines = tryParseLlmGimmickPayload(
    '<think>빠르게 번역합니다...\n1=푸른 별빛\n2=분홍 리본',
    allowed,
    idxMap
  );
  assert.ok(unclosedThinkWithLines);
  assert.equal(unclosedThinkWithLines.labels['act-a'], '푸른 별빛');
  assert.equal(unclosedThinkWithLines.labels['act-b'], '분홍 리본');

  // Numbered reasoning bullets inside unclosed <think> without `=` must NOT false-match as translations
  const unclosedThinkNumberedProse = tryParseLlmGimmickPayload(
    '<think>1. 먼저 첫 번째 단어를 분석합니다.\n2. 두 번째 단어를 살펴봅니다.',
    allowed,
    idxMap
  );
  assert.equal(unclosedThinkNumberedProse, null);

  // 2) Small-batch split (default 7 items/chunk), realistic 1st vs subsequent timeoutMs, and partial chunk success preservation
  const batchItems = [
    { id: 'c1', raw: 'AuroraSmileV1' },
    { id: 'c2', raw: 'VelvetBlushV1' },
    { id: 'c3', raw: 'PhantomCryV1' },
    { id: 'c4', raw: 'CrimsonPoutV1' },
    { id: 'c5', raw: 'StarShockV1' },
    { id: 'c6', raw: 'NebulaRibbonV1' },
    { id: 'c7', raw: 'CometHaloV1' },
    // Chunk 2 (items 8..14)
    { id: 'c8', raw: 'LunarCapeV2' },
    { id: 'c9', raw: 'SolarWandV2' },
    { id: 'c10', raw: 'VoidCrownV2' },
    { id: 'c11', raw: 'PrismMaskV2' },
    { id: 'c12', raw: 'MirageBellV2' },
    { id: 'c13', raw: 'FrostScarfV2' },
    { id: 'c14', raw: 'EmberWingV2' },
    // Chunk 3 (items 15..18 — will timeout and fall back to offline while preserving chunk 1 & 2 LLM results + existing labels!)
    { id: 'c15', raw: 'CustomKeyTxtProp' },
    { id: 'c16', raw: 'AstralGlassesX' },
    { id: 'c17', raw: 'UnknownMysticX' },
    { id: 'c18', raw: 'UnknownMysticY' },
  ];
  const batchActions = batchItems.map((b) => ({
    id: b.id,
    label: b.raw,
    originalLabel: b.raw,
    category: 'expression',
    controlType: 'toggle',
    source: 'expression',
    expressionName: b.raw,
  }));
  const batchExprs = batchItems.map((b) => ({ name: b.raw, file: `${b.raw}.exp3.json` }));

  const capturedChunkMeta = [];
  const partialRes = await translatePackGimmickLabels({
    quickActions: batchActions,
    expressions: batchExprs,
    existingLabels: {
      // Non-Korean meaningful existing label on chunk 3 item (must NOT be overwritten by raw code on timeout!)
      c15: 'Special KeyTxt Badge',
    },
    firstChunkTimeoutMs: 50_000,
    chunkTimeoutMs: 90,
    llmChatFn: async (req) => {
      const idx = capturedChunkMeta.length;
      const lines = req.messages[0].content.split('\n');
      capturedChunkMeta.push({
        lineCount: lines.length,
        timeoutMs: req.timeoutMs,
        maxTokens: req.maxTokens,
        system: req.system,
      });
      if (idx === 0) {
        return {
          text: [
            '1=활짝 웃기',
            '2=볼 붉히기',
            '3=눈물 글썽',
            '4=화남 표정',
            '5=깜짝 놀람',
            '6=성운 리본',
            '7=혜성 헤일로',
          ].join('\n'),
        };
      }
      if (idx === 1) {
        return {
          text: [
            '1=달빛 망토',
            '2=태양 지팡이',
            '3=공허 왕관',
            '4=프리즘 가면',
            '5=신기루 방울',
            '6=서리 목도리',
            '7=불씨 날개',
          ].join('\n'),
        };
      }
      // Chunk 3 times out at 90ms
      return new Promise(() => {});
    },
  });

  // Verify default 7-item small batches, distinct 1st vs subsequent timeoutMs, lightweight prompt (no moods JSON demand)
  assert.equal(capturedChunkMeta.length, 3);
  assert.equal(capturedChunkMeta[0].lineCount, 7);
  assert.equal(capturedChunkMeta[1].lineCount, 7);
  assert.equal(capturedChunkMeta[2].lineCount, 4);
  assert.equal(capturedChunkMeta[0].timeoutMs, 50_000);
  assert.equal(capturedChunkMeta[1].timeoutMs, 90);
  assert.equal(capturedChunkMeta[0].system.includes('moods'), false);
  assert.ok(
    capturedChunkMeta[0].maxTokens >= MIN_GIMMICK_LLM_MAX_TOKENS &&
      capturedChunkMeta[0].maxTokens <= MAX_GIMMICK_LLM_MAX_TOKENS
  );

  // Verify partial success preserved all 14 LLM labels from chunks 1 & 2, protected existing label on c15, and inferred 6 moods!
  assert.equal(partialRes.usedLlm, true);
  assert.equal(partialRes.completedChunks, 2);
  assert.equal(partialRes.totalChunks, 3);
  assert.equal(partialRes.llmTranslatedCount, 14);
  assert.equal(partialRes.offlineFallbackCount, 3);
  assert.equal(partialRes.fallbackReason, 'timeout');
  assert.equal(partialRes.displayLabels.c1, '활짝 웃기');
  assert.equal(partialRes.displayLabels.c8, '달빛 망토');
  assert.equal(partialRes.displayLabels.c14, '불씨 날개');
  assert.equal(partialRes.displayLabels.c15, 'Special KeyTxt Badge');
  // Post-pass 6-mood inference runs across the full translated Korean corpus
  assert.equal(partialRes.moodBindings.happy?.expressionName, 'AuroraSmileV1');
  assert.equal(partialRes.moodBindings.shy?.expressionName, 'VelvetBlushV1');
  assert.equal(partialRes.moodBindings.sad?.expressionName, 'PhantomCryV1');
  assert.equal(partialRes.moodBindings.angry?.expressionName, 'CrimsonPoutV1');
  assert.equal(partialRes.moodBindings.surprised?.expressionName, 'StarShockV1');

  // 3) Toast formatter differentiates full success, partial success, timeout fallback, parse error, unavailable, cancel without forbidden terms or parentheses
  const forbiddenRe = /(본체|내장|분리\s*모듈|백엔드|프론트엔드|OTA|카트리지|슬롯|훅|무료|0크레딧|[()（）])/;
  const partialToast = formatGimmickTranslationToast(partialRes, 5);
  assert.equal(partialToast.tone, 'warning');
  assert.ok(partialToast.message.includes('14개'));
  assert.ok(partialToast.message.includes('3개'));
  assert.equal(forbiddenRe.test(partialToast.message), false);

  const fullToast = formatGimmickTranslationToast(
    {
      ...partialRes,
      completedChunks: 3,
      fallbackReason: undefined,
      offlineFallbackCount: 0,
      cjkRejectedCount: 0,
      remainingUntranslatedCount: 0,
    },
    5
  );
  assert.equal(fullToast.tone, 'success');
  assert.ok(fullToast.message.includes('14개'));
  assert.equal(forbiddenRe.test(fullToast.message), false);

  const parseErrToast = formatGimmickTranslationToast(
    {
      ...partialRes,
      usedLlm: false,
      completedChunks: 0,
      llmTranslatedCount: 0,
      offlineFallbackCount: 18,
      translatedCount: 10,
      fallbackReason: 'parse_error',
    },
    3
  );
  assert.equal(parseErrToast.tone, 'warning');
  assert.ok(parseErrToast.message.includes('형식'));
  assert.equal(forbiddenRe.test(parseErrToast.message), false);

  const cancelPartialToast = formatGimmickTranslationToast(
    { ...partialRes, aborted: true, fallbackReason: 'aborted' },
    5
  );
  assert.equal(cancelPartialToast.tone, 'warning');
  assert.ok(cancelPartialToast.message.includes('취소'));
  assert.ok(cancelPartialToast.message.includes('14개'));
  assert.equal(forbiddenRe.test(cancelPartialToast.message), false);

  // 4) Overlay CSS declares color-scheme: normal !important so Chromium never paints an opaque canvas behind dark-theme iframe
  const stylesCss = fs.readFileSync(path.join(rootDir, 'src', 'styles.css'), 'utf8');
  const overlayRuleMatch = stylesCss.match(
    /html\[data-companion-overlay="true"\][\s\S]*?\{([\s\S]*?)\}/
  );
  assert.ok(overlayRuleMatch, 'overlay CSS rule must exist in styles.css');
  assert.ok(
    /color-scheme\s*:\s*normal\s*!important/i.test(overlayRuleMatch[1]),
    'overlay CSS rule must force color-scheme: normal !important'
  );
  assert.ok(
    /background\s*:\s*transparent\s*!important/i.test(overlayRuleMatch[1]),
    'overlay CSS rule must force background: transparent !important'
  );
});

test('v1.3.7 regression 1: reasoning-safe maxTokens (>=1024), jsonSchema payload, thinking recovery, strict CJK/kana/echo validation, and 2nd-pass reinforcement retry', async () => {
  // 1) validateLlmTranslatedLabel strictly blocks CJK, Japanese kana, non-Hangul, key codes, source echo, and placeholders
  assert.equal(validateLlmTranslatedLabel('손 가리기', '捂手'), '손 가리기');
  assert.equal(validateLlmTranslatedLabel('捂手', '捂手'), null);
  assert.equal(validateLlmTranslatedLabel('捂 손', '捂手'), null);
  assert.equal(validateLlmTranslatedLabel('头 숨기기', '头隐藏'), null);
  assert.equal(validateLlmTranslatedLabel('ウインク', 'ウインク'), null);
  assert.equal(validateLlmTranslatedLabel('윙크 ッ', 'ウインク'), null);
  assert.equal(validateLlmTranslatedLabel('AstralHalo', 'AstralHalo'), null);
  assert.equal(validateLlmTranslatedLabel('F1', 'F1'), null);
  assert.equal(validateLlmTranslatedLabel('스페셜 F1', '스페셜_F1'), null);
  assert.equal(validateLlmTranslatedLabel('한국어 표시명', '捂手'), null);
  assert.equal(validateLlmTranslatedLabel('순수 한국어 버튼명', '捂手'), null);
  assert.equal(validateLlmTranslatedLabel('捂手 -> 손 가리기', '捂手'), '손 가리기');
  assert.equal(validateLlmTranslatedLabel('捂手 -> 捂 손', '捂手'), null);

  // 2) llm.chat receives maxTokens in [1024, 2048] and strict JSON Schema for numbered keys "1".."N"
  const capturedReqs = [];
  const sampleActions = [
    { id: 'd1', label: 'A', originalLabel: 'A', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'A' },
    { id: 'd2', label: 'B', originalLabel: 'B', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'B' },
    { id: 'd3', label: 'C', originalLabel: 'C', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'C' },
  ];
  const sampleExprs = sampleActions.map((a) => ({ name: a.expressionName, file: `${a.expressionName}.exp3.json` }));
  const sampleKeyEntries = parseGimmickKeyTxt('A 捂手\nB 头隐藏\nC 身体隐藏', 'key.txt');

  const schemaRes = await translatePackGimmickLabels({
    quickActions: sampleActions,
    expressions: sampleExprs,
    keyTxtEntries: sampleKeyEntries,
    llmChatFn: async (req) => {
      capturedReqs.push(req);
      return {
        text: JSON.stringify({
          '1': '손 가리기',
          '2': '머리 숨기기',
          '3': '몸 숨기기',
        }),
      };
    },
  });

  assert.equal(capturedReqs.length, 1);
  assert.ok(capturedReqs[0].maxTokens >= 1024 && capturedReqs[0].maxTokens <= 2048);
  assert.deepEqual(capturedReqs[0].jsonSchema, {
    type: 'object',
    properties: {
      '1': { type: 'string' },
      '2': { type: 'string' },
      '3': { type: 'string' },
    },
    required: ['1', '2', '3'],
    additionalProperties: false,
  });
  assert.equal(schemaRes.usedLlm, true);
  assert.equal(schemaRes.llmTranslatedCount, 3);
  assert.equal(schemaRes.cjkRejectedCount, 0);
  assert.equal(schemaRes.remainingUntranslatedCount, 0);
  assert.equal(schemaRes.fallbackReason, undefined);
  assert.equal(schemaRes.displayLabels.d1, '손 가리기');
  assert.equal(schemaRes.displayLabels.d2, '머리 숨기기');
  assert.equal(schemaRes.displayLabels.d3, '몸 숨기기');

  // 3) Reasoning model leaves res.text empty and puts JSON or strict `번호=한국어` inside res.thinking; CJK inside thinking is rejected
  const idxMap = new Map([
    ['1', 'd1'],
    ['2', 'd2'],
    ['3', 'd3'],
  ]);
  const allowed = new Set(['d1', 'd2', 'd3']);
  const rawMap = new Map([
    ['d1', '捂手'],
    ['d2', '头隐藏'],
    ['d3', '猫手'],
  ]);
  const rejectedFromThinking = [];
  const recoveredJson = tryRecoverLlmGimmickPayloadFromThinking(
    '1. 먼저 각 항목을 살펴봅니다.\n2. 최종 JSON:\n{"1": "손 가리기", "2": "头 숨기기", "3": "고양이 손"}',
    allowed,
    idxMap,
    rawMap,
    (key, _val, hasCjk) => rejectedFromThinking.push({ key, hasCjk })
  );
  assert.ok(recoveredJson);
  assert.equal(recoveredJson.labels.d1, '손 가리기');
  assert.equal(recoveredJson.labels.d2, undefined, '한자가 섞인 값은 thinking 복구에서도 거절되어야 함');
  assert.equal(recoveredJson.labels.d3, '고양이 손');
  assert.deepEqual(rejectedFromThinking, [{ key: 'd2', hasCjk: true }]);

  const recoveredLines = tryRecoverLlmGimmickPayloadFromThinking(
    '1. 분석 중입니다.\n2. 결과 정리:\n1=손 가리기\n2=머리 숨기기\n3=猫 손',
    allowed,
    idxMap,
    rawMap
  );
  assert.ok(recoveredLines);
  assert.equal(recoveredLines.labels.d1, '손 가리기');
  assert.equal(recoveredLines.labels.d2, '머리 숨기기');
  assert.equal(recoveredLines.labels.d3, undefined);

  // End-to-end res.text="" + res.thinking recovery inside translatePackGimmickLabels
  const thinkingRes = await translatePackGimmickLabels({
    quickActions: sampleActions,
    expressions: sampleExprs,
    keyTxtEntries: sampleKeyEntries,
    llmChatFn: async () => ({
      text: '',
      thinking: '생각 과정...\n{"1": "손 가리기", "2": "머리 숨기기", "3": "몸 숨기기"}',
    }),
  });
  assert.equal(thinkingRes.usedLlm, true);
  assert.equal(thinkingRes.llmTranslatedCount, 3);
  assert.equal(thinkingRes.remainingUntranslatedCount, 0);
  assert.equal(thinkingRes.displayLabels.d1, '손 가리기');
  assert.equal(thinkingRes.displayLabels.d2, '머리 숨기기');
  assert.equal(thinkingRes.displayLabels.d3, '몸 숨기기');

  // 4) jsonSchema provider error -> automatic single fallback to plain `번호=한국어` mode on the same chunk
  const fallbackReqs = [];
  const schemaErrorRes = await translatePackGimmickLabels({
    quickActions: sampleActions,
    expressions: sampleExprs,
    keyTxtEntries: sampleKeyEntries,
    llmChatFn: async (req) => {
      fallbackReqs.push({ hasSchema: Boolean(req.jsonSchema), maxTokens: req.maxTokens });
      if (req.jsonSchema) {
        throw new Error('response_format json_schema is not supported by provider');
      }
      return {
        text: '1=손 가리기\n2=머리 숨기기\n3=몸 숨기기',
      };
    },
  });
  assert.equal(fallbackReqs.length, 2);
  assert.equal(fallbackReqs[0].hasSchema, true);
  assert.equal(fallbackReqs[1].hasSchema, false);
  assert.ok(fallbackReqs[1].maxTokens >= 1024);
  assert.equal(schemaErrorRes.usedLlm, true);
  assert.equal(schemaErrorRes.llmTranslatedCount, 3);
  assert.equal(schemaErrorRes.remainingUntranslatedCount, 0);
  assert.equal(schemaErrorRes.fallbackReason, undefined);
  assert.equal(schemaErrorRes.displayLabels.d1, '손 가리기');

  // 4b) jsonSchema empty response (`text: ''`, `thinking: ''`) -> automatic single fallback to plain `번호=한국어` mode on the same chunk
  const emptyFallbackReqs = [];
  const schemaEmptyRes = await translatePackGimmickLabels({
    quickActions: sampleActions,
    expressions: sampleExprs,
    keyTxtEntries: sampleKeyEntries,
    llmChatFn: async (req) => {
      emptyFallbackReqs.push({ hasSchema: Boolean(req.jsonSchema), maxTokens: req.maxTokens });
      if (req.jsonSchema) {
        return { text: '', thinking: '' };
      }
      return { text: '1=손 가리기\n2=머리 숨기기\n3=몸 숨기기' };
    },
  });
  assert.equal(emptyFallbackReqs.length, 2);
  assert.equal(emptyFallbackReqs[0].hasSchema, true);
  assert.equal(emptyFallbackReqs[1].hasSchema, false);
  assert.equal(schemaEmptyRes.usedLlm, true);
  assert.equal(schemaEmptyRes.llmTranslatedCount, 3);
  assert.equal(schemaEmptyRes.remainingUntranslatedCount, 0);
  assert.equal(schemaEmptyRes.fallbackReason, undefined);

  // 4c) Dua 37-entry key.txt scenario: 15 offline-complete skipped, 22 unregistered CJK translated across 4 chunks via AI
  const offline15 = [
    '脸红', '开心', '哭泣', '生气', '惊讶', '默认', '黑脸', '流汗',
    '星星眼', '爱心眼', '外套关闭', '长发关闭', '猫耳开', '兔耳开', '！',
  ];
  const unregistered22 = [
    '捂手', '头隐藏', '身体隐藏', '眼泪', '猫手', '墨水瓶', '举牌子', '拿玩偶',
    '抱抱手', '贴脸手', '遮眼手', '眨左眼', '眨右眼', '歪头杀', '换发型', '换瞳色',
    '收翅膀', '展开翼', '戴耳机', '摘耳机', '抱茶杯', '放烟花',
  ];
  const dua37Raw = [...offline15, ...unregistered22];
  assert.equal(dua37Raw.length, 37);
  const dua37Keys = [
    ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
    ...Array.from({ length: 10 }, (_, i) => `N${i}`),
    ...'ABCDEFGHIJKLMNO'.split(''),
  ];
  assert.equal(dua37Keys.length, 37);
  const dua37KeyEntries = parseGimmickKeyTxt(
    dua37Keys.map((k, i) => `Ctrl+${k} ${dua37Raw[i]}`).join('\n'),
    'key.txt'
  );
  assert.equal(dua37KeyEntries.length, 37);
  const dua37Actions = dua37Keys.map((k) => ({
    id: `dua-${k}`,
    label: k,
    originalLabel: k,
    hotkeyHint: `Ctrl+${k}`,
    category: 'expression',
    controlType: 'toggle',
    source: 'expression',
    expressionName: k,
  }));
  const dua37Exprs = dua37Keys.map((k) => ({ name: k, file: `${k}.exp3.json` }));
  const dua37KoMap = {
    捂手: '손 가리기', 头隐藏: '머리 숨기기', 身体隐藏: '몸 숨기기', 眼泪: '눈물',
    猫手: '고양이 손', 墨水瓶: '잉크병', 举牌子: '팻말 들기', 拿玩偶: '인형 들기',
    抱抱手: '안아주기 손', 贴脸手: '볼에 손 대기', 遮眼手: '눈 가리기', 眨左眼: '왼쪽 윙크',
    眨右眼: '오른쪽 윙크', 歪头杀: '고개 갸웃', 换发型: '헤어 변경', 换瞳色: '눈동자 색 변경',
    收翅膀: '날개 접기', 展开翼: '날개 펼치기', 戴耳机: '헤드폰 쓰기', 摘耳机: '헤드폰 벗기',
    抱茶杯: '찻잔 안기', 放烟花: '불꽃놀이',
  };
  const dua37ChunkSizes = [];
  const dua37Res = await translatePackGimmickLabels({
    quickActions: dua37Actions,
    expressions: dua37Exprs,
    keyTxtEntries: dua37KeyEntries,
    llmChatFn: async (req) => {
      const lines = req.messages[0].content.split('\n');
      dua37ChunkSizes.push(lines.length);
      assert.ok(req.maxTokens >= 1024 && req.maxTokens <= 2048);
      assert.ok(req.jsonSchema && req.jsonSchema.type === 'object');
      const out = {};
      for (const line of lines) {
        const [num, raw] = line.split('=');
        out[num] = dua37KoMap[raw];
      }
      return { text: JSON.stringify(out) };
    },
  });
  assert.deepEqual(dua37ChunkSizes, [7, 7, 7, 1]);
  assert.equal(dua37Res.skippedResolvedCount, 15);
  assert.equal(dua37Res.llmTranslatedCount, 22);
  assert.equal(dua37Res.offlineFallbackCount, 15);
  assert.equal(dua37Res.translatedCount, 37);
  assert.equal(dua37Res.cjkRejectedCount, 0);
  assert.equal(dua37Res.remainingUntranslatedCount, 0);
  assert.equal(dua37Res.fallbackReason, undefined);
  assert.equal(formatGimmickTranslationToast(dua37Res, 6).tone, 'success');

  // 5) Pass 1 returns CJK/missing items -> Pass 2 reinforcement retry (chunkSize <= 4, maxTokens >= 1024) corrects them to pure Korean
  const sixUnregistered = ['捂手', '头隐藏', '身体隐藏', '眼泪', '猫手', '墨水瓶'];
  const sixActions = sixUnregistered.map((raw, idx) => ({
    id: `u${idx + 1}`,
    label: `K${idx + 1}`,
    originalLabel: `K${idx + 1}`,
    category: 'expression',
    controlType: 'toggle',
    source: 'expression',
    expressionName: `K${idx + 1}`,
  }));
  const sixExprs = sixActions.map((a) => ({ name: a.expressionName, file: `${a.expressionName}.exp3.json` }));
  const sixKeyEntries = parseGimmickKeyTxt(
    sixUnregistered.map((raw, idx) => `F${idx + 1} ${raw}`).join('\n'),
    'key.txt'
  );
  // Align action hotkeys to F1..F6
  sixActions.forEach((a, idx) => {
    a.hotkeyHint = `F${idx + 1}`;
  });

  const reinforceCalls = [];
  const progressMessages = [];
  const reinforceRes = await translatePackGimmickLabels({
    quickActions: sixActions,
    expressions: sixExprs,
    keyTxtEntries: sixKeyEntries,
    onProgress: (p) => progressMessages.push(p.message),
    llmChatFn: async (req) => {
      const lines = req.messages[0].content.split('\n');
      reinforceCalls.push({ count: lines.length, maxTokens: req.maxTokens, lines });
      if (reinforceCalls.length === 1) {
        // Pass 1: item 1 returns valid Korean, items 2..6 return CJK or missing
        return {
          text: JSON.stringify({
            '1': '손 가리기',
            '2': '头隐藏',
            '3': '身体 숨기기',
            '4': '眼泪',
          }),
        };
      }
      // Pass 2 reinforcement chunks (size <= 4) return clean Korean
      const map = {
        头隐藏: '머리 숨기기',
        身体隐藏: '몸 숨기기',
        眼泪: '눈물',
        猫手: '고양이 손',
        墨水瓶: '잉크병',
      };
      const out = {};
      for (const line of lines) {
        const [num, raw] = line.split('=');
        out[num] = map[raw] || '기타 기믹';
      }
      return { text: JSON.stringify(out) };
    },
  });

  assert.equal(reinforceCalls.length, 3, 'Pass 1 (1 chunk of 6) + Pass 2 (5 missing -> chunks of 4 + 1)');
  assert.equal(reinforceCalls[0].count, 6);
  assert.ok(reinforceCalls[1].count <= DEFAULT_GIMMICK_LLM_REINFORCE_CHUNK_SIZE);
  assert.ok(reinforceCalls[2].count <= DEFAULT_GIMMICK_LLM_REINFORCE_CHUNK_SIZE);
  assert.ok(reinforceCalls[1].maxTokens >= 1024 && reinforceCalls[2].maxTokens >= 1024);
  assert.ok(progressMessages.some((m) => m.includes('보강 번역 중')));
  assert.equal(reinforceRes.llmTranslatedCount, 6);
  assert.equal(reinforceRes.cjkRejectedCount, 0);
  assert.equal(reinforceRes.remainingUntranslatedCount, 0);
  assert.equal(reinforceRes.fallbackReason, undefined);
  assert.equal(reinforceRes.displayLabels.u1, '손 가리기');
  assert.equal(reinforceRes.displayLabels.u2, '머리 숨기기');
  assert.equal(reinforceRes.displayLabels.u3, '몸 숨기기');
  assert.equal(reinforceRes.displayLabels.u4, '눈물');
  assert.equal(reinforceRes.displayLabels.u5, '고양이 손');
  assert.equal(reinforceRes.displayLabels.u6, '잉크병');
  assert.equal(reinforceRes.moodBindings.sad?.expressionName, 'K4');
  assert.equal(formatGimmickTranslationToast(reinforceRes, 1).tone, 'success');
});

test('v1.3.7 regression 2: offline dict blocks half-mixed CJK+Korean, skips untranslated CJK from translatedCount, protects existing Korean, and forces warning toast on leftover CJK', async () => {
  // 1) Partially matched CJK words must return clean raw text instead of half-mixed `捂 손` / `头 숨기기`
  assert.equal(translateGimmickLabelOffline('捂手'), '捂手');
  assert.equal(translateGimmickLabelOffline('头隐藏'), '头隐藏');
  assert.equal(translateGimmickLabelOffline('身体隐藏'), '身体隐藏');
  assert.equal(translateGimmickLabelOffline('眼泪'), '眼泪');
  assert.equal(translateGimmickLabelOffline('猫手'), '猫手');
  // Fully matched offline phrases still translate cleanly
  assert.equal(translateGimmickLabelOffline('脸红'), '볼 붉히기');
  assert.equal(translateGimmickLabelOffline('外套关闭'), '겉옷 끄기');

  // 2) All 5 partial-match CJK entries are forwarded to LLM (not swallowed by offline dictionary),
  //    existing clean Korean labels are never overwritten, and persistent CJK failures force warning toast
  const actions = [
    { id: 'x1', label: 'F1', originalLabel: 'F1', hotkeyHint: 'F1', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'F1' },
    { id: 'x2', label: 'F2', originalLabel: 'F2', hotkeyHint: 'F2', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'F2' },
    { id: 'x3', label: 'F3', originalLabel: 'F3', hotkeyHint: 'F3', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'F3' },
    { id: 'x4', label: 'F4', originalLabel: 'F4', hotkeyHint: 'F4', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'F4' },
    { id: 'x5', label: 'F5', originalLabel: 'F5', hotkeyHint: 'F5', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'F5' },
    { id: 'x6', label: 'F6', originalLabel: 'F6', hotkeyHint: 'F6', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'F6' },
    { id: 'x7', label: 'F7', originalLabel: 'F7', hotkeyHint: 'F7', category: 'expression', controlType: 'toggle', source: 'expression', expressionName: 'F7' },
  ];
  const exprs = actions.map((a) => ({ name: a.expressionName, file: `${a.expressionName}.exp3.json` }));
  const keyEntries = parseGimmickKeyTxt(
    [
      'F1 捂手',
      'F2 头隐藏',
      'F3 身体隐藏',
      'F4 眼泪',
      'F5 猫手',
      'F6 脸红',
      'F7 未知道具',
    ].join('\n'),
    'key.txt'
  );

  const sentToLlm = [];
  const partialCjkRes = await translatePackGimmickLabels({
    quickActions: actions,
    expressions: exprs,
    keyTxtEntries: keyEntries,
    existingLabels: {
      x7: '이미 정해진 한글 이름',
      'expr:F7': '이미 정해진 한글 이름',
    },
    llmChatFn: async (req) => {
      sentToLlm.push(req.messages[0].content);
      // Translate F1 & F4 cleanly, keep returning CJK for F2, F3, F5 even on Pass 2
      const lines = req.messages[0].content.split('\n');
      const out = {};
      for (const line of lines) {
        const [num, raw] = line.split('=');
        if (raw === '捂手') out[num] = '손 가리기';
        else if (raw === '眼泪') out[num] = '눈물';
        else out[num] = raw; // Deliberately return CJK -> must be rejected!
      }
      return { text: JSON.stringify(out) };
    },
  });

  // Verify F1..F5 were sent to LLM while F6 (complete offline) & F7 (existing clean Korean) were skipped
  assert.ok(sentToLlm[0].includes('捂手'));
  assert.ok(sentToLlm[0].includes('头隐藏'));
  assert.ok(sentToLlm[0].includes('身体隐藏'));
  assert.ok(sentToLlm[0].includes('眼泪'));
  assert.ok(sentToLlm[0].includes('猫手'));
  assert.equal(sentToLlm[0].includes('脸红'), false);
  assert.equal(sentToLlm[0].includes('未知道具'), false);

  // Verify final labels: clean Korean for F1/F4/F6/F7, clean raw CJK (NO half-mixed) for F2/F3/F5
  assert.equal(partialCjkRes.displayLabels.x1, '손 가리기');
  assert.equal(partialCjkRes.displayLabels.x2, '头隐藏');
  assert.equal(partialCjkRes.displayLabels.x3, '身体隐藏');
  assert.equal(partialCjkRes.displayLabels.x4, '눈물');
  assert.equal(partialCjkRes.displayLabels.x5, '猫手');
  assert.equal(partialCjkRes.displayLabels.x6, '볼 붉히기');
  assert.equal(partialCjkRes.displayLabels.x7, '이미 정해진 한글 이름');

  // Verify honest accounting: only 2 LLM + 1 offline = 3 translatedCount (untranslated CJK F2/F3/F5 NOT counted!)
  assert.equal(partialCjkRes.llmTranslatedCount, 2);
  assert.equal(partialCjkRes.translatedCount, 3);
  assert.equal(partialCjkRes.cjkRejectedCount, 3);
  assert.equal(partialCjkRes.remainingUntranslatedCount, 3);
  assert.equal(partialCjkRes.fallbackReason, 'parse_error');

  // Toast MUST be warning, mention applied AI count & remaining untranslated count, and contain 0 forbidden words / parentheses
  const forbiddenRe = /(본체|내장|분리\s*모듈|백엔드|프론트엔드|백·프론트|OTA|카트리지|슬롯|훅|무료|0크레딧|[()（）])/;
  const warnToast = formatGimmickTranslationToast(partialCjkRes, 2);
  assert.equal(warnToast.tone, 'warning');
  assert.ok(warnToast.message.includes('AI 번역 2개'));
  assert.ok(warnToast.message.includes('미번역 3개'));
  assert.equal(forbiddenRe.test(warnToast.message), false);

  // Even when llmChatFn fails completely with 0 AI translations, untranslated CJK yields warning toast and honest counts
  const zeroAiRes = await translatePackGimmickLabels({
    quickActions: actions.slice(0, 6),
    expressions: exprs.slice(0, 6),
    keyTxtEntries: keyEntries,
    llmChatFn: async () => ({ text: '', thinking: '' }),
  });
  assert.equal(zeroAiRes.llmTranslatedCount, 0);
  assert.equal(zeroAiRes.translatedCount, 1, '오프라인 사전 완료 항목(脸红) 1개만 translatedCount에 집계되어야 함');
  assert.equal(zeroAiRes.remainingUntranslatedCount, 5);
  assert.equal(zeroAiRes.displayLabels.x1, '捂手');
  assert.equal(zeroAiRes.displayLabels.x2, '头隐藏');
  assert.equal(zeroAiRes.displayLabels.x6, '볼 붉히기');
  const zeroAiToast = formatGimmickTranslationToast(zeroAiRes, 1);
  assert.equal(zeroAiToast.tone, 'warning');
  assert.ok(zeroAiToast.message.includes('AI 번역 0개'));
  assert.ok(zeroAiToast.message.includes('미번역 5개'));
  assert.equal(forbiddenRe.test(zeroAiToast.message), false);
});

test('v1.3.8 regression 1: .physics3.json output param auto-exclusion and CJK/multilingual physics/chain/float/base/deform/loop noise filtering with watermark/switch protection', () => {
  const physicsJson = {
    Version: 3,
    PhysicsSettings: [
      {
        Id: 'PhysicsSetting1',
        Output: [
          { Destination: { Target: 'Parameter', Id: 'ParamPhysDriven1' } },
          { Destination: { Target: 'Parameter', Id: 'Param900' } },
        ],
      },
      {
        Id: 'PhysicsSetting2',
        Output: [
          { Destination: { Target: 'Parameter', Id: 'ParamSwitchButPhysicsDriven' } },
        ],
      },
    ],
  };

  const extracted = extractPhysicsOutputParamIdsFromText(JSON.stringify(physicsJson));
  assert.equal(extracted.has('ParamPhysDriven1'), true);
  assert.equal(extracted.has('Param900'), true);
  assert.equal(extracted.has('ParamSwitchButPhysicsDriven'), true);

  // Full ZIP parse end-to-end check with .physics3.json + pure .cdi3.json fallback model (no .exp3.json / no .vtube.json hotkeys)
  const model3 = {
    Version: 3,
    FileReferences: {
      Moc: 'cat.moc3',
      Textures: ['tex/texture_00.png'],
      Physics: 'cat.physics3.json',
      DisplayInfo: 'cat.cdi3.json',
    },
  };
  const cdi3 = {
    Version: 3,
    Parameters: [
      // Physics output driven -> MUST be excluded regardless of name (even switch-like name!)
      { Id: 'ParamPhysDriven1', Name: '猫耳' },
      { Id: 'Param900', Name: '可爱挂件' },
      { Id: 'ParamSwitchButPhysicsDriven', Name: '物理驱动开关' },
      // Chinese physics/chain/float/base/deform/loop ghost params (Param123 style) -> MUST be excluded
      { Id: 'Param101', Name: '裙链左1' },
      { Id: 'Param102', Name: '猫爪物理L1' },
      { Id: 'Param103', Name: '帽子底座1' },
      { Id: 'Param104', Name: '猫悬浮X' },
      { Id: 'Param105', Name: '大小变形水平X' },
      { Id: 'Param106', Name: '眼泪循环1' },
      { Id: 'Param107', Name: '头发飘动2' },
      { Id: 'Param108', Name: '衣摆惯性' },
      { Id: 'Param109', Name: '基座修正' },
      { Id: 'Param110', Name: '瞳孔收缩' },
      { Id: 'Param111', Name: 'FloatingChainOffset' },
      { Id: 'Param112', Name: 'HairDeformDamp' },
      // Legitimate explicit switches & watermark (even if name contains base/chain) -> MUST be kept!
      { Id: 'Param201', Name: '水印关闭' },
      { Id: 'Param202', Name: '底座隐藏' },
      { Id: 'Param203', Name: 'Watermark Base Toggle' },
      { Id: 'Param204', Name: '外套开关' },
    ],
  };

  const zipBytes = zipSync({
    'cat/cat.model3.json': utf8Bytes(JSON.stringify(model3)),
    'cat/cat.moc3': new Uint8Array([0x4d, 0x4f, 0x43, 0x33, 1, 2]),
    'cat/tex/texture_00.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    'cat/cat.physics3.json': utf8Bytes(JSON.stringify(physicsJson)),
    'cat/cat.cdi3.json': utf8Bytes(JSON.stringify(cdi3)),
  });

  const parsed = parseLive2dZipBytes(zipBytes);
  const actions = parsed.metadata.quickActions ?? [];
  const paramIds = new Set(actions.map((a) => a.parameterId).filter(Boolean));

  // Excluded physics outputs & noise params
  for (const excludedId of [
    'ParamPhysDriven1',
    'Param900',
    'ParamSwitchButPhysicsDriven',
    'Param101',
    'Param102',
    'Param103',
    'Param104',
    'Param105',
    'Param106',
    'Param107',
    'Param108',
    'Param109',
    'Param110',
    'Param111',
    'Param112',
  ]) {
    assert.equal(paramIds.has(excludedId), false, `${excludedId} must be excluded from quickActions`);
  }

  // Protected legitimate switches & watermark preserved in pure cdi3 fallback
  assert.equal(paramIds.has('Param201'), true, '水印关闭 must be kept');
  assert.equal(paramIds.has('Param202'), true, '底座隐藏 explicit switch must not be false-filtered by 底座');
  assert.equal(paramIds.has('Param203'), true, 'Watermark Base Toggle must not be false-filtered by base');
  assert.equal(paramIds.has('Param204'), true, '外套开关 must be kept');

  // Even in cdi3-only fallback mode (no vtube hotkeys, no .exp3.json), physics outputs and noise params stay excluded
  // while non-physics human-named Param123 is allowed as fallback
  const cdiOnlyActions = buildAutoLive2dQuickActions({
    cdi3Meta: parseCdi3JsonText(
      JSON.stringify({
        Version: 3,
        Parameters: [
          { Id: 'ParamPhysDriven1', Name: '物理输出项' },
          { Id: 'Param101', Name: '裙链左1' },
          { Id: 'Param104', Name: '猫悬浮X' },
          { Id: 'Param106', Name: '眼泪循环1' },
          { Id: 'Param301', Name: '自定义动作A' },
        ],
      })
    ),
    expressions: [],
    motionGroups: {},
    physicsOutputParamIds: extracted,
  });
  assert.deepEqual(
    cdiOnlyActions.map((a) => a.parameterId),
    ['Param301']
  );
});

test('v1.3.8 regression 2: vtube > exp3 > motion > cdi3 priority, no 64-item truncation (80+ items + 水印关闭), and 256 cap preservation', () => {
  // 1) Coexisting same-name .exp3.json and cdi3 param -> .exp3.json wins over cdi3
  const priorityActions = buildAutoLive2dQuickActions({
    vtsMeta: {
      hotkeys: [
        { id: 'hk-1', name: '爱心眼', action: 'ToggleExpression', file: 'heart.exp3.json', triggers: ['LeftControl', 'N1'] },
      ],
      parameterMappings: [],
    },
    expressions: [
      { name: 'heart', file: 'heart.exp3.json' },
      { name: '猫耳开关', file: '猫耳开关.exp3.json' },
      { name: '外套关闭', file: '外套关闭.exp3.json' },
    ],
    motionGroups: {
      WaveHand: ['motions/wave.motion3.json'],
    },
    cdi3Meta: parseCdi3JsonText(
      JSON.stringify({
        Version: 3,
        Parameters: [
          { Id: 'ParamHeart', Name: '爱心眼' },
          { Id: 'ParamCatEar', Name: '猫耳开关' },
          { Id: 'ParamCoat', Name: '外套关闭' },
          { Id: 'ParamWave', Name: 'WaveHand' },
          { Id: 'ParamExtraToggle', Name: '眼镜开关' },
        ],
      })
    ),
  });

  const heart = priorityActions.find((a) => a.label === '爱心眼');
  const catEar = priorityActions.find((a) => a.label === '猫耳开关');
  const coat = priorityActions.find((a) => a.label === '外套关闭');
  const wave = priorityActions.find((a) => a.label === 'WaveHand');
  const glasses = priorityActions.find((a) => a.label === '眼镜开关');

  assert.equal(heart?.source, 'vtube');
  assert.equal(catEar?.source, 'expression');
  assert.equal(catEar?.expressionName, '猫耳开关');
  assert.equal(catEar?.parameterId, undefined);
  assert.equal(coat?.source, 'expression');
  assert.equal(coat?.expressionName, '外套关闭');
  assert.equal(wave?.source, 'expression');
  assert.equal(wave?.motionGroup, 'WaveHand');
  // Raw cdi3 parameters must NOT leak into models that already have formal hotkeys/expressions
  assert.equal(glasses, undefined);
  assert.equal(priorityActions.some((a) => a.source === 'cdi3'), false);

  // 2) 85 real expressions/gimmicks + 水印关闭 -> ZERO 64-item truncation, watermark preserved & surfaced at top
  const manyExpressions = Array.from({ length: 85 }, (_, i) => ({
    name: `Gimmick_${String(i + 1).padStart(2, '0')}`,
    file: `exp/Gimmick_${String(i + 1).padStart(2, '0')}.exp3.json`,
  }));
  manyExpressions.push({ name: '水印关闭', file: 'exp/水印关闭.exp3.json' });

  const manyActions = buildAutoLive2dQuickActions({
    expressions: manyExpressions,
    motionGroups: {},
  });
  assert.equal(manyActions.length, 86, 'All 86 items (85 gimmicks + 水印关闭) must be preserved without 64-item cap');
  assert.equal(manyActions[0].label, '水印关闭', 'Watermark switch must be surfaced first for easy discovery');
  assert.equal(manyActions.some((a) => a.label === 'Gimmick 85'), true);

  // 3) Extreme overflow (> 256 items): watermark + vtube + exp3 preserved within 256 cap
  const overflowHotkeys = Array.from({ length: 10 }, (_, i) => ({
    id: `hk-ov-${i + 1}`,
    name: `Hotkey_${i + 1}`,
    action: 'ToggleExpression',
    file: `hk_${i + 1}.exp3.json`,
    triggers: ['Ctrl', `F${(i % 12) + 1}`],
  }));
  const overflowExprs = [
    ...Array.from({ length: 260 }, (_, i) => ({
      name: `Expr_${i + 1}`,
      file: `Expr_${i + 1}.exp3.json`,
    })),
    { name: '水印关闭', file: '水印关闭.exp3.json' },
  ];
  const overflowMotions = Object.fromEntries(
    Array.from({ length: 10 }, (_, i) => [`Motion_${i + 1}`, [`Motion_${i + 1}.motion3.json`]])
  );
  const overflowActions = buildAutoLive2dQuickActions({
    vtsMeta: { hotkeys: overflowHotkeys, parameterMappings: [] },
    expressions: overflowExprs,
    motionGroups: overflowMotions,
  });
  assert.equal(overflowActions.length, 256);
  assert.equal(overflowActions[0].label, '水印关闭', 'Watermark switch must survive >256 overflow cap');
  assert.equal(
    overflowActions.filter((a) => a.source === 'vtube').length,
    10,
    'All vtube hotkeys must be preserved under 256 cap'
  );
  assert.equal(
    overflowActions.filter((a) => a.source === 'expression' && a.expressionName).length,
    246,
    'Remaining slots up to 256 must be filled with formal .exp3.json expressions'
  );
});

test('v1.3.8 regression 3: focus-scoped PC keyboard shortcut matcher (Ctrl+0 / LeftControl+N0 Digit+Numpad, Ctrl+F1~F12, Ctrl+Q, repeat/unfocused/editable guards)', () => {
  const quickActions = [
    {
      id: 'act-wm',
      label: '워터마크 끄기',
      category: 'expression',
      controlType: 'toggle',
      source: 'vtube',
      expressionName: 'N0',
      hotkeyHint: 'LeftControl+N0',
    },
    {
      id: 'act-zero',
      label: '표정 5',
      category: 'expression',
      controlType: 'toggle',
      source: 'vtube',
      expressionName: 'N5',
      hotkeyHint: 'Ctrl+5',
    },
    ...Array.from({ length: 12 }, (_, i) => ({
      id: `act-f${i + 1}`,
      label: `표정 F${i + 1}`,
      category: 'expression',
      controlType: 'toggle',
      source: 'vtube',
      expressionName: `F${i + 1}`,
      hotkeyHint: `Ctrl+F${i + 1}`,
    })),
    {
      id: 'act-q',
      label: '고양이 귀',
      category: 'prop',
      controlType: 'toggle',
      source: 'vtube',
      expressionName: 'Q',
      hotkeyHint: 'Ctrl+Q',
    },
    {
      id: 'act-alt-shift',
      label: '모자 전환',
      category: 'outfit',
      controlType: 'toggle',
      source: 'vtube',
      expressionName: 'H',
      hotkeyHint: 'RightAlt+LeftShift+H',
    },
  ];

  // 1) LeftControl+N0 matches BOTH Digit0 and Numpad0 (and Ctrl+0 parses equivalently)
  const ctrl0Binding = parseHotkeyHint('Ctrl+0');
  assert.ok(ctrl0Binding);
  assert.equal(matchesHotkeyBinding(ctrl0Binding, { ctrlKey: true, code: 'Digit0', key: '0' }), true);
  assert.equal(matchesHotkeyBinding(ctrl0Binding, { ctrlKey: true, code: 'Numpad0', key: '0' }), true);

  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { ctrlKey: true, code: 'Digit0', key: '0' },
    })?.id,
    'act-wm'
  );
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { ctrlKey: true, code: 'Numpad0', key: 'Insert' },
    })?.id,
    'act-wm'
  );
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { ctrlKey: true, code: 'Numpad5', key: '5' },
    })?.id,
    'act-zero'
  );

  // 2) Ctrl+F1 through Ctrl+F12 exact matching
  for (let i = 1; i <= 12; i++) {
    const matched = findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { ctrlKey: true, code: `F${i}`, key: `F${i}` },
    });
    assert.equal(matched?.id, `act-f${i}`);
  }

  // 3) Ctrl+Q matches KeyQ even under Korean IME key='ㅂ', and RightAlt+LeftShift+H matches alt+shift+KeyH
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { ctrlKey: true, code: 'KeyQ', key: 'ㅂ' },
    })?.id,
    'act-q'
  );
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { altKey: true, shiftKey: true, code: 'KeyH', key: 'H' },
    })?.id,
    'act-alt-shift'
  );

  // 4) Unregistered combos or extra modifiers pass through untouched (return null)
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { ctrlKey: true, code: 'KeyC', key: 'c' },
    }),
    null
  );
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { ctrlKey: true, shiftKey: true, code: 'KeyQ', key: 'Q' },
    }),
    null
  );

  // 5) Guardrails: stageFocused=false, event.repeat=true, and editable targets (INPUT/TEXTAREA/contenteditable) NEVER trigger
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: false,
      quickActions,
      event: { ctrlKey: true, code: 'Digit0', key: '0' },
    }),
    null
  );
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { ctrlKey: true, code: 'Digit0', key: '0', repeat: true },
    }),
    null
  );
  assert.equal(isEditableKeyboardTarget({ tagName: 'INPUT' }), true);
  assert.equal(isEditableKeyboardTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isEditableKeyboardTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isEditableKeyboardTarget({ tagName: 'SECTION', isContentEditable: false }), false);
  for (const editableTarget of [
    { tagName: 'INPUT' },
    { tagName: 'TEXTAREA' },
    { tagName: 'DIV', isContentEditable: true },
  ]) {
    assert.equal(
      findMatchingQuickActionForKeyEvent({
        stageFocused: true,
        quickActions,
        event: { ctrlKey: true, code: 'KeyQ', key: 'q', target: editableTarget },
      }),
      null
    );
  }

  // 6) Verify StageCanvas wires tabIndex={0}, outline-none, Escape blur, and focus-scoped keydown handler
  const stageSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'StageCanvas.tsx'), 'utf8');
  assert.ok(stageSrc.includes('tabIndex={0}'), 'StageCanvas container must be focusable via tabIndex={0}');
  assert.ok(stageSrc.includes('outline-none'), 'StageCanvas container must suppress ugly focus outline');
  assert.ok(stageSrc.includes("e.key === 'Escape'"), 'StageCanvas must release focus on Escape');
  assert.ok(stageSrc.includes('findMatchingQuickActionForKeyEvent'), 'StageCanvas must use focus-scoped hotkey matcher');
});

test('v1.3.9 regression 1: zero raw cdi3 leakage on vtube/exp3 models, pure cdi3 fallback preserved, watermark top priority', () => {
  const cdi3Meta = parseCdi3JsonText(
    JSON.stringify({
      Version: 3,
      Parameters: [
        { Id: 'ParamPhysOut', Name: '物理输出耳' },
        { Id: 'ParamNoise', Name: '裙链左1' },
        { Id: 'ParamSwitch1', Name: '外套开关' },
        { Id: 'ParamWatermark', Name: '水印关闭' },
        { Id: 'ParamCustom1', Name: '自定义动作' },
      ],
    })
  );
  const physicsOutputs = new Set(['ParamPhysOut']);

  // 1) Model with .vtube.json hotkeys -> ZERO cdi3 params leaked
  const withVtube = buildAutoLive2dQuickActions({
    vtsMeta: {
      hotkeys: [
        { id: 'hk-1', name: '哭泣', action: 'ToggleExpression', file: 'cry.exp3.json', triggers: ['F6'] },
        { id: 'hk-wm', name: '水印关闭Watermark close', action: 'ToggleExpression', file: 'wm.exp3.json', triggers: ['F1'] },
      ],
      parameterMappings: [],
    },
    cdi3Meta,
    expressions: [],
    motionGroups: {},
    physicsOutputParamIds: physicsOutputs,
  });
  assert.equal(withVtube.length, 2);
  assert.equal(withVtube.some((a) => a.source === 'cdi3'), false);
  assert.equal(withVtube[0].label, '水印关闭Watermark close');

  // 2) Model with .exp3.json expressions only -> ZERO cdi3 params leaked
  const withExp3 = buildAutoLive2dQuickActions({
    cdi3Meta,
    expressions: [
      { name: '脸红', file: '脸红.exp3.json' },
      { name: '水印关闭', file: '水印关闭.exp3.json' },
    ],
    motionGroups: {},
    physicsOutputParamIds: physicsOutputs,
  });
  assert.equal(withExp3.length, 2);
  assert.equal(withExp3.some((a) => a.source === 'cdi3'), false);
  assert.equal(withExp3[0].label, '水印关闭');

  // 3) Pure .cdi3.json model (no vtube hotkeys & no exp3) -> fallback active with physics/noise exclusion & watermark first
  const pureCdi3 = buildAutoLive2dQuickActions({
    cdi3Meta,
    expressions: [],
    motionGroups: {},
    physicsOutputParamIds: physicsOutputs,
  });
  assert.deepEqual(
    pureCdi3.map((a) => a.parameterId),
    ['ParamWatermark', 'ParamSwitch1']
  );
  assert.equal(pureCdi3.every((a) => a.source === 'cdi3'), true);
});

test('v1.3.9 regression 2: VTS 2-key chords (Tab+N8, Tab+N0, Tab+D, Tab+A, Tab+N7), LeftControl+N0, chord prefix Tab guard, and human-friendly keycap formatting', () => {
  const quickActions = [
    {
      id: 'act-wm',
      label: '워터마크 끄기',
      category: 'expression',
      controlType: 'toggle',
      source: 'vtube',
      expressionName: 'N0',
      hotkeyHint: 'LeftControl+N0',
    },
    {
      id: 'act-tab-n8',
      label: '바보털 끄기',
      category: 'expression',
      controlType: 'toggle',
      source: 'vtube',
      expressionName: '呆毛关闭',
      hotkeyHint: 'Tab+N8',
    },
    {
      id: 'act-tab-n0',
      label: '고양이 입',
      category: 'expression',
      controlType: 'toggle',
      source: 'vtube',
      expressionName: '猫猫嘴',
      hotkeyHint: 'Tab+N0',
    },
    {
      id: 'act-tab-d',
      label: '특수 의상 끄기',
      category: 'outfit',
      controlType: 'toggle',
      source: 'vtube',
      expressionName: '束缚衣关闭',
      hotkeyHint: 'Tab+D',
    },
    {
      id: 'act-tab-a',
      label: '면봉 들기',
      category: 'prop',
      controlType: 'toggle',
      source: 'vtube',
      expressionName: '手势-棉花棒',
      hotkeyHint: 'Tab+A',
    },
    {
      id: 'act-tab-n7',
      label: '잔머리 끄기',
      category: 'outfit',
      controlType: 'toggle',
      source: 'vtube',
      expressionName: '碎发关闭',
      hotkeyHint: 'Tab+N7',
    },
    {
      id: 'act-single-d',
      label: 'D 키 반응',
      category: 'expression',
      controlType: 'toggle',
      source: 'vtube',
      expressionName: '按键D',
      hotkeyHint: 'D',
    },
  ];

  // 1) Parse VTS 2-key non-modifier chords cleanly
  const tabN8 = parseHotkeyHint('Tab+N8');
  assert.ok(tabN8);
  assert.equal(tabN8.keyTokens.length, 2);
  assert.deepEqual(tabN8.keyTokens[0].codes, ['Tab']);
  assert.deepEqual(tabN8.keyTokens[1].codes, ['Digit8', 'Numpad8']);

  // 2) Match Tab+N8 (both Digit8 and Numpad8), Tab+N0, Tab+D (beating bare D), Tab+A, Tab+N7
  const pressedTab = new Set(['Tab']);
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { code: 'Digit8', key: '8' },
      pressedCodes: pressedTab,
    })?.id,
    'act-tab-n8'
  );
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { code: 'Numpad8', key: '8' },
      pressedCodes: pressedTab,
    })?.id,
    'act-tab-n8'
  );
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { code: 'Numpad0', key: '0' },
      pressedCodes: pressedTab,
    })?.id,
    'act-tab-n0'
  );
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { code: 'KeyD', key: 'd' },
      pressedCodes: pressedTab,
    })?.id,
    'act-tab-d'
  );
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { code: 'KeyA', key: 'a' },
      pressedCodes: pressedTab,
    })?.id,
    'act-tab-a'
  );
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { code: 'Digit7', key: '7' },
      pressedCodes: pressedTab,
    })?.id,
    'act-tab-n7'
  );

  // Bare D triggers only when Tab is NOT held
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { code: 'KeyD', key: 'd' },
      pressedCodes: new Set(['KeyD']),
    })?.id,
    'act-single-d'
  );

  // LeftControl+N0 matches Digit0 and Numpad0 even when ControlLeft is in pressedCodes
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { ctrlKey: true, code: 'Digit0', key: '0' },
      pressedCodes: new Set(['ControlLeft', 'Digit0']),
    })?.id,
    'act-wm'
  );
  assert.equal(
    findMatchingQuickActionForKeyEvent({
      stageFocused: true,
      quickActions,
      event: { ctrlKey: true, code: 'Numpad0', key: '0' },
      pressedCodes: new Set(['ControlLeft', 'Numpad0']),
    })?.id,
    'act-wm'
  );

  // Tab chord prefix guard detects Tab on chord models (including repeat) and ignores Shift+Tab / non-chord models
  assert.equal(
    isRegisteredChordPrefixKey({
      stageFocused: true,
      quickActions,
      event: { code: 'Tab', key: 'Tab', repeat: false },
    }),
    true
  );
  assert.equal(
    isRegisteredChordPrefixKey({
      stageFocused: true,
      quickActions,
      event: { code: 'Tab', key: 'Tab', repeat: true },
    }),
    true
  );
  assert.equal(
    isRegisteredChordPrefixKey({
      stageFocused: true,
      quickActions,
      event: { code: 'Tab', key: 'Tab', shiftKey: true },
    }),
    false
  );
  assert.equal(
    isRegisteredChordPrefixKey({
      stageFocused: true,
      quickActions: [quickActions[0]],
      event: { code: 'Tab', key: 'Tab' },
    }),
    false
  );

  // 3) Human-friendly keycap display conversion
  assert.equal(formatHotkeyDisplay('LeftControl+N0'), 'Ctrl + 0');
  assert.equal(formatHotkeyDisplay('RightControl+N9'), 'Ctrl + 9');
  assert.equal(formatHotkeyDisplay('LeftAlt+RightShift+H'), 'Alt + Shift + H');
  assert.equal(formatHotkeyDisplay('RightAlt+LeftShift+Numpad5'), 'Alt + Shift + Num 5');
  assert.equal(formatHotkeyDisplay('Numpad0'), 'Num 0');
  assert.equal(formatHotkeyDisplay('Numpad9'), 'Num 9');
  assert.equal(formatHotkeyDisplay('Tab+N8'), 'Tab + 8');
  assert.equal(formatHotkeyDisplay('Tab+D'), 'Tab + D');
  assert.deepEqual(formatHotkeyKeycaps('LeftControl+N0'), ['Ctrl', '0']);
  assert.deepEqual(formatHotkeyKeycaps('Tab+N8'), ['Tab', '8']);
  assert.deepEqual(formatHotkeyKeycaps('LeftMouseButton'), []);
  assert.equal(formatHotkeyDisplay('LeftMouseButton'), '');
});

test('v1.3.9 regression 3: ignores SavedModelPosition corner offsets (x: -0.8, y: -0.8) on initial load while preserving user-saved viewerTransform', async () => {
  // 1) normalizeVtsInitialViewerTransform always ignores x/y corner offsets
  const centered = normalizeVtsInitialViewerTransform({ x: -0.8, y: -0.8, scale: 1 });
  assert.deepEqual(centered, { scale: 1, offsetX: 0, offsetY: 0 });

  // 2) Creating a Live2D pack with Dua-style corner SavedModelPosition does NOT persist corner offset into viewerTransform
  const driver = createMemoryStorageDriver();
  const storage = new CompanionStorageService(driver);
  const duaCornerZip = zipSync({
    'dua/Dua.model3.json': utf8Bytes(
      JSON.stringify({
        Version: 3,
        FileReferences: { Moc: 'Dua.moc3', Textures: ['tex.png'] },
      })
    ),
    'dua/Dua.moc3': new Uint8Array([0x4d, 0x4f, 0x43, 0x33, 1, 2]),
    'dua/tex.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    'dua/Dua.vtube.json': utf8Bytes(
      JSON.stringify({
        Name: 'Dua',
        SavedModelPosition: {
          Position: { x: -11.34, y: -2.96, z: 0 },
          Scale: { x: 1, y: 1, z: 1 },
        },
        Hotkeys: [],
      })
    ),
  });
  const parsed = parseLive2dZipBytes(duaCornerZip);
  assert.equal(parsed.metadata.vtsMeta?.initialTransform?.x, -0.8);
  assert.equal(parsed.metadata.vtsMeta?.initialTransform?.y, -0.8);

  const createdPack = await storage.createLive2dAvatarPack({
    name: 'Dua',
    zipBytes: duaCornerZip,
    archiveFileName: 'dua.zip',
    live2dMeta: parsed.metadata,
    moodBindings: parsed.suggestedMoodBindings,
  });
  assert.equal(
    createdPack.viewerTransform,
    undefined,
    'Initial import must not bake SavedModelPosition corner offsets into viewerTransform'
  );

  // 3) User drag/zoom saved into viewerTransform is preserved and restored intact
  const userCustomTransform = { scale: 1.35, offsetX: 0.14, offsetY: -0.09 };
  const updated = await storage.updateAvatarPackMeta(createdPack.id, {
    viewerTransform: userCustomTransform,
  });
  assert.deepEqual(updated?.viewerTransform, userCustomTransform);
  const reloaded = await storage.getAvatarPack(createdPack.id);
  assert.deepEqual(reloaded?.viewerTransform, userCustomTransform);

  // 4) Projection with default centered transform maps centered canvas origin cleanly to offsetX === 0
  const centeredProj = computeLive2dProjection({
    canvasInfo: { CanvasWidth: 2000, CanvasHeight: 2000, CanvasOriginX: 1000, CanvasOriginY: 1000, PixelsPerUnit: 1000 },
    viewportWidth: 412,
    viewportHeight: 800,
    viewerTransform: { scale: 1, offsetX: 0, offsetY: 0 },
  });
  assert.equal(centeredProj.offsetX, 0);
});

test('v1.3.9 regression 4: real model zip verification (A.雪芽2.0.zip & Dua\\dua.zip) when present locally', () => {
  const xueyaPath = path.resolve(rootDir, '..', '_model_inspect', 'A.雪芽2.0.zip');
  const duaPath = path.resolve(rootDir, '..', '_model_inspect', 'Dua', 'dua.zip');

  if (fs.existsSync(xueyaPath)) {
    const parsed = parseLive2dZipBytes(new Uint8Array(fs.readFileSync(xueyaPath)));
    const actions = parsed.metadata.quickActions ?? [];
    assert.equal(actions.some((a) => a.source === 'cdi3'), false, 'A.雪芽2.0.zip must have 0 cdi3 items');
    assert.equal(actions.length, 34, 'A.雪芽2.0.zip must produce 34 working quick actions');
    assert.match(actions[0].label, /水印|watermark|워터마크/i, 'Watermark switch must be surfaced first');
    const tabN8 = actions.find((a) => a.hotkeyHint === 'Tab+N8');
    assert.ok(tabN8, 'A.雪芽2.0.zip must retain Tab+N8 hotkey');
    assert.equal(formatHotkeyDisplay(tabN8.hotkeyHint), 'Tab + 8');
  }

  if (fs.existsSync(duaPath)) {
    const parsed = parseLive2dZipBytes(new Uint8Array(fs.readFileSync(duaPath)));
    const actions = parsed.metadata.quickActions ?? [];
    assert.equal(actions.some((a) => a.source === 'cdi3'), false, 'Dua/dua.zip must have 0 cdi3 items');
    assert.ok(
      actions.length >= 46 && actions.length <= 48,
      `Dua/dua.zip should have ~46-48 formal actions (got ${actions.length})`
    );
    const leftCtrlN0 = actions.find((a) => a.hotkeyHint === 'LeftControl+N0');
    assert.ok(leftCtrlN0, 'Dua/dua.zip must retain LeftControl+N0 hotkey');
    assert.equal(formatHotkeyDisplay(leftCtrlN0.hotkeyHint), 'Ctrl + 0');
    assert.deepEqual(
      normalizeVtsInitialViewerTransform(parsed.metadata.vtsMeta?.initialTransform),
      { scale: 1, offsetX: 0, offsetY: 0 }
    );
  }
});

test('v1.3.10 regression 1: Character Card V2/V3 & real PNG cards extract 10 lorebook entries, 3 alternateGreetings, and systemPrompt', () => {
  // 1) Synthetic Character Card V2 payload with 10 lorebook entries + 3 alternate greetings
  const syntheticV2 = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: '설아',
      description: '404 생츄어리의 스트리머 AI',
      personality: '밝고 장난기 많음',
      scenario: '옥탑방 스튜디오에서 대화 중',
      first_mes: '선생님! 드디어 오셨네요!',
      system_prompt: '항상 설아의 말투를 유지하세요.',
      alternate_greetings: ['대체 인사 1', '대체 인사 2', '대체 인사 3'],
      character_book: {
        name: '404 생츄어리',
        entries: Array.from({ length: 10 }, (_, idx) => ({
          id: `lore-${idx + 1}`,
          name: `로어 항목 ${idx + 1}`,
          keys: [`키워드${idx + 1}`],
          content: `세계관 본문 ${idx + 1}`,
          enabled: true,
          constant: idx === 0,
          insertion_order: 100 - idx * 5,
        })),
      },
    },
  };
  const normalizedV2 = normalizeCharacterCardPayload(syntheticV2, 'fallback');
  assert.equal(normalizedV2.name, '설아');
  assert.equal(normalizedV2.systemPrompt, '항상 설아의 말투를 유지하세요.');
  assert.equal(normalizedV2.lorebook?.length, 10);
  assert.equal(normalizedV2.lorebook?.[0]?.constant, true);
  assert.equal(normalizedV2.lorebook?.[0]?.alwaysActive, true);
  assert.equal(normalizedV2.lorebook?.[0]?.insertionOrder, 100);
  assert.deepEqual(normalizedV2.alternateGreetings, ['대체 인사 1', '대체 인사 2', '대체 인사 3']);

  // 2) Object-map character_book.entries with SillyTavern field aliases (key, keysecondary, selective, case_sensitive, disable, priority)
  const mappedEntries = normalizeLorebookEntries({
    entries: {
      '0': {
        uid: 42,
        comment: '비밀 규칙',
        key: '사탕, 간식',
        keysecondary: ['두아'],
        selective: true,
        case_sensitive: true,
        content: '딸기맛 사탕은 비상 서랍에 있다.',
        disable: false,
        priority: 88,
      },
      '1': {
        key: ['비활성'],
        content: '비활성 항목',
        disable: true,
        order: 10,
      },
    },
  });
  assert.equal(mappedEntries.length, 2);
  assert.equal(mappedEntries[0].id, '42');
  assert.equal(mappedEntries[0].name, '비밀 규칙');
  assert.deepEqual(mappedEntries[0].keys, ['사탕', '간식']);
  assert.deepEqual(mappedEntries[0].secondaryKeys, ['두아']);
  assert.equal(mappedEntries[0].selective, true);
  assert.equal(mappedEntries[0].caseSensitive, true);
  assert.equal(mappedEntries[0].enabled, true);
  assert.equal(mappedEntries[0].insertionOrder, 88);
  assert.equal(mappedEntries[1].enabled, false);
  assert.equal(mappedEntries[1].insertionOrder, 10);

  // 3) Real PNG character cards when present locally
  const seolaCardPath = path.resolve(rootDir, '..', '_model_inspect', 'seola_companion_card.png');
  const duaCardPath = path.resolve(rootDir, '..', '_model_inspect', 'dua_companion_card.png');

  for (const [cardPath, expectedName] of [
    [seolaCardPath, '설아'],
    [duaCardPath, '두아'],
  ]) {
    if (fs.existsSync(cardPath)) {
      const bytes = new Uint8Array(fs.readFileSync(cardPath));
      const rawJson = extractPngCardJson(bytes);
      assert.ok(rawJson, `${path.basename(cardPath)} must decode embedded V2 JSON`);
      const imported = normalizeCharacterCardPayload(rawJson, expectedName);
      assert.equal(imported.name, expectedName);
      assert.ok((imported.systemPrompt ?? '').length > 0, `${expectedName} must keep systemPrompt`);
      assert.equal(imported.lorebook?.length, 10, `${expectedName} card must extract all 10 lorebook entries`);
      assert.equal(imported.alternateGreetings?.length, 3, `${expectedName} card must extract 3 alternate greetings`);
      assert.equal(imported.lorebook?.[0]?.constant, true);
      assert.equal(imported.lorebook?.[0]?.alwaysActive, true);
    }
  }
});

test('v1.3.10 regression 2: parseCompanionLorebookJson parses standalone lorebook JSON and merges cleanly', () => {
  const standaloneJson = JSON.stringify({
    name: '테스트 단독 로어북',
    entries: [
      {
        id: 'lore-base',
        name: '기본 세계관',
        keys: ['아지트'],
        content: '비밀 아지트 설명',
        enabled: true,
        alwaysActive: true,
        insertionOrder: 100,
      },
      {
        id: 'lore-candy',
        name: '사탕 규칙',
        keys: ['사탕', '간식'],
        content: '딸기 사탕을 좋아한다.',
        enabled: true,
        insertion_order: 90,
      },
    ],
  });

  const parsed = parseCompanionLorebookJson(standaloneJson);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].id, 'lore-base');
  assert.equal(parsed[0].constant, true);
  assert.equal(parsed[1].insertionOrder, 90);

  // Invalid JSON throws descriptive error
  assert.throws(() => parseCompanionLorebookJson('{ invalid json'), /JSON/);

  // Merge updates matching id and appends new entry
  const merged = mergeLorebookEntries(parsed, [
    {
      id: 'lore-candy',
      name: '사탕 규칙 개정',
      keys: ['사탕'],
      content: '딸기 사탕은 하루 두 개까지.',
      enabled: true,
      constant: false,
      alwaysActive: false,
      insertionOrder: 92,
    },
    {
      id: 'lore-new',
      name: '신규 설정',
      keys: ['신규'],
      content: '새로 추가된 설정',
      enabled: true,
      constant: false,
      alwaysActive: false,
      insertionOrder: 50,
    },
  ]);
  assert.equal(merged.length, 3);
  assert.equal(merged.find((e) => e.id === 'lore-candy')?.name, '사탕 규칙 개정');
  assert.equal(merged.find((e) => e.id === 'lore-new')?.content, '새로 추가된 설정');

  // Real standalone sanctuary404_lorebook.json when present locally
  const realLorePath = path.resolve(rootDir, '..', '_model_inspect', 'sanctuary404_lorebook.json');
  if (fs.existsSync(realLorePath)) {
    const text = fs.readFileSync(realLorePath, 'utf8');
    const entries = parseCompanionLorebookJson(text);
    assert.equal(entries.length, 10, 'sanctuary404_lorebook.json must parse all 10 entries');
    assert.equal(entries[0].id, 'lore-sanctuary-404');
    assert.equal(entries[0].constant, true);
    assert.equal(entries[0].alwaysActive, true);
  }
});

test('v1.3.10 regression 3: selectActiveLorebookEntries, buildCompanionSystemPrompt, and runCompanionDialogueTurn inject lorebook by priority and bounds', async () => {
  const entries = [
    {
      id: 'lore-low',
      name: '낮은 우선순위 사탕',
      keys: ['사탕'],
      content: '낮은 우선순위 사탕 설명',
      enabled: true,
      constant: false,
      alwaysActive: false,
      insertionOrder: 40,
    },
    {
      id: 'lore-const',
      name: '상시 세계관',
      keys: ['무관한키'],
      content: '항상 유지되는 핵심 세계관',
      enabled: true,
      constant: true,
      alwaysActive: true,
      insertionOrder: 100,
    },
    {
      id: 'lore-high',
      name: '높은 우선순위 사탕',
      keys: ['Candy'],
      content: '대소문자 무시 사탕 설명',
      enabled: true,
      constant: false,
      alwaysActive: false,
      insertionOrder: 90,
    },
    {
      id: 'lore-selective',
      name: '선택적 로어',
      keys: ['비밀'],
      secondaryKeys: ['서랍'],
      selective: true,
      content: '비밀과 서랍이 모두 있어야 활성화',
      enabled: true,
      constant: false,
      alwaysActive: false,
      insertionOrder: 85,
    },
    {
      id: 'lore-case',
      name: '대소문자 구분 로어',
      keys: ['RGB'],
      caseSensitive: true,
      content: '대문자 RGB만 매칭',
      enabled: true,
      constant: false,
      alwaysActive: false,
      insertionOrder: 80,
    },
    {
      id: 'lore-disabled',
      name: '비활성 로어',
      keys: ['사탕'],
      content: '비활성이라 주입 금지',
      enabled: false,
      constant: true,
      alwaysActive: true,
      insertionOrder: 200,
    },
  ];

  // 1) No keyword match -> only constant active entry
  const constantOnly = selectActiveLorebookEntries(entries, '그냥 평범한 인사예요.');
  assert.deepEqual(
    constantOnly.map((e) => e.id),
    ['lore-const']
  );

  // 2) Keyword match with case-insensitive, selective, and case-sensitive filtering + descending insertionOrder
  const matched = selectActiveLorebookEntries(
    entries,
    '오늘 candy랑 사탕 먹고 비밀 얘기했는데 rgb는 소문자고 서랍도 열었어'
  );
  assert.deepEqual(
    matched.map((e) => e.id),
    ['lore-const', 'lore-high', 'lore-selective', 'lore-low']
  );

  // Selective misses when secondary key absent; caseSensitive matches on exact case
  const selectiveMiss = selectActiveLorebookEntries(entries, '비밀 얘기랑 RGB 조명');
  assert.deepEqual(
    selectiveMiss.map((e) => e.id),
    ['lore-const', 'lore-case']
  );

  // 3) Bounds: max 8 entries and max 3200 chars total
  const manyEntries = Array.from({ length: 12 }, (_, idx) => ({
    id: `bulk-${idx}`,
    name: `항목 ${idx}`,
    keys: [],
    content: '가'.repeat(500),
    enabled: true,
    constant: true,
    alwaysActive: true,
    insertionOrder: idx,
  }));
  const boundedByChars = selectActiveLorebookEntries(manyEntries, '');
  assert.ok(boundedByChars.length <= 8);
  const totalChars = boundedByChars.reduce((sum, e) => sum + e.content.length, 0);
  assert.ok(totalChars <= 3200, `Expected <= 3200 chars, got ${totalChars}`);
  assert.equal(boundedByChars[0].id, 'bulk-11', 'Highest insertionOrder must be first');

  const shortMany = Array.from({ length: 12 }, (_, idx) => ({
    id: `short-${idx}`,
    name: `짧은 ${idx}`,
    keys: [],
    content: `짧은 내용 ${idx}`,
    enabled: true,
    constant: true,
    alwaysActive: true,
    insertionOrder: idx,
  }));
  assert.equal(selectActiveLorebookEntries(shortMany, '').length, 8);

  // 4) buildCompanionSystemPrompt injects [세계관 및 로어북] below [추가 지침] in priority order
  const testChar = {
    id: 'char-seola',
    source: 'local',
    name: '설아',
    description: '스트리머 동반자',
    personality: '활발함',
    scenario: '스튜디오',
    firstMessage: '안녕!',
    systemPrompt: '설아 말투 유지',
    lorebook: entries,
    tags: [],
    createdAt: '',
    updatedAt: '',
  };

  const prompt = buildCompanionSystemPrompt({
    character: testChar,
    availableMoods: ['neutral', 'happy'],
    showInnerThought: true,
    memorySnippets: ['선생님과 어제 대화함'],
    recentText: '사탕이랑 candy 먹고 싶다',
  });

  const idxSys = prompt.indexOf('[추가 지침]');
  const idxLore = prompt.indexOf('[세계관 및 로어북]');
  const idxMem = prompt.indexOf('[참고 기억]');
  assert.ok(idxSys !== -1 && idxLore > idxSys && idxMem > idxLore);
  assert.ok(prompt.includes('항상 유지되는 핵심 세계관'));
  assert.ok(prompt.includes('대소문자 무시 사탕 설명'));
  assert.ok(prompt.includes('낮은 우선순위 사탕 설명'));
  assert.equal(prompt.includes('비활성이라 주입 금지'), false);
  assert.ok(
    prompt.indexOf('항상 유지되는 핵심 세계관') < prompt.indexOf('대소문자 무시 사탕 설명') &&
      prompt.indexOf('대소문자 무시 사탕 설명') < prompt.indexOf('낮은 우선순위 사탕 설명')
  );

  // 5) runCompanionDialogueTurn inspects up to last 6 history messages + userInput
  let capturedSystem = '';
  const prevWindow = globalThis.window;
  globalThis.window = {
    rona: {
      llm: {
        async chat(req) {
          capturedSystem = req.system || '';
          return { text: '{"mood":"happy","text":"좋아요!"}', model: 'mock', runtime: 'llama' };
        },
      },
    },
  };
  try {
    const history = [
      { id: 'm1', role: 'user', text: 'RGB 키워드는 7번째 이전 메시지', mood: 'neutral', createdAt: '' },
      { id: 'm2', role: 'assistant', text: '알겠어요', mood: 'neutral', createdAt: '' },
      { id: 'm3', role: 'user', text: '최근 6개 안에 있는 사탕 이야기', mood: 'neutral', createdAt: '' },
      { id: 'm4', role: 'assistant', text: '네', mood: 'neutral', createdAt: '' },
      { id: 'm5', role: 'user', text: '둘째', mood: 'neutral', createdAt: '' },
      { id: 'm6', role: 'assistant', text: '셋째', mood: 'neutral', createdAt: '' },
      { id: 'm7', role: 'user', text: '넷째', mood: 'neutral', createdAt: '' },
    ];
    await runCompanionDialogueTurn({
      character: testChar,
      history,
      userInput: '지금 뭐해?',
      availableMoods: ['neutral', 'happy'],
      showInnerThought: false,
      runtime: 'auto',
      temperature: 0.7,
      maxTokens: 200,
      useStreaming: false,
    });
    assert.ok(capturedSystem.includes('[세계관 및 로어북]'));
    assert.ok(capturedSystem.includes('항상 유지되는 핵심 세계관'));
    assert.ok(capturedSystem.includes('낮은 우선순위 사탕 설명'));
    assert.equal(capturedSystem.includes('대문자 RGB만 매칭'), false);
  } finally {
    globalThis.window = prevWindow;
  }
});
