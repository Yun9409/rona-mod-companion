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
  parseLive2dZipBytes,
} from '../src/avatars/live2dPackParser.ts';
import {
  buildIdleOutreachPrompt,
  evaluateIdleOutreachGuard,
  isWithinQuietHours,
  parseCompanionResponse,
  selectOutreachMemorySnippets,
  splitDialogueIntoQueue,
} from '../src/services/dialogueEngine.ts';
import {
  DEFAULT_TOUCH_COOLDOWN_MS,
  ReservedAvatarAdapter,
  computeTypingLipSyncLevel,
  evaluateAvatarTouchInteraction,
  getAvatarTypeSupportInfo,
  resolveAvatarTouchZone,
} from '../src/avatars/avatarAdapter.ts';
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
import { DEFAULT_STAGE_SETTINGS } from '../src/types/companion.ts';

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
  assert.equal(manifest.version, '1.2.0');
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
