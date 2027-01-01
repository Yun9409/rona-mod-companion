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
  parseCompanionResponse,
  splitDialogueIntoQueue,
} from '../src/services/dialogueEngine.ts';
import { getAvatarTypeSupportInfo } from '../src/avatars/avatarAdapter.ts';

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

  // 5) Reserved avatar types report Stage 3 guidance
  assert.equal(getAvatarTypeSupportInfo('spine').supported, false);
  assert.equal(getAvatarTypeSupportInfo('vrm').supported, false);
});

test('manifest.json: enforces 6 minimal permissions and excludes models permission', () => {
  const manifestPath = path.join(rootDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.schemaVersion, '1.0');
  assert.equal(manifest.id, 'rona-mod-companion');
  assert.equal(manifest.version, '1.0.0');
  assert.equal(manifest.entry, 'index.html');
  assert.equal(manifest.mode, 'workspace-tile');
  assert.equal(manifest.repo, 'Yun9409/rona-mod-companion');
  assert.equal(manifest.minBridgeVersion, '1.5.1');

  const expectedPermissions = ['llm', 'images', 'gallery', 'characters', 'memories', 'ui'];
  assert.deepEqual(manifest.permissions, expectedPermissions);
  assert.equal(manifest.permissions.includes('models'), false);
});
