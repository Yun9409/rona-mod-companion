import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Check,
  Download,
  FileText,
  FolderArchive,
  HardDrive,
  Image as ImageIcon,
  ImagePlus,
  Languages,
  Layers,
  Loader2,
  PackageOpen,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  Live2dPackValidationError,
  extractNormalizedLive2dZipIndex,
  listLive2dModelCandidatesFromIndex,
  parseLive2dFromZipIndex,
  parseLive2dZipBytes,
  type Live2dModelCandidate,
  type Live2dNormalizedZipIndex,
} from '../avatars/live2dPackParser.ts';
import { SpinePackValidationError, parseSpineZipBytes } from '../avatars/spinePackParser.ts';
import { VrmPackValidationError, parseVrmBytes } from '../avatars/vrmPackParser.ts';
import {
  AvatarPackTransferError,
  exportAvatarPackToZipBytes,
  importAvatarPackFromZipBytes,
  triggerAvatarPackDownload,
} from '../services/avatarPackTransfer.ts';
import { getCompanionStorage } from '../services/companionStorage.ts';
import {
  applyKeyTxtEntriesToQuickActions,
  decodeKeyTxtBytes,
  inferLive2dMoodBindingsFromLabels,
  parseGimmickKeyTxt,
  resolveExpressionDisplayLabel,
  resolveGimmickDisplayLabel,
  sanitizeGimmickDisplayLabel,
  translatePackGimmickLabels,
} from '../services/gimmickLabelService.ts';
import { generateExpressionVariant, resizeImageToSprite } from '../services/spriteGenerator.ts';
import {
  analyzeArchiveTextureOptimization,
  optimizeLive2dZipTextures,
  type TextureOptimizationReport,
} from '../services/textureOptimizer.ts';
import {
  AVATAR_PACK_OVERSIZE_BYTES,
  BUILT_IN_MOODS,
  formatMegabytes,
  getMoodLabel,
  type AvatarPackRecord,
  type AvatarType,
  type CompanionLlmRuntime,
  type CubismCoreMeta,
  type Live2dMoodBinding,
  type Live2dQuickAction,
  type SpineMoodBinding,
  type SpineRuntimeMeta,
  type StorageUsageSummary,
  type VrmMoodBinding,
} from '../types/companion.ts';

export interface AvatarRegistryModalProps {
  open: boolean;
  packs: AvatarPackRecord[];
  activeAvatarId: string | null;
  cubismCoreMeta: CubismCoreMeta | null;
  spineRuntimeMeta: SpineRuntimeMeta | null;
  storageSummary: StorageUsageSummary;
  llmRuntime?: CompanionLlmRuntime;
  onClose: () => void;
  onSelectAvatar: (packId: string) => void;
  onPacksChanged: () => Promise<void>;
  onOpenSettings: () => void;
  onToast: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
  onRequestConfirm: (opts: {
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  }) => void;
}

const AVATAR_TABS: ReadonlyArray<{ type: AvatarType; label: string }> = [
  { type: 'static', label: '정적 표정' },
  { type: 'live2d', label: 'Live2D' },
  { type: 'spine', label: 'Spine' },
  { type: 'vrm', label: 'VRM' },
];

const VRM_STANDARD_EXPRESSIONS = ['neutral', 'happy', 'relaxed', 'surprised', 'sad', 'angry'];

function formatAvatarTypeBadge(avatarType: AvatarType): string {
  switch (avatarType) {
    case 'live2d':
      return 'Live2D';
    case 'spine':
      return 'Spine';
    case 'vrm':
      return 'VRM';
    default:
      return '정적 표정';
  }
}

export const AvatarRegistryModal: React.FC<AvatarRegistryModalProps> = ({
  open,
  packs,
  activeAvatarId,
  cubismCoreMeta,
  spineRuntimeMeta,
  storageSummary,
  llmRuntime = 'auto',
  onClose,
  onSelectAvatar,
  onPacksChanged,
  onOpenSettings,
  onToast,
  onRequestConfirm,
}) => {
  const storage = useMemo(() => getCompanionStorage(), []);

  const [createTab, setCreateTab] = useState<AvatarType>('static');
  const [editingPackId, setEditingPackId] = useState<string | null>(null);

  // Static creation form
  const [newStaticName, setNewStaticName] = useState('');
  const [newStaticPrompt, setNewStaticPrompt] = useState('');
  const [customMoodKey, setCustomMoodKey] = useState('');
  const [customMoodLabel, setCustomMoodLabel] = useState('');

  // Variant generation options
  const [denoiseStrength, setDenoiseStrength] = useState(0.42);
  const [removeSolidBg, setRemoveSolidBg] = useState(true);
  const [generatingMood, setGeneratingMood] = useState<string | null>(null);
  const [genProgressText, setGenProgressText] = useState('');

  // Archive / Model import forms & pack transfer
  const [live2dName, setLive2dName] = useState('');
  const [spineName, setSpineName] = useState('');
  const [vrmName, setVrmName] = useState('');
  const [importingZip, setImportingZip] = useState(false);
  const [importingPackZip, setImportingPackZip] = useState(false);
  const [exportingPackId, setExportingPackId] = useState<string | null>(null);
  const [optimizingTextures, setOptimizingTextures] = useState(false);
  const [optimizeProgressText, setOptimizeProgressText] = useState('');
  const [optimizeFormat, setOptimizeFormat] = useState<'image/webp' | 'image/png'>('image/webp');
  const [pendingLive2dImport, setPendingLive2dImport] = useState<{
    fileName: string;
    zipBytes: Uint8Array;
    zipIndex: Live2dNormalizedZipIndex;
    candidates: Live2dModelCandidate[];
    selectedModelPath: string;
    referencedTexturePaths: string[];
    textureReport: TextureOptimizationReport;
  } | null>(null);
  const [quickActionsExpanded, setQuickActionsExpanded] = useState(false);
  const [translatingGimmicks, setTranslatingGimmicks] = useState(false);
  const [translateProgressText, setTranslateProgressText] = useState('');
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [editingActionDraft, setEditingActionDraft] = useState('');
  const [customQuickParamId, setCustomQuickParamId] = useState('');
  const [customQuickLabel, setCustomQuickLabel] = useState('');
  const [customQuickControl, setCustomQuickControl] = useState<'toggle' | 'slider'>('toggle');
  const [zipError, setZipError] = useState<string | null>(null);

  // Preview object URLs for active edited static pack
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const fileUploadMoodRef = useRef<string>('neutral');
  const translateAbortRef = useRef<AbortController | null>(null);
  const staticFileInputRef = useRef<HTMLInputElement | null>(null);
  const live2dZipInputRef = useRef<HTMLInputElement | null>(null);
  const spineZipInputRef = useRef<HTMLInputElement | null>(null);
  const vrmFileInputRef = useRef<HTMLInputElement | null>(null);
  const packImportInputRef = useRef<HTMLInputElement | null>(null);
  const live2dThumbInputRef = useRef<HTMLInputElement | null>(null);
  const keyTxtInputRef = useRef<HTMLInputElement | null>(null);

  const editingPack = useMemo(
    () => packs.find((p) => p.id === editingPackId) ?? null,
    [packs, editingPackId]
  );

  // Load previews for currently edited pack
  useEffect(() => {
    if (!open || !editingPack) {
      setPreviewUrls({});
      return;
    }
    let cancelled = false;
    const created: string[] = [];

    void (async () => {
      const next: Record<string, string> = {};
      if (editingPack.avatarType === 'static' && editingPack.expressions) {
        for (const [moodKey, expr] of Object.entries(editingPack.expressions)) {
          const loaded = await storage.readBlobBytes(expr.blobKey);
          if (!loaded || cancelled) continue;
          const url = URL.createObjectURL(new Blob([loaded.bytes.slice()], { type: loaded.mimeType }));
          created.push(url);
          next[moodKey] = url;
        }
      } else if (editingPack.thumbnailBlobKey) {
        const loaded = await storage.readBlobBytes(editingPack.thumbnailBlobKey);
        if (loaded && !cancelled) {
          const url = URL.createObjectURL(new Blob([loaded.bytes.slice()], { type: loaded.mimeType }));
          created.push(url);
          next.__thumb = url;
        }
      }
      if (!cancelled) {
        setPreviewUrls(next);
      } else {
        created.forEach((u) => URL.revokeObjectURL(u));
      }
    })();

    return () => {
      cancelled = true;
      created.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [open, editingPack, storage]);

  const handleCreateStaticPack = useCallback(async () => {
    const name = newStaticName.trim() || `정적 아바타 ${packs.length + 1}`;
    const created = await storage.createStaticAvatarPack({
      name,
      basePrompt: newStaticPrompt.trim(),
    });
    setNewStaticName('');
    setNewStaticPrompt('');
    setEditingPackId(created.id);
    onSelectAvatar(created.id);
    await onPacksChanged();
    onToast(`'${created.name}' 아바타를 만들었습니다.`, 'success');
  }, [newStaticName, newStaticPrompt, packs.length, storage, onSelectAvatar, onPacksChanged, onToast]);

  const handlePickFromGallery = useCallback(
    async (pack: AvatarPackRecord, moodKey: string, label: string) => {
      if (!window.rona?.gallery?.pick) {
        onToast('갤러리 선택 기능을 사용할 수 없는 환경입니다.', 'warning');
        return;
      }
      try {
        const picked = await window.rona.gallery.pick({
          title: `${label} 표정 이미지 선택`,
          subtitle: '표정으로 사용할 이미지를 골라 주세요.',
        });
        if (!picked?.dataUrl) return;
        const resized = await resizeImageToSprite(picked.dataUrl, {
          maxDimension: 1280,
          preferredMime: 'image/webp',
        });
        const updated = await storage.upsertStaticExpression({
          packId: pack.id,
          moodKey,
          label,
          bytes: resized.bytes,
          mimeType: resized.mimeType,
          width: resized.width,
          height: resized.height,
          source: 'gallery',
        });
        await onPacksChanged();
        if (updated.oversizeWarning) {
          onToast('아바타 전체 용량이 40MB를 초과했습니다. 이미지 크기 압축을 권장합니다.', 'warning');
        } else {
          onToast(`'${label}' 표정을 갤러리에서 불러왔습니다.`, 'success');
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : '갤러리 이미지를 불러오지 못했습니다.', 'error');
      }
    },
    [storage, onPacksChanged, onToast]
  );

  const handleUploadLocalFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !editingPack || editingPack.avatarType !== 'static') return;
      const moodKey = fileUploadMoodRef.current;
      const label = getMoodLabel(moodKey, editingPack.customMoodLabels);
      try {
        const preferredMime = file.type === 'image/png' ? 'image/png' : 'image/webp';
        const resized = await resizeImageToSprite(file, {
          maxDimension: 1280,
          preferredMime,
        });
        const updated = await storage.upsertStaticExpression({
          packId: editingPack.id,
          moodKey,
          label,
          bytes: resized.bytes,
          mimeType: resized.mimeType,
          width: resized.width,
          height: resized.height,
          source: 'upload',
        });
        await onPacksChanged();
        if (updated.oversizeWarning) {
          onToast('아바타 전체 용량이 40MB를 초과했습니다. 이미지 크기 압축을 권장합니다.', 'warning');
        } else {
          onToast(`'${label}' 표정 이미지를 저장했습니다.`, 'success');
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : '이미지 처리에 실패했습니다.', 'error');
      }
    },
    [editingPack, storage, onPacksChanged, onToast]
  );

  const handleGenerateVariant = useCallback(
    async (pack: AvatarPackRecord, moodKey: string, label: string) => {
      if (generatingMood) return;
      setGeneratingMood(moodKey);
      setGenProgressText('이미지 생성 준비 중...');
      try {
        // Use neutral expression (or any existing expression) as initImageDataUrl reference
        let initImageDataUrl: string | undefined;
        const refAsset =
          pack.expressions?.neutral ??
          (pack.expressions ? Object.values(pack.expressions)[0] : undefined);
        if (refAsset && refAsset.moodKey !== moodKey) {
          const loaded = await storage.readBlobBytes(refAsset.blobKey);
          if (loaded) {
            const blob = new Blob([loaded.bytes.slice()], { type: loaded.mimeType });
            const resizedRef = await resizeImageToSprite(blob, {
              maxDimension: 768,
              preferredMime: 'image/png',
            });
            initImageDataUrl = resizedRef.dataUrl;
          }
        }

        const result = await generateExpressionVariant({
          basePrompt: pack.basePrompt || pack.name,
          moodKey,
          moodLabel: label,
          initImageDataUrl,
          denoisingStrength: denoiseStrength,
          seed: pack.fixedSeed,
          removeSolidBackground: removeSolidBg,
          onProgress: (percent, phase) => {
            setGenProgressText(`${phase} ${Math.round(percent)}%`);
          },
        });

        await storage.updateAvatarPackMeta(pack.id, { fixedSeed: result.seed });
        const updated = await storage.upsertStaticExpression({
          packId: pack.id,
          moodKey,
          label,
          bytes: result.bytes,
          mimeType: result.mimeType,
          width: result.width,
          height: result.height,
          source: 'generated',
        });
        await onPacksChanged();
        if (updated.oversizeWarning) {
          onToast('아바타 전체 용량이 40MB를 초과했습니다. 이미지 크기 압축을 권장합니다.', 'warning');
        } else {
          onToast(`'${label}' 표정 변주를 생성해 등록했습니다.`, 'success');
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : '표정 이미지 생성에 실패했습니다.', 'error');
      } finally {
        setGeneratingMood(null);
        setGenProgressText('');
      }
    },
    [generatingMood, storage, denoiseStrength, removeSolidBg, onPacksChanged, onToast]
  );

  const handleAddCustomMood = useCallback(async () => {
    if (!editingPack || editingPack.avatarType !== 'static') return;
    const rawKey = customMoodKey.trim().toLowerCase().replace(/[^a-z0-9가-힣_-]/g, '');
    if (!rawKey) {
      onToast('추가할 표정 키를 입력해 주세요.', 'warning');
      return;
    }
    const nextLabels = {
      ...editingPack.customMoodLabels,
      [rawKey]: customMoodLabel.trim() || rawKey,
    };
    await storage.updateAvatarPackMeta(editingPack.id, { customMoodLabels: nextLabels });
    setCustomMoodKey('');
    setCustomMoodLabel('');
    await onPacksChanged();
    onToast(`커스텀 표정 '${nextLabels[rawKey]}' 항목을 추가했습니다.`, 'success');
  }, [editingPack, customMoodKey, customMoodLabel, storage, onPacksChanged, onToast]);

  const commitLive2dZipArchive = useCallback(
    async (
      rawZipBytes: Uint8Array,
      fileName: string,
      selectedModelPath?: string,
      shouldOptimize = false,
      preExtractedIndex?: Live2dNormalizedZipIndex,
      referencedTexturePaths?: string[]
    ) => {
      setImportingZip(true);
      setZipError(null);
      setOptimizeProgressText('');
      try {
        let finalZipBytes = rawZipBytes;
        let optimizedNotice = '';
        let parsed = preExtractedIndex
          ? parseLive2dFromZipIndex(preExtractedIndex, { modelJsonPath: selectedModelPath })
          : parseLive2dZipBytes(rawZipBytes, { modelJsonPath: selectedModelPath });

        if (shouldOptimize) {
          setOptimizingTextures(true);
          try {
            const targetTextures = referencedTexturePaths ?? parsed.metadata.texturePaths;
            const optRes = await optimizeLive2dZipTextures(preExtractedIndex ?? rawZipBytes, {
              maxDimension: 2048,
              format: optimizeFormat,
              quality: 0.88,
              originalByteLength: rawZipBytes.byteLength,
              modelJsonPath: parsed.metadata.modelJsonPath,
              referencedTexturePaths: targetTextures,
              onProgress: (done, total) => {
                setOptimizeProgressText(`텍스처 최적화 ${done} / ${total}`);
              },
            });
            finalZipBytes = optRes.zipBytes;
            parsed = parseLive2dZipBytes(finalZipBytes, {
              modelJsonPath: parsed.metadata.modelJsonPath,
            });
            if (optRes.resizedCount > 0 || optRes.convertedCount > 0) {
              optimizedNotice = ` 텍스처 ${optRes.updatedPaths.length}장을 최대 2048px로 최적화해 ${formatMegabytes(optRes.savedBytes)}를 절감했습니다.`;
            }
          } finally {
            setOptimizingTextures(false);
            setOptimizeProgressText('');
          }
        }

        let thumbBytes: Uint8Array | undefined;
        let thumbMime: string | undefined;
        if (parsed.thumbnailCandidate) {
          try {
            const rawBlob = new Blob([parsed.thumbnailCandidate.bytes.slice()], {
              type: parsed.thumbnailCandidate.mimeType,
            });
            const resizedThumb = await resizeImageToSprite(rawBlob, {
              maxDimension: 640,
              preferredMime: 'image/webp',
            });
            thumbBytes = resizedThumb.bytes;
            thumbMime = resizedThumb.mimeType;
          } catch {
            thumbBytes = parsed.thumbnailCandidate.bytes;
            thumbMime = parsed.thumbnailCandidate.mimeType;
          }
        }

        const fallbackDisplayName =
          parsed.metadata.vtsMeta?.modelName?.trim() ||
          fileName.replace(/\.zip$/i, '');

        const created = await storage.createLive2dAvatarPack({
          name: live2dName.trim() || fallbackDisplayName,
          zipBytes: finalZipBytes,
          archiveFileName: fileName,
          live2dMeta: parsed.metadata,
          moodBindings: parsed.suggestedMoodBindings,
          thumbnailBytes: thumbBytes,
          thumbnailMimeType: thumbMime,
        });

        setLive2dName('');
        setPendingLive2dImport(null);
        setEditingPackId(created.id);
        onSelectAvatar(created.id);
        await onPacksChanged();

        if (created.totalBytes > AVATAR_PACK_OVERSIZE_BYTES) {
          onToast(
            `Live2D 팩 크기가 40MB를 초과합니다. 텍스처 최적화 기능으로 재압축하면 더 쾌적하게 동작합니다.${optimizedNotice}`,
            'warning'
          );
        } else if (!cubismCoreMeta) {
          onToast(
            `'${created.name}' 등록 완료! 실시간 재생을 위해 설정에서 Live2D 코어 파일을 등록해 주세요.${optimizedNotice}`,
            'info'
          );
        } else {
          onToast(`'${created.name}' Live2D 아바타를 등록했습니다.${optimizedNotice}`, 'success');
        }
      } catch (err) {
        const msg =
          err instanceof Live2dPackValidationError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Live2D 압축 팩 검증에 실패했습니다.';
        if (err instanceof Live2dPackValidationError) {
          setPendingLive2dImport(null);
        }
        setZipError(msg);
        onToast(msg, 'error');
      } finally {
        setImportingZip(false);
        setOptimizingTextures(false);
        setOptimizeProgressText('');
      }
    },
    [live2dName, optimizeFormat, storage, onSelectAvatar, onPacksChanged, cubismCoreMeta, onToast]
  );

  const handleImportLive2dZip = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setImportingZip(true);
      setPendingLive2dImport(null);
      setZipError(null);
      try {
        const zipBytes = new Uint8Array(await file.arrayBuffer());
        const zipIndex = extractNormalizedLive2dZipIndex(zipBytes);
        const candidates = listLive2dModelCandidatesFromIndex(zipIndex);
        if (candidates.length === 0) {
          throw new Live2dPackValidationError(
            'MISSING_MODEL3',
            '압축 파일 안에서 .model3.json 설정 파일을 찾을 수 없습니다.'
          );
        }

        // Validate candidate model structure BEFORE showing any optimization warning card
        const initialModelPath = candidates[0].modelJsonPath;
        const parsedPreview = parseLive2dFromZipIndex(zipIndex, {
          modelJsonPath: initialModelPath,
        });

        const textureReport = analyzeArchiveTextureOptimization(
          zipIndex.files,
          zipBytes.byteLength,
          {
            maxDimension: 2048,
            referencedTexturePaths: parsedPreview.metadata.texturePaths,
          }
        );

        if (candidates.length > 1 || textureReport.needsOptimization) {
          setPendingLive2dImport({
            fileName: file.name,
            zipBytes,
            zipIndex,
            candidates,
            selectedModelPath: parsedPreview.metadata.modelJsonPath,
            referencedTexturePaths: parsedPreview.metadata.texturePaths,
            textureReport,
          });
          setImportingZip(false);
          return;
        }

        await commitLive2dZipArchive(
          zipBytes,
          file.name,
          parsedPreview.metadata.modelJsonPath,
          false,
          zipIndex,
          parsedPreview.metadata.texturePaths
        );
      } catch (err) {
        const msg =
          err instanceof Live2dPackValidationError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Live2D 압축 팩 검증에 실패했습니다.';
        setPendingLive2dImport(null);
        setZipError(msg);
        onToast(msg, 'error');
        setImportingZip(false);
      }
    },
    [commitLive2dZipArchive, onToast]
  );

  const handleSelectPendingLive2dCandidate = useCallback(
    (modelJsonPath: string) => {
      setZipError(null);
      setPendingLive2dImport((prev) => {
        if (!prev) return null;
        try {
          const parsed = parseLive2dFromZipIndex(prev.zipIndex, { modelJsonPath });
          const textureReport = analyzeArchiveTextureOptimization(
            prev.zipIndex.files,
            prev.zipBytes.byteLength,
            {
              maxDimension: 2048,
              referencedTexturePaths: parsed.metadata.texturePaths,
            }
          );
          return {
            ...prev,
            selectedModelPath: parsed.metadata.modelJsonPath,
            referencedTexturePaths: parsed.metadata.texturePaths,
            textureReport,
          };
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : '선택한 모델 구성을 해석하지 못했습니다.';
          setZipError(msg);
          return { ...prev, selectedModelPath: modelJsonPath };
        }
      });
    },
    []
  );

  const handleOptimizeExistingLive2dPack = useCallback(
    async (pack: AvatarPackRecord) => {
      if (!pack.archiveBlobKey || optimizingTextures) return;
      setOptimizingTextures(true);
      setOptimizeProgressText('');
      try {
        const rec = await storage.readBlobBytes(pack.archiveBlobKey);
        if (!rec) {
          throw new Error('원본 Live2D 압축 데이터를 찾지 못했습니다.');
        }
        const optRes = await optimizeLive2dZipTextures(rec.bytes, {
          maxDimension: 2048,
          format: optimizeFormat,
          quality: 0.88,
          modelJsonPath: pack.live2dMeta?.modelJsonPath,
          referencedTexturePaths: pack.live2dMeta?.texturePaths,
          onProgress: (done, total) => {
            setOptimizeProgressText(`텍스처 최적화 ${done} / ${total}`);
          },
        });
        if (optRes.updatedPaths.length === 0) {
          onToast('모든 텍스처가 이미 2048px 이하 최적 크기입니다.', 'info');
          return;
        }
        const reparsed = parseLive2dZipBytes(optRes.zipBytes, {
          modelJsonPath: pack.live2dMeta?.modelJsonPath,
        });
        await storage.replaceLive2dArchiveZip(pack.id, optRes.zipBytes, reparsed.metadata);
        await onPacksChanged();
        onToast(
          `텍스처 ${optRes.updatedPaths.length}장을 최적화해 ${formatMegabytes(optRes.savedBytes)}를 줄였습니다.`,
          'success'
        );
      } catch (err) {
        onToast(err instanceof Error ? err.message : '텍스처 최적화에 실패했습니다.', 'error');
      } finally {
        setOptimizingTextures(false);
        setOptimizeProgressText('');
      }
    },
    [optimizingTextures, optimizeFormat, storage, onPacksChanged, onToast]
  );

  const handleResetLive2dBindings = useCallback(
    async (pack: AvatarPackRecord) => {
      if (!pack.archiveBlobKey) return;
      try {
        const rec = await storage.readBlobBytes(pack.archiveBlobKey);
        if (!rec) {
          throw new Error('원본 압축 데이터를 읽을 수 없습니다.');
        }
        const reparsed = parseLive2dZipBytes(rec.bytes, {
          modelJsonPath: pack.live2dMeta?.modelJsonPath,
        });
        await storage.updateAvatarPackMeta(pack.id, {
          live2dMeta: reparsed.metadata,
          moodBindings: reparsed.suggestedMoodBindings,
          live2dQuickActions: reparsed.metadata.quickActions ?? [],
          gimmickDisplayLabels: reparsed.metadata.suggestedGimmickLabels ?? {},
        });
        setEditingActionId(null);
        setEditingActionDraft('');
        await onPacksChanged();
        onToast('표정·모션 매핑과 자동 빠른 액션을 초기값으로 복원했습니다.', 'success');
      } catch (err) {
        onToast(err instanceof Error ? err.message : '매핑 초기화에 실패했습니다.', 'error');
      }
    },
    [storage, onPacksChanged, onToast]
  );

  // Abort any in-flight gimmick translation when modal closes or unmounts
  useEffect(() => {
    if (!open) {
      translateAbortRef.current?.abort();
    }
    return () => {
      translateAbortRef.current?.abort();
    };
  }, [open]);

  const handleCancelTranslateLive2dGimmicks = useCallback(() => {
    translateAbortRef.current?.abort();
  }, []);

  const handleTranslateLive2dGimmicks = useCallback(
    async (pack: AvatarPackRecord) => {
      if (!pack.live2dMeta || translatingGimmicks) return;
      const controller = new AbortController();
      translateAbortRef.current = controller;
      setTranslatingGimmicks(true);
      setTranslateProgressText('기믹 이름 번역 중');
      try {
        const actions = pack.live2dQuickActions ?? pack.live2dMeta.quickActions ?? [];
        const res = await translatePackGimmickLabels({
          quickActions: actions,
          expressions: pack.live2dMeta.expressions,
          motionGroups: pack.live2dMeta.motionGroups,
          existingLabels: pack.gimmickDisplayLabels,
          existingBindings: pack.moodBindings,
          keyTxtEntries: pack.live2dMeta.keyTxtEntries,
          cdi3ParameterDisplayNames: pack.live2dMeta.cdi3Meta?.parameterDisplayNames,
          runtime: llmRuntime,
          signal: controller.signal,
          onProgress: (progress) => {
            setTranslateProgressText(
              `기믹 이름 번역 중 ${progress.currentChunk}/${progress.totalChunks}`
            );
          },
        });
        await storage.updateAvatarPackMeta(pack.id, {
          gimmickDisplayLabels: res.displayLabels,
          moodBindings: res.moodBindings,
        });
        await onPacksChanged();
        const mappedMoodCount = Object.values(res.moodBindings).filter(
          (b) => Boolean(b?.expressionName || b?.motionGroup)
        ).length;
        if (res.fallbackReason === 'aborted') {
          onToast(
            '기믹 이름 번역을 취소했습니다. 기존 표시명과 오프라인 결과를 유지합니다.',
            'warning'
          );
        } else if (res.fallbackReason === 'timeout') {
          onToast(
            `AI 응답 시간이 초과되어 오프라인 사전으로 전환했습니다. 기믹 ${res.translatedCount}개와 감정 ${mappedMoodCount}종을 반영했습니다.`,
            'warning'
          );
        } else if (res.usedLlm) {
          onToast(
            `AI 번역으로 기믹 ${res.translatedCount}개 표시명을 반영하고 대화 감정 ${mappedMoodCount}종을 자동 매핑했습니다.`,
            'success'
          );
        } else {
          onToast(
            `오프라인 사전으로 기믹 ${res.translatedCount}개 표시명을 반영하고 대화 감정 ${mappedMoodCount}종을 자동 매핑했습니다.`,
            'success'
          );
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : '기믹 이름 번역에 실패했습니다.', 'error');
      } finally {
        if (translateAbortRef.current === controller) {
          translateAbortRef.current = null;
        }
        setTranslatingGimmicks(false);
        setTranslateProgressText('');
      }
    },
    [translatingGimmicks, llmRuntime, storage, onPacksChanged, onToast]
  );

  const handleImportKeyTxtFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !editingPack || editingPack.avatarType !== 'live2d' || !editingPack.live2dMeta) {
        return;
      }
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const text = decodeKeyTxtBytes(bytes);
        const entries = parseGimmickKeyTxt(text, file.name);
        if (entries.length === 0) {
          onToast('단축키 설명 파일에서 인식 가능한 항목을 찾지 못했습니다.', 'warning');
          return;
        }
        const actions =
          editingPack.live2dQuickActions ?? editingPack.live2dMeta.quickActions ?? [];
        const applied = applyKeyTxtEntriesToQuickActions({
          quickActions: actions,
          expressions: editingPack.live2dMeta.expressions,
          entries,
          existingLabels: editingPack.gimmickDisplayLabels,
          cdi3ParameterDisplayNames: editingPack.live2dMeta.cdi3Meta?.parameterDisplayNames,
        });
        const mergedEntries = [...entries];
        const seenMerged = new Set(
          entries.map((item) => `${item.normalizedHotkey}|${item.rawDescription.toLowerCase()}`)
        );
        for (const prev of editingPack.live2dMeta.keyTxtEntries ?? []) {
          const dedup = `${prev.normalizedHotkey}|${prev.rawDescription.toLowerCase()}`;
          if (!seenMerged.has(dedup)) {
            seenMerged.add(dedup);
            mergedEntries.push(prev);
          }
        }
        const prevDetectedFiles = editingPack.live2dMeta.detectedKeyTxtFiles ?? [];
        const nextDetectedFiles = prevDetectedFiles.includes(file.name)
          ? prevDetectedFiles
          : [...prevDetectedFiles, file.name];
        const nextBindings = inferLive2dMoodBindingsFromLabels({
          expressions: editingPack.live2dMeta.expressions,
          motionGroups: editingPack.live2dMeta.motionGroups,
          quickActions: applied.quickActions,
          displayLabels: applied.displayLabels,
          keyTxtEntries: mergedEntries,
          existingBindings: editingPack.moodBindings,
          overwriteExisting: false,
        });
        await storage.updateAvatarPackMeta(editingPack.id, {
          live2dMeta: {
            ...editingPack.live2dMeta,
            keyTxtEntries: mergedEntries,
            detectedKeyTxtFiles: nextDetectedFiles,
          },
          live2dQuickActions: applied.quickActions,
          gimmickDisplayLabels: applied.displayLabels,
          moodBindings: nextBindings,
        });
        await onPacksChanged();
        const mappedMoodCount = Object.values(nextBindings).filter(
          (b) => Boolean(b?.expressionName || b?.motionGroup)
        ).length;
        onToast(
          `'${file.name}'에서 ${entries.length}건 해석 · ${applied.matchedCount}개 기믹과 감정 ${mappedMoodCount}종에 반영했습니다.`,
          'success'
        );
      } catch (err) {
        onToast(
          err instanceof Error ? err.message : '단축키 설명 파일을 불러오지 못했습니다.',
          'error'
        );
      }
    },
    [editingPack, storage, onPacksChanged, onToast]
  );

  const handleSaveInlineGimmickLabel = useCallback(
    async (pack: AvatarPackRecord, action: Live2dQuickAction, nextRaw: string) => {
      const cleaned = sanitizeGimmickDisplayLabel(nextRaw);
      if (!cleaned) {
        onToast('표시 이름을 입력해 주세요.', 'warning');
        return;
      }
      const nextLabels: Record<string, string> = {
        ...pack.gimmickDisplayLabels,
        [action.id]: cleaned,
      };
      if (action.expressionName) {
        nextLabels[`expr:${action.expressionName}`] = cleaned;
      }
      const nextBindings = pack.live2dMeta
        ? inferLive2dMoodBindingsFromLabels({
            expressions: pack.live2dMeta.expressions,
            motionGroups: pack.live2dMeta.motionGroups,
            quickActions: pack.live2dQuickActions ?? pack.live2dMeta.quickActions ?? [],
            displayLabels: nextLabels,
            existingBindings: pack.moodBindings,
            overwriteExisting: false,
          })
        : pack.moodBindings;
      await storage.updateAvatarPackMeta(pack.id, {
        gimmickDisplayLabels: nextLabels,
        ...(nextBindings ? { moodBindings: nextBindings } : {}),
      });
      setEditingActionId(null);
      setEditingActionDraft('');
      await onPacksChanged();
      onToast(`'${cleaned}' 표시 이름을 저장했습니다.`, 'success');
    },
    [storage, onPacksChanged, onToast]
  );

  const handleResetInlineGimmickLabel = useCallback(
    async (pack: AvatarPackRecord, action: Live2dQuickAction) => {
      const nextLabels: Record<string, string> = { ...pack.gimmickDisplayLabels };
      delete nextLabels[action.id];
      if (action.expressionName) {
        delete nextLabels[`expr:${action.expressionName}`];
      }
      await storage.updateAvatarPackMeta(pack.id, {
        gimmickDisplayLabels: nextLabels,
      });
      if (editingActionId === action.id) {
        setEditingActionId(null);
        setEditingActionDraft('');
      }
      await onPacksChanged();
      onToast(`'${action.originalLabel ?? action.label}' 원본 표시 이름으로 되돌렸습니다.`, 'info');
    },
    [editingActionId, storage, onPacksChanged, onToast]
  );

  const handleUpdateLive2dQuickActions = useCallback(
    async (pack: AvatarPackRecord, nextActions: Live2dQuickAction[]) => {
      await storage.updateAvatarPackMeta(pack.id, { live2dQuickActions: nextActions });
      await onPacksChanged();
    },
    [storage, onPacksChanged]
  );

  const handleUploadLive2dThumb = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !editingPack) return;
      try {
        const resized = await resizeImageToSprite(file, {
          maxDimension: 640,
          preferredMime: 'image/webp',
        });
        await storage.updateAvatarThumbnail(editingPack.id, resized.bytes, resized.mimeType);
        await onPacksChanged();
        onToast('아바타 썸네일을 변경했습니다.', 'success');
      } catch (err) {
        onToast(err instanceof Error ? err.message : '썸네일 변경에 실패했습니다.', 'error');
      }
    },
    [editingPack, storage, onPacksChanged, onToast]
  );

  const handleLive2dBindingChange = useCallback(
    async (pack: AvatarPackRecord, moodKey: string, patch: Partial<Live2dMoodBinding>) => {
      const current = pack.moodBindings ?? {};
      const next: Record<string, Live2dMoodBinding> = {
        ...current,
        [moodKey]: {
          ...current[moodKey],
          ...patch,
        },
      };
      await storage.updateAvatarPackMeta(pack.id, { moodBindings: next });
      await onPacksChanged();
    },
    [storage, onPacksChanged]
  );

  const handleImportSpineZip = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setImportingZip(true);
      setZipError(null);
      try {
        const zipBytes = new Uint8Array(await file.arrayBuffer());
        const parsed = parseSpineZipBytes(zipBytes);

        let thumbBytes: Uint8Array | undefined;
        let thumbMime: string | undefined;
        if (parsed.thumbnailCandidate) {
          try {
            const rawBlob = new Blob([parsed.thumbnailCandidate.bytes.slice()], {
              type: parsed.thumbnailCandidate.mimeType,
            });
            const resizedThumb = await resizeImageToSprite(rawBlob, {
              maxDimension: 640,
              preferredMime: 'image/webp',
            });
            thumbBytes = resizedThumb.bytes;
            thumbMime = resizedThumb.mimeType;
          } catch {
            thumbBytes = parsed.thumbnailCandidate.bytes;
            thumbMime = parsed.thumbnailCandidate.mimeType;
          }
        }

        const created = await storage.createSpineAvatarPack({
          name: spineName.trim() || file.name.replace(/\.zip$/i, ''),
          zipBytes,
          archiveFileName: file.name,
          spineMeta: parsed.metadata,
          spineMoodBindings: parsed.suggestedMoodBindings,
          thumbnailBytes: thumbBytes,
          thumbnailMimeType: thumbMime,
        });

        setSpineName('');
        setEditingPackId(created.id);
        onSelectAvatar(created.id);
        await onPacksChanged();

        if (created.totalBytes > AVATAR_PACK_OVERSIZE_BYTES) {
          onToast(
            'Spine 팩 크기가 40MB를 초과합니다. 아틀라스 텍스처 해상도를 줄여 재압축하면 더 쾌적하게 동작합니다.',
            'warning'
          );
        } else if (!spineRuntimeMeta) {
          onToast(
            `'${created.name}' 등록 완료! 실시간 재생을 위해 설정에서 Spine 웹 런타임 파일을 등록해 주세요.`,
            'info'
          );
        } else {
          onToast(`'${created.name}' Spine 아바타를 등록했습니다.`, 'success');
        }
      } catch (err) {
        const msg =
          err instanceof SpinePackValidationError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Spine 압축 팩 검증에 실패했습니다.';
        setZipError(msg);
        onToast(msg, 'error');
      } finally {
        setImportingZip(false);
      }
    },
    [spineName, storage, onSelectAvatar, onPacksChanged, spineRuntimeMeta, onToast]
  );

  const handleImportVrmFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setImportingZip(true);
      setZipError(null);
      try {
        const rawBytes = new Uint8Array(await file.arrayBuffer());
        const parsed = parseVrmBytes(rawBytes, file.name);

        let thumbBytes: Uint8Array | undefined;
        let thumbMime: string | undefined;
        if (parsed.thumbnailCandidate) {
          try {
            const rawBlob = new Blob([parsed.thumbnailCandidate.bytes.slice()], {
              type: parsed.thumbnailCandidate.mimeType,
            });
            const resizedThumb = await resizeImageToSprite(rawBlob, {
              maxDimension: 640,
              preferredMime: 'image/webp',
            });
            thumbBytes = resizedThumb.bytes;
            thumbMime = resizedThumb.mimeType;
          } catch {
            thumbBytes = parsed.thumbnailCandidate.bytes;
            thumbMime = parsed.thumbnailCandidate.mimeType;
          }
        }

        const created = await storage.createVrmAvatarPack({
          name:
            vrmName.trim() ||
            parsed.metadata.title?.trim() ||
            file.name.replace(/\.(vrm|zip)$/i, ''),
          vrmBytes: parsed.vrmBytes,
          archiveFileName: file.name,
          vrmMeta: parsed.metadata,
          vrmMoodBindings: parsed.suggestedMoodBindings,
          thumbnailBytes: thumbBytes,
          thumbnailMimeType: thumbMime,
        });

        setVrmName('');
        setEditingPackId(created.id);
        onSelectAvatar(created.id);
        await onPacksChanged();

        if (created.totalBytes > AVATAR_PACK_OVERSIZE_BYTES) {
          onToast(
            'VRM 모델 크기가 40MB를 초과합니다. 텍스처 압축 버전을 사용하면 더 쾌적하게 동작합니다.',
            'warning'
          );
        } else {
          onToast(`'${created.name}' VRM 아바타를 등록했습니다.`, 'success');
        }
      } catch (err) {
        const msg =
          err instanceof VrmPackValidationError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'VRM 파일 검증에 실패했습니다.';
        setZipError(msg);
        onToast(msg, 'error');
      } finally {
        setImportingZip(false);
      }
    },
    [vrmName, storage, onSelectAvatar, onPacksChanged, onToast]
  );

  const handleSpineBindingChange = useCallback(
    async (pack: AvatarPackRecord, moodKey: string, patch: Partial<SpineMoodBinding>) => {
      const current = pack.spineMoodBindings ?? {};
      const next: Record<string, SpineMoodBinding> = {
        ...current,
        [moodKey]: {
          ...current[moodKey],
          ...patch,
        },
      };
      await storage.updateAvatarPackMeta(pack.id, { spineMoodBindings: next });
      await onPacksChanged();
    },
    [storage, onPacksChanged]
  );

  const handleVrmBindingChange = useCallback(
    async (pack: AvatarPackRecord, moodKey: string, patch: Partial<VrmMoodBinding>) => {
      const current = pack.vrmMoodBindings ?? {};
      const next: Record<string, VrmMoodBinding> = {
        ...current,
        [moodKey]: {
          ...current[moodKey],
          ...patch,
        },
      };
      await storage.updateAvatarPackMeta(pack.id, { vrmMoodBindings: next });
      await onPacksChanged();
    },
    [storage, onPacksChanged]
  );

  const handleExportPack = useCallback(
    async (pack: AvatarPackRecord) => {
      if (exportingPackId) return;
      setExportingPackId(pack.id);
      try {
        const exported = await exportAvatarPackToZipBytes(storage, pack.id);
        triggerAvatarPackDownload(exported.zipBytes, exported.fileName);
        onToast(`'${pack.name}' 아바타 팩을 ZIP 파일로 내보냈습니다.`, 'success');
      } catch (err) {
        onToast(err instanceof Error ? err.message : '아바타 팩 내보내기에 실패했습니다.', 'error');
      } finally {
        setExportingPackId(null);
      }
    },
    [exportingPackId, storage, onToast]
  );

  const handleImportPackZip = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setImportingPackZip(true);
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const imported = await importAvatarPackFromZipBytes(storage, bytes);
        setEditingPackId(imported.pack.id);
        onSelectAvatar(imported.pack.id);
        await onPacksChanged();

        if (imported.oversizeWarning) {
          onToast(
            `'${imported.pack.name}' 팩을 가져왔습니다. 40MB를 초과하므로 용량 관리에 유의해 주세요.`,
            'warning'
          );
        } else if (imported.renamedFrom) {
          onToast(
            `동일 이름이 있어 '${imported.pack.name}' 이름으로 아바타 팩을 가져왔습니다.`,
            'success'
          );
        } else {
          onToast(`'${imported.pack.name}' 아바타 팩을 가져왔습니다.`, 'success');
        }
      } catch (err) {
        const msg =
          err instanceof AvatarPackTransferError
            ? err.message
            : err instanceof Error
              ? err.message
              : '아바타 팩 가져오기에 실패했습니다.';
        onToast(msg, 'error');
      } finally {
        setImportingPackZip(false);
      }
    },
    [storage, onSelectAvatar, onPacksChanged, onToast]
  );

  if (!open) return null;

  const staticMoodKeys = editingPack?.avatarType === 'static'
    ? Array.from(
        new Set([
          ...BUILT_IN_MOODS.map((m) => m.key),
          ...Object.keys(editingPack.customMoodLabels ?? {}),
          ...Object.keys(editingPack.expressions ?? {}),
        ])
      )
    : [];

  const vrmExpressionChoices = editingPack?.avatarType === 'vrm'
    ? Array.from(
        new Set([
          ...(editingPack.vrmMeta?.expressions ?? []),
          ...VRM_STANDARD_EXPRESSIONS,
        ])
      )
    : [];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-2 sm:p-4"
      style={{ backgroundColor: 'var(--stage-backdrop-scrim)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="avatar-registry-title"
    >
      <div className="kora-glass-modal flex h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl">
        {/* Hidden inputs */}
        <input
          ref={staticFileInputRef}
          type="file"
          accept="image/png,image/webp,image/jpeg"
          className="hidden"
          onChange={handleUploadLocalFile}
        />
        <input
          ref={live2dZipInputRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={handleImportLive2dZip}
        />
        <input
          ref={spineZipInputRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={handleImportSpineZip}
        />
        <input
          ref={vrmFileInputRef}
          type="file"
          accept=".vrm,.zip,application/zip,model/gltf-binary"
          className="hidden"
          onChange={handleImportVrmFile}
        />
        <input
          ref={packImportInputRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={handleImportPackZip}
        />
        <input
          ref={live2dThumbInputRef}
          type="file"
          accept="image/png,image/webp,image/jpeg"
          className="hidden"
          onChange={handleUploadLive2dThumb}
        />
        <input
          ref={keyTxtInputRef}
          type="file"
          accept=".txt,.md,.csv,.ini,text/plain,text/markdown,text/csv"
          className="hidden"
          onChange={handleImportKeyTxtFile}
        />

        {/* Header */}
        <div
          className="flex items-center justify-between gap-3 border-b px-4 py-3"
          style={{ borderColor: 'var(--kora-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <Layers className="h-5 w-5" style={{ color: 'var(--kora-accent-text)' }} />
            <div>
              <h2 id="avatar-registry-title" className="text-[16px] font-bold" style={{ color: 'var(--kora-text)' }}>
                아바타 관리
              </h2>
              <p className="text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                등록된 아바타 {packs.length}개 · 전체 {formatMegabytes(storageSummary.totalBytes)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="touch-target rounded-xl kora-btn-glass"
            aria-label="아바타 관리 닫기"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="h-full overflow-y-auto overflow-x-hidden p-4">
          <div className="flex flex-col gap-5">
            {/* Section 1: New Avatar Registration */}
            <section className="kora-glass-card rounded-2xl p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-[15px] font-semibold" style={{ color: 'var(--kora-text)' }}>
                  새 아바타 등록
                </h3>
                <span className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                  형식별 등록
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {AVATAR_TABS.map((tab) => {
                  const active = createTab === tab.type;
                  return (
                    <button
                      key={tab.type}
                      type="button"
                      onClick={() => {
                        setCreateTab(tab.type);
                        setZipError(null);
                      }}
                      className={`rounded-xl px-2 text-[13px] ${active ? 'kora-btn-primary' : 'kora-btn-glass'}`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {createTab === 'static' && (
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                      아바타 이름
                    </span>
                    <input
                      type="text"
                      value={newStaticName}
                      onChange={(e) => setNewStaticName(e.target.value)}
                      placeholder="예: 아로나 교복 세트"
                      className="kora-input"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                      외형 기준 프롬프트
                    </span>
                    <input
                      type="text"
                      value={newStaticPrompt}
                      onChange={(e) => setNewStaticPrompt(e.target.value)}
                      placeholder="표정 변주 생성 시 유지할 외형 묘사"
                      className="kora-input"
                    />
                  </label>

                  <div className="sm:col-span-2">
                    <button
                      type="button"
                      onClick={handleCreateStaticPack}
                      className="kora-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px]"
                    >
                      <Plus className="h-4 w-4" />
                      정적 표정 세트 만들기
                    </button>
                  </div>
                </div>
              )}

              {createTab === 'live2d' && (
                <div className="mt-4 flex flex-col gap-3">
                  {!cubismCoreMeta && (
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
                      style={{
                        backgroundColor: 'var(--kora-warn-soft)',
                        borderColor: 'var(--kora-warn-border)',
                        color: 'var(--kora-warn-text)',
                      }}
                    >
                      <span className="min-w-0 flex-1 leading-relaxed">
                        Live2D 코어가 아직 등록되지 않아도 압축 팩 가져오기, 구조 검증, 표정 매핑과 썸네일 표시는 바로 사용할 수 있습니다.
                      </span>
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="kora-btn-tonal rounded-lg px-3 text-xs"
                      >
                        코어 등록 이동
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5">
                      <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                        아바타 표시 이름
                      </span>
                      <input
                        type="text"
                        value={live2dName}
                        onChange={(e) => setLive2dName(e.target.value)}
                        placeholder="비워두면 ZIP 파일명을 사용합니다"
                        className="kora-input"
                      />
                    </label>

                    <div className="flex flex-col justify-end">
                      <button
                        type="button"
                        disabled={importingZip}
                        onClick={() => live2dZipInputRef.current?.click()}
                        className="kora-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px]"
                      >
                        {importingZip ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <FolderArchive className="h-4 w-4" />
                        )}
                        {importingZip ? '압축 팩 검증 중...' : 'Live2D · VTS ZIP 가져오기'}
                      </button>
                    </div>
                  </div>

                  {pendingLive2dImport && (
                    <div
                      className="flex flex-col gap-3 rounded-2xl border p-3.5"
                      style={{
                        backgroundColor: 'var(--kora-surface-2)',
                        borderColor: 'var(--kora-accent-border)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[14px] font-bold" style={{ color: 'var(--kora-text)' }}>
                          {pendingLive2dImport.fileName} 가져오기 설정
                        </span>
                        <button
                          type="button"
                          onClick={() => setPendingLive2dImport(null)}
                          className="kora-btn-glass rounded-lg px-2.5 text-xs"
                        >
                          취소
                        </button>
                      </div>

                      {pendingLive2dImport.candidates.length > 1 && (
                        <div className="flex flex-col gap-2">
                          <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                            압축 파일 안에 모델 {pendingLive2dImport.candidates.length}종이 있습니다. 등록할 모델을 선택해 주세요.
                          </span>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {pendingLive2dImport.candidates.map((cand) => {
                              const picked = cand.modelJsonPath === pendingLive2dImport.selectedModelPath;
                              return (
                                <button
                                  key={cand.modelJsonPath}
                                  type="button"
                                  onClick={() => handleSelectPendingLive2dCandidate(cand.modelJsonPath)}
                                  className={`flex flex-col items-start gap-1 rounded-xl border px-3 py-2.5 text-left text-xs ${
                                    picked ? 'kora-btn-tonal' : 'kora-btn-glass'
                                  }`}
                                >
                                  <span className="w-full truncate text-[13px] font-bold">
                                    {cand.displayName}
                                  </span>
                                  <span className="w-full truncate tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                                    {cand.modelJsonPath}
                                  </span>
                                  <span className="tabular-nums" style={{ color: 'var(--kora-text-secondary)' }}>
                                    텍스처 {cand.textureCount}장 · 표정 {cand.expressionCount}종
                                    {cand.hasVtubeJson ? ' · VTS' : ''}
                                    {cand.hasCdi3 ? ' · CDI3' : ''}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {pendingLive2dImport.textureReport.needsOptimization && (
                        <div
                          className="flex flex-col gap-2.5 rounded-xl border p-3"
                          style={{
                            backgroundColor: 'var(--kora-warn-soft)',
                            borderColor: 'var(--kora-warn-border)',
                          }}
                        >
                          <div className="flex items-start gap-2 text-xs" style={{ color: 'var(--kora-warn-text)' }}>
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                            <span className="leading-relaxed tabular-nums">
                              {pendingLive2dImport.textureReport.oversizedTextures.length > 0
                                ? `최대 ${pendingLive2dImport.textureReport.maxDetectedDimension}px 고해상도 텍스처 ${pendingLive2dImport.textureReport.oversizedTextures.length}장이 감지되었습니다.`
                                : ''}
                              {pendingLive2dImport.textureReport.totalZipBytes > AVATAR_PACK_OVERSIZE_BYTES
                                ? ` 전체 용량이 ${formatMegabytes(pendingLive2dImport.textureReport.totalZipBytes)}로 40MB를 초과합니다.`
                                : ''}
                              {' '}저장 전에 최대 2048px 크기로 원클릭 최적화할 수 있습니다.
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setOptimizeFormat('image/webp')}
                              className={`rounded-xl px-3 text-xs ${
                                optimizeFormat === 'image/webp' ? 'kora-btn-primary' : 'kora-btn-glass'
                              }`}
                            >
                              WebP 고압축
                            </button>
                            <button
                              type="button"
                              onClick={() => setOptimizeFormat('image/png')}
                              className={`rounded-xl px-3 text-xs ${
                                optimizeFormat === 'image/png' ? 'kora-btn-primary' : 'kora-btn-glass'
                              }`}
                            >
                              PNG 무손실
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {pendingLive2dImport.textureReport.needsOptimization && (
                          <button
                            type="button"
                            disabled={importingZip || optimizingTextures}
                            onClick={() =>
                              void commitLive2dZipArchive(
                                pendingLive2dImport.zipBytes,
                                pendingLive2dImport.fileName,
                                pendingLive2dImport.selectedModelPath,
                                true,
                                pendingLive2dImport.zipIndex,
                                pendingLive2dImport.referencedTexturePaths
                              )
                            }
                            className="kora-btn-primary inline-flex items-center justify-center gap-1.5 rounded-xl px-3 text-xs tabular-nums"
                          >
                            {optimizingTextures ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Sparkles className="h-4 w-4" />
                            )}
                            {optimizingTextures && optimizeProgressText
                              ? optimizeProgressText
                              : '2048px 최적화 후 저장'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={importingZip || optimizingTextures}
                          onClick={() =>
                            void commitLive2dZipArchive(
                              pendingLive2dImport.zipBytes,
                              pendingLive2dImport.fileName,
                              pendingLive2dImport.selectedModelPath,
                              false,
                              pendingLive2dImport.zipIndex,
                              pendingLive2dImport.referencedTexturePaths
                            )
                          }
                          className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 text-xs ${
                            pendingLive2dImport.textureReport.needsOptimization
                              ? 'kora-btn-glass'
                              : 'kora-btn-primary sm:col-span-2'
                          }`}
                        >
                          <FolderArchive className="h-4 w-4" />
                          {pendingLive2dImport.textureReport.needsOptimization
                            ? '원본 그대로 저장'
                            : '선택 모델 등록하기'}
                        </button>
                      </div>
                    </div>
                  )}

                  {zipError && (
                    <p
                      className="rounded-xl border px-3 py-2 text-xs"
                      style={{
                        backgroundColor: 'var(--kora-danger-soft)',
                        borderColor: 'var(--kora-danger-border)',
                        color: 'var(--kora-danger-text)',
                      }}
                    >
                      {zipError}
                    </p>
                  )}

                  <p className="text-xs leading-relaxed" style={{ color: 'var(--kora-text-muted)' }}>
                    원본 ZIP 파일 1개로 저장하며 VTS 설정과 파라미터 이름, 표정·모션·물리·포즈 구성을 자동 감지합니다. 4096px 이상 고해상도나 40MB 초과 팩은 저장 전 2048px 최적화를 지원합니다.
                  </p>
                </div>
              )}

              {createTab === 'spine' && (
                <div className="mt-4 flex flex-col gap-3">
                  {!spineRuntimeMeta && (
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
                      style={{
                        backgroundColor: 'var(--kora-warn-soft)',
                        borderColor: 'var(--kora-warn-border)',
                        color: 'var(--kora-warn-text)',
                      }}
                    >
                      <span className="min-w-0 flex-1 leading-relaxed">
                        Spine 웹 런타임이 아직 등록되지 않아도 압축 팩 검증, 애니메이션·스킨 매핑, 썸네일 표시는 바로 사용할 수 있습니다.
                      </span>
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="kora-btn-tonal rounded-lg px-3 text-xs"
                      >
                        런타임 등록 이동
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5">
                      <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                        아바타 표시 이름
                      </span>
                      <input
                        type="text"
                        value={spineName}
                        onChange={(e) => setSpineName(e.target.value)}
                        placeholder="비워두면 ZIP 파일명을 사용합니다"
                        className="kora-input"
                      />
                    </label>

                    <div className="flex flex-col justify-end">
                      <button
                        type="button"
                        disabled={importingZip}
                        onClick={() => spineZipInputRef.current?.click()}
                        className="kora-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px]"
                      >
                        {importingZip ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <FolderArchive className="h-4 w-4" />
                        )}
                        {importingZip ? 'Spine 팩 검증 중...' : 'Spine ZIP 파일 가져오기'}
                      </button>
                    </div>
                  </div>

                  {zipError && (
                    <p
                      className="rounded-xl border px-3 py-2 text-xs"
                      style={{
                        backgroundColor: 'var(--kora-danger-soft)',
                        borderColor: 'var(--kora-danger-border)',
                        color: 'var(--kora-danger-text)',
                      }}
                    >
                      {zipError}
                    </p>
                  )}

                  <p className="text-xs leading-relaxed" style={{ color: 'var(--kora-text-muted)' }}>
                    원본 ZIP 파일 1개로 저장하며 .json 또는 .skel 스켈레톤, .atlas, 텍스처 PNG 구성을 자동 검증합니다. 40MB 초과 시 용량 경고를 표시합니다.
                  </p>
                </div>
              )}

              {createTab === 'vrm' && (
                <div className="mt-4 flex flex-col gap-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5">
                      <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                        아바타 표시 이름
                      </span>
                      <input
                        type="text"
                        value={vrmName}
                        onChange={(e) => setVrmName(e.target.value)}
                        placeholder="비워두면 VRM 모델 제목을 사용합니다"
                        className="kora-input"
                      />
                    </label>

                    <div className="flex flex-col justify-end">
                      <button
                        type="button"
                        disabled={importingZip}
                        onClick={() => vrmFileInputRef.current?.click()}
                        className="kora-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px]"
                      >
                        {importingZip ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Box className="h-4 w-4" />
                        )}
                        {importingZip ? 'VRM 모델 검증 중...' : 'VRM · ZIP 파일 가져오기'}
                      </button>
                    </div>
                  </div>

                  {zipError && (
                    <p
                      className="rounded-xl border px-3 py-2 text-xs"
                      style={{
                        backgroundColor: 'var(--kora-danger-soft)',
                        borderColor: 'var(--kora-danger-border)',
                        color: 'var(--kora-danger-text)',
                      }}
                    >
                      {zipError}
                    </p>
                  )}

                  <p className="text-xs leading-relaxed" style={{ color: 'var(--kora-text-muted)' }}>
                    .vrm 단일 파일이나 .vrm이 포함된 .zip을 지원하며 GLB 헤더·VRM 메타·표정 목록을 검증해 단일 바이너리로 저장합니다. 오프라인 3D WebGL로 바로 실행됩니다.
                  </p>
                </div>
              )}
            </section>

            {/* Section 2: Registered Avatar List */}
            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[15px] font-semibold" style={{ color: 'var(--kora-text)' }}>
                  등록된 아바타 목록
                </h3>
                <button
                  type="button"
                  disabled={importingPackZip}
                  onClick={() => packImportInputRef.current?.click()}
                  className="kora-btn-tonal inline-flex items-center gap-1.5 rounded-xl px-3 text-xs"
                >
                  {importingPackZip ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <PackageOpen className="h-4 w-4" />
                  )}
                  {importingPackZip ? '팩 가져오는 중...' : '백업 팩 가져오기'}
                </button>
              </div>

              {packs.length === 0 ? (
                <div className="kora-glass-tile rounded-2xl p-6 text-center text-[13px]" style={{ color: 'var(--kora-text-muted)' }}>
                  등록된 아바타가 없습니다. 위에서 정적 표정, Live2D, Spine, VRM 아바타를 등록하거나 백업 팩을 가져와 보세요.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {packs.map((pack) => {
                    const isActive = pack.id === activeAvatarId;
                    const isEditing = pack.id === editingPackId;
                    const isExporting = exportingPackId === pack.id;
                    const summaryText =
                      pack.avatarType === 'static'
                        ? `표정 ${Object.keys(pack.expressions ?? {}).length}종 · ${formatMegabytes(pack.totalBytes)}`
                        : pack.avatarType === 'live2d'
                          ? `표정 ${pack.live2dMeta?.expressions.length ?? 0}종 · ${formatMegabytes(pack.totalBytes)}`
                          : pack.avatarType === 'spine'
                            ? `애니메이션 ${pack.spineMeta?.animations.length ?? 0}종 · ${formatMegabytes(pack.totalBytes)}`
                            : `표정 ${pack.vrmMeta?.expressions.length ?? 0}종 · VRM ${pack.vrmMeta?.vrmVersion ?? '1.0'} · ${formatMegabytes(pack.totalBytes)}`;

                    return (
                      <div
                        key={pack.id}
                        className="kora-glass-card flex flex-col justify-between gap-3 rounded-2xl p-3.5"
                        style={
                          isActive
                            ? { borderColor: 'var(--kora-accent)', boxShadow: '0 0 0 1px var(--kora-accent)' }
                            : undefined
                        }
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-[15px] font-bold" style={{ color: 'var(--kora-text)' }}>
                                {pack.name}
                              </span>
                              <span
                                className="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium"
                                style={{
                                  backgroundColor: 'var(--kora-accent-soft)',
                                  color: 'var(--kora-accent-text)',
                                }}
                              >
                                {formatAvatarTypeBadge(pack.avatarType)}
                              </span>
                            </div>
                            <p className="mt-1 text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                              {summaryText}
                            </p>
                          </div>

                          {pack.oversizeWarning && (
                            <span
                              className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums"
                              style={{
                                backgroundColor: 'var(--kora-warn-soft)',
                                color: 'var(--kora-warn-text)',
                              }}
                            >
                              <AlertTriangle className="h-3.5 w-3.5" />
                              40MB 초과
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <button
                            type="button"
                            onClick={() => onSelectAvatar(pack.id)}
                            className={`inline-flex items-center justify-center gap-1 rounded-xl px-2 text-xs ${
                              isActive ? 'kora-btn-primary' : 'kora-btn-tonal'
                            }`}
                          >
                            {isActive && <Check className="h-3.5 w-3.5" />}
                            {isActive ? '사용 중' : '적용'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPackId(isEditing ? null : pack.id)}
                            className={`inline-flex items-center justify-center gap-1 rounded-xl px-2 text-xs ${
                              isEditing ? 'kora-btn-primary' : 'kora-btn-glass'
                            }`}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            편집
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(exportingPackId)}
                            onClick={() => void handleExportPack(pack)}
                            className="kora-btn-glass inline-flex items-center justify-center gap-1 rounded-xl px-2 text-xs"
                          >
                            {isExporting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Download className="h-3.5 w-3.5" />
                            )}
                            내보내기
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onRequestConfirm({
                                title: '아바타 삭제',
                                description: `'${pack.name}' 아바타와 저장된 데이터를 0바이트로 초기화해 용량을 회수합니다. 계속할까요?`,
                                confirmLabel: '삭제 및 용량 회수',
                                onConfirm: async () => {
                                  await storage.deleteAvatarPack(pack.id);
                                  if (editingPackId === pack.id) setEditingPackId(null);
                                  await onPacksChanged();
                                  onToast(`'${pack.name}' 아바타를 삭제하고 용량을 회수했습니다.`, 'success');
                                },
                              })
                            }
                            className="kora-btn-danger-soft inline-flex items-center justify-center gap-1 rounded-xl px-2 text-xs"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            삭제
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Section 3: Active Pack Editor (Static or Live2D) */}
            {editingPack && editingPack.avatarType === 'static' && (
              <section className="kora-glass-card flex flex-col gap-4 rounded-2xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[15px] font-bold" style={{ color: 'var(--kora-text)' }}>
                      {editingPack.name} 표정 세트 편집
                    </h3>
                    <p className="text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                      고정 시드 {editingPack.fixedSeed ?? '자동'} · {formatMegabytes(editingPack.totalBytes)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingPackId(null)}
                    className="kora-btn-glass rounded-xl px-3 text-xs"
                  >
                    편집 접기
                  </button>
                </div>

                {/* Variant Generation Settings */}
                <div
                  className="grid grid-cols-1 gap-3 rounded-xl border p-3.5 sm:grid-cols-2"
                  style={{ backgroundColor: 'var(--kora-surface-2)', borderColor: 'var(--kora-border)' }}
                >
                  <label className="flex flex-col gap-1.5 sm:col-span-2">
                    <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                      외형 기준 프롬프트
                    </span>
                    <input
                      type="text"
                      defaultValue={editingPack.basePrompt || ''}
                      onBlur={(e) => {
                        void storage
                          .updateAvatarPackMeta(editingPack.id, { basePrompt: e.target.value.trim() })
                          .then(onPacksChanged);
                      }}
                      placeholder="표정 변주 생성 시 유지할 캐릭터 외형 묘사"
                      className="kora-input"
                    />
                  </label>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                        표정 변화 강도
                      </span>
                      <span className="font-semibold tabular-nums" style={{ color: 'var(--kora-accent-text)' }}>
                        {denoiseStrength.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={0.8}
                      step={0.02}
                      value={denoiseStrength}
                      onChange={(e) => setDenoiseStrength(Number(e.target.value))}
                      className="w-full"
                    />
                    <div className="flex justify-between text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                      <span>0.20 유지</span>
                      <span>0.50 균형</span>
                      <span>0.80 변형</span>
                    </div>
                  </div>

                  <div className="flex flex-col justify-between gap-2">
                    <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5" style={{ borderColor: 'var(--kora-border)' }}>
                      <span className="text-xs font-medium" style={{ color: 'var(--kora-text)' }}>
                        단색 배경 자동 투명화
                      </span>
                      <input
                        type="checkbox"
                        checked={removeSolidBg}
                        onChange={(e) => setRemoveSolidBg(e.target.checked)}
                        className="h-5 w-5"
                      />
                    </label>
                    {generatingMood && (
                      <p className="text-xs tabular-nums" style={{ color: 'var(--kora-accent-text)' }}>
                        {genProgressText || '이미지 생성 중...'}
                      </p>
                    )}
                  </div>
                </div>

                {/* Expression Grid (Row-Major CSS Grid) */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {staticMoodKeys.map((moodKey) => {
                    const label = getMoodLabel(moodKey, editingPack.customMoodLabels);
                    const asset = editingPack.expressions?.[moodKey];
                    const thumbUrl = previewUrls[moodKey];
                    const busyThis = generatingMood === moodKey;

                    return (
                      <div
                        key={moodKey}
                        className="kora-glass-tile flex flex-col gap-3 rounded-2xl p-3"
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border"
                            style={{
                              backgroundColor: 'var(--kora-surface-modal)',
                              borderColor: 'var(--kora-border)',
                            }}
                          >
                            {thumbUrl ? (
                              <img src={thumbUrl} alt={label} className="h-full w-full object-contain" />
                            ) : (
                              <ImageIcon className="h-6 w-6" style={{ color: 'var(--kora-text-muted)' }} />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[14px] font-bold" style={{ color: 'var(--kora-text)' }}>
                                {label}
                              </span>
                              <span className="text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                                {moodKey}
                              </span>
                            </div>
                            <p className="mt-1 text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                              {asset ? `${formatMegabytes(asset.byteLength)} · 등록됨` : '이미지 미등록'}
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(generatingMood)}
                            onClick={() => handlePickFromGallery(editingPack, moodKey, label)}
                            className="kora-btn-glass inline-flex items-center justify-center gap-1 rounded-xl px-2 text-xs"
                          >
                            <ImagePlus className="h-3.5 w-3.5" />
                            갤러리
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(generatingMood)}
                            onClick={() => {
                              fileUploadMoodRef.current = moodKey;
                              staticFileInputRef.current?.click();
                            }}
                            className="kora-btn-glass inline-flex items-center justify-center gap-1 rounded-xl px-2 text-xs"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            업로드
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(generatingMood)}
                            onClick={() => handleGenerateVariant(editingPack, moodKey, label)}
                            className="kora-btn-tonal inline-flex items-center justify-center gap-1 rounded-xl px-2 text-xs"
                          >
                            {busyThis ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Wand2 className="h-3.5 w-3.5" />
                            )}
                            생성
                          </button>
                        </div>

                        {asset && (
                          <button
                            type="button"
                            onClick={() =>
                              onRequestConfirm({
                                title: '표정 이미지 삭제',
                                description: `'${label}' 표정 이미지를 삭제하고 저장 공간을 0바이트로 회수할까요?`,
                                confirmLabel: '표정 삭제',
                                onConfirm: async () => {
                                  await storage.deleteStaticExpression(editingPack.id, moodKey);
                                  await onPacksChanged();
                                  onToast(`'${label}' 표정을 삭제했습니다.`, 'success');
                                },
                              })
                            }
                            className="kora-btn-danger-soft inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 text-xs"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            표정 제거
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Add custom mood */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={customMoodKey}
                    onChange={(e) => setCustomMoodKey(e.target.value)}
                    placeholder="커스텀 표정 키 예: sleepy"
                    className="kora-input text-xs"
                  />
                  <input
                    type="text"
                    value={customMoodLabel}
                    onChange={(e) => setCustomMoodLabel(e.target.value)}
                    placeholder="표시 이름 예: 졸림"
                    className="kora-input text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomMood}
                    className="kora-btn-tonal inline-flex items-center justify-center gap-1.5 rounded-xl px-3 text-xs"
                  >
                    <Plus className="h-4 w-4" />
                    커스텀 표정 추가
                  </button>
                </div>
              </section>
            )}

            {/* Live2D Mood Binding Editor */}
            {editingPack && editingPack.avatarType === 'live2d' && editingPack.live2dMeta && (
              <section className="kora-glass-card flex flex-col gap-4 rounded-2xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border"
                      style={{ backgroundColor: 'var(--kora-surface-2)', borderColor: 'var(--kora-border)' }}
                    >
                      {previewUrls.__thumb ? (
                        <img src={previewUrls.__thumb} alt={editingPack.name} className="h-full w-full object-cover" />
                      ) : (
                        <FolderArchive className="h-6 w-6" style={{ color: 'var(--kora-text-muted)' }} />
                      )}
                    </div>
                    <div>
                      <h3 className="text-[15px] font-bold" style={{ color: 'var(--kora-text)' }}>
                        {editingPack.name} 표정 · 모션 매핑
                      </h3>
                      <p className="text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                        텍스처 {editingPack.live2dMeta.texturePaths.length}장 · 표정 {editingPack.live2dMeta.expressions.length}종 · 모션 그룹 {Object.keys(editingPack.live2dMeta.motionGroups).length}개
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={optimizingTextures}
                      onClick={() => void handleOptimizeExistingLive2dPack(editingPack)}
                      className="kora-btn-tonal inline-flex items-center gap-1 rounded-xl px-3 text-xs"
                    >
                      {optimizingTextures ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      2048px 최적화
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleResetLive2dBindings(editingPack)}
                      className="kora-btn-glass inline-flex items-center gap-1 rounded-xl px-3 text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      매핑 초기화
                    </button>
                    <button
                      type="button"
                      onClick={() => live2dThumbInputRef.current?.click()}
                      className="kora-btn-tonal rounded-xl px-3 text-xs"
                    >
                      썸네일 변경
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingPackId(null)}
                      className="kora-btn-glass rounded-xl px-3 text-xs"
                    >
                      닫기
                    </button>
                  </div>
                </div>

                {/* Auto-detected VTS / CDI3 / Physics / Pose / HitAreas summary */}
                <div
                  className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs tabular-nums"
                  style={{
                    backgroundColor: 'var(--kora-surface-2)',
                    borderColor: 'var(--kora-border)',
                    color: 'var(--kora-text-secondary)',
                  }}
                >
                  <span>
                    VTS 단축키 {editingPack.live2dMeta.vtsMeta?.hotkeys.length ?? 0}개
                  </span>
                  <span>·</span>
                  <span>
                    이름 변환 파라미터 {Object.keys(editingPack.live2dMeta.cdi3Meta?.parameterDisplayNames ?? {}).length}개
                  </span>
                  <span>·</span>
                  <span>
                    터치 영역 {editingPack.live2dMeta.hitAreas?.length ?? 0}개
                  </span>
                  {editingPack.live2dMeta.physicsPath && (
                    <>
                      <span>·</span>
                      <span>물리 효과 연동</span>
                    </>
                  )}
                  {editingPack.live2dMeta.posePath && (
                    <>
                      <span>·</span>
                      <span>파츠 포즈 연동</span>
                    </>
                  )}
                </div>

                {editingPack.live2dMeta.warnings.length > 0 && (
                  <div
                    className="rounded-xl border px-3 py-2 text-xs leading-relaxed"
                    style={{
                      backgroundColor: 'var(--kora-warn-soft)',
                      borderColor: 'var(--kora-warn-border)',
                      color: 'var(--kora-warn-text)',
                    }}
                  >
                    {editingPack.live2dMeta.warnings.join(' · ')}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {BUILT_IN_MOODS.map((mood) => {
                    const current = editingPack.moodBindings?.[mood.key] ?? {};
                    const groupKeys = Object.keys(editingPack.live2dMeta?.motionGroups ?? {});
                    return (
                      <div key={mood.key} className="kora-glass-tile flex flex-col gap-2 rounded-xl p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[13px] font-bold" style={{ color: 'var(--kora-text)' }}>
                            {mood.label}
                          </span>
                          <span className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                            {mood.key}
                          </span>
                        </div>

                        <select
                          aria-label={`${mood.label} 표정 선택`}
                          value={current.expressionName ?? ''}
                          onChange={(e) =>
                            void handleLive2dBindingChange(editingPack, mood.key, {
                              expressionName: e.target.value || undefined,
                            })
                          }
                          className="kora-input text-xs"
                        >
                          <option value="">표정 파일 선택 안 함</option>
                          {editingPack.live2dMeta?.expressions.map((expr) => {
                            const displayExpr = resolveExpressionDisplayLabel(
                              expr.name,
                              editingPack.live2dQuickActions ?? editingPack.live2dMeta?.quickActions,
                              editingPack.gimmickDisplayLabels
                            );
                            const optionLabel =
                              displayExpr !== expr.name
                                ? `${displayExpr} · ${expr.name}`
                                : expr.name;
                            return (
                              <option key={expr.name} value={expr.name}>
                                표정: {optionLabel}
                              </option>
                            );
                          })}
                        </select>

                        <select
                          aria-label={`${mood.label} 모션 그룹 선택`}
                          value={current.motionGroup ?? ''}
                          onChange={(e) =>
                            void handleLive2dBindingChange(editingPack, mood.key, {
                              motionGroup: e.target.value || undefined,
                              motionIndex: 0,
                            })
                          }
                          className="kora-input text-xs"
                        >
                          <option value="">모션 그룹 선택 안 함</option>
                          {groupKeys.map((group) => (
                            <option key={group} value={group}>
                              모션: {group}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>

                {/* Auto-detected & Manual Quick Actions Editor */}
                <div
                  className="flex flex-col gap-3 rounded-xl border p-3.5"
                  style={{ backgroundColor: 'var(--kora-surface-2)', borderColor: 'var(--kora-border)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[13px] font-bold" style={{ color: 'var(--kora-text)' }}>
                      스테이지 빠른 액션 · 기믹 관리
                    </span>
                    <span className="text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                      {(editingPack.live2dQuickActions ?? editingPack.live2dMeta.quickActions ?? []).length}개 활성
                    </span>
                  </div>

                  {/* Korean display label translation & external key.txt import toolbar */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="flex items-stretch gap-2">
                      <button
                        type="button"
                        data-translate-gimmicks-btn="true"
                        disabled={translatingGimmicks}
                        onClick={() => void handleTranslateLive2dGimmicks(editingPack)}
                        className="kora-btn-primary inline-flex !min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs tabular-nums"
                      >
                        {translatingGimmicks ? (
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                        ) : (
                          <Languages className="h-4 w-4 shrink-0" />
                        )}
                        <span>
                          {translatingGimmicks
                            ? translateProgressText || '기믹 이름 번역 중'
                            : '기믹 이름 한국어 번역'}
                        </span>
                      </button>
                      {translatingGimmicks && (
                        <button
                          type="button"
                          data-cancel-translate-gimmicks-btn="true"
                          onClick={handleCancelTranslateLive2dGimmicks}
                          className="kora-btn-danger-soft inline-flex !min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-xl px-3.5 text-xs"
                          aria-label="기믹 이름 번역 취소"
                        >
                          <X className="h-4 w-4 shrink-0" />
                          <span>취소</span>
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      data-import-keytxt-btn="true"
                      disabled={translatingGimmicks}
                      onClick={() => keyTxtInputRef.current?.click()}
                      className="kora-btn-tonal inline-flex !min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs"
                    >
                      <FileText className="h-4 w-4 shrink-0" />
                      <span>단축키 설명 .txt 가져오기</span>
                    </button>
                  </div>

                  {editingPack.live2dMeta.detectedKeyTxtFiles &&
                    editingPack.live2dMeta.detectedKeyTxtFiles.length > 0 && (
                      <p className="text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                        압축 내 단축키 설명 자동 반영 · {editingPack.live2dMeta.detectedKeyTxtFiles.length}개 파일
                      </p>
                    )}

                  {(() => {
                    const allQuick =
                      editingPack.live2dQuickActions ?? editingPack.live2dMeta.quickActions ?? [];
                    if (allQuick.length === 0) {
                      return (
                        <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                          자동 감지된 소품·의상·표정 기믹이 없습니다. 아래에서 파라미터를 직접 추가할 수 있습니다.
                        </p>
                      );
                    }
                    const visibleQuick = quickActionsExpanded ? allQuick : allQuick.slice(0, 8);
                    return (
                      <div className="flex flex-col gap-2">
                        <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2">
                          {visibleQuick.map((act) => {
                            const displayLabel = resolveGimmickDisplayLabel(
                              act,
                              editingPack.gimmickDisplayLabels
                            );
                            const rawLabel = act.originalLabel ?? act.label;
                            const isCustomized = Boolean(
                              editingPack.gimmickDisplayLabels?.[act.id] &&
                                editingPack.gimmickDisplayLabels[act.id] !== rawLabel
                            );
                            const isInlineEditing = editingActionId === act.id;

                            return (
                              <div
                                key={act.id}
                                data-gimmick-row={act.id}
                                className="flex flex-col gap-2 rounded-xl border px-3 py-2 text-xs"
                                style={{
                                  backgroundColor: 'var(--kora-surface-1)',
                                  borderColor: 'var(--kora-border)',
                                }}
                              >
                                {isInlineEditing ? (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      data-inline-gimmick-input="true"
                                      aria-label="기믹 표시 이름 입력"
                                      value={editingActionDraft}
                                      onChange={(e) => setEditingActionDraft(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          void handleSaveInlineGimmickLabel(
                                            editingPack,
                                            act,
                                            editingActionDraft
                                          );
                                        } else if (e.key === 'Escape') {
                                          setEditingActionId(null);
                                          setEditingActionDraft('');
                                        }
                                      }}
                                      className="kora-input min-w-0 flex-1 text-xs"
                                      placeholder="한국어 표시 이름"
                                    />
                                    <button
                                      type="button"
                                      data-inline-gimmick-save="true"
                                      onClick={() =>
                                        void handleSaveInlineGimmickLabel(
                                          editingPack,
                                          act,
                                          editingActionDraft
                                        )
                                      }
                                      className="touch-target shrink-0 rounded-lg kora-btn-primary"
                                      aria-label="표시 이름 저장"
                                    >
                                      <Check className="h-4 w-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingActionId(null);
                                        setEditingActionDraft('');
                                      }}
                                      className="touch-target shrink-0 rounded-lg kora-btn-glass"
                                      aria-label="표시 이름 수정 취소"
                                    >
                                      <X className="h-4 w-4" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate font-semibold" style={{ color: 'var(--kora-text)' }}>
                                        {displayLabel}
                                      </p>
                                      <p className="truncate" style={{ color: 'var(--kora-text-muted)' }}>
                                        {act.controlType === 'slider'
                                          ? '슬라이더'
                                          : act.controlType === 'trigger'
                                            ? '모션 실행'
                                            : '토글'}
                                        {isCustomized ? ` · ${rawLabel}` : ''}
                                        {act.parameterId ? ` · ${act.parameterId}` : ''}
                                        {act.hotkeyHint ? ` · ${act.hotkeyHint}` : ''}
                                      </p>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1">
                                      <button
                                        type="button"
                                        data-edit-gimmick-btn={act.id}
                                        onClick={() => {
                                          setEditingActionId(act.id);
                                          setEditingActionDraft(displayLabel);
                                        }}
                                        className="touch-target rounded-lg kora-btn-glass"
                                        aria-label={`${displayLabel} 표시 이름 수정`}
                                        title="표시 이름 수정"
                                      >
                                        <Pencil className="h-4 w-4" />
                                      </button>
                                      {isCustomized && (
                                        <button
                                          type="button"
                                          data-reset-gimmick-btn={act.id}
                                          onClick={() =>
                                            void handleResetInlineGimmickLabel(editingPack, act)
                                          }
                                          className="touch-target rounded-lg kora-btn-glass"
                                          aria-label={`${displayLabel} 이름 초기화`}
                                          title="원본 이름 복원"
                                        >
                                          <RotateCcw className="h-4 w-4" />
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void handleUpdateLive2dQuickActions(
                                            editingPack,
                                            allQuick.filter((item) => item.id !== act.id)
                                          );
                                        }}
                                        className="touch-target rounded-lg kora-btn-danger-soft"
                                        aria-label={`${displayLabel} 빠른 액션 제거`}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        {allQuick.length > 8 && (
                          <button
                            type="button"
                            onClick={() => setQuickActionsExpanded((prev) => !prev)}
                            className="kora-btn-glass w-full rounded-xl px-3 text-xs tabular-nums"
                          >
                            {quickActionsExpanded
                              ? `기믹 목록 접기 · 상위 8개만 보기`
                              : `전체 ${allQuick.length}개 기믹 펼치기`}
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                    {(editingPack.live2dMeta.cdi3Meta?.parameters.length ?? 0) > 0 ? (
                      <select
                        aria-label="빠른 액션 파라미터 선택"
                        value={customQuickParamId}
                        onChange={(e) => {
                          const pid = e.target.value;
                          setCustomQuickParamId(pid);
                          const matched = editingPack.live2dMeta?.cdi3Meta?.parameters.find(
                            (p) => p.id === pid
                          );
                          if (matched) setCustomQuickLabel(matched.name);
                        }}
                        className="kora-input text-xs"
                      >
                        <option value="">파라미터 선택</option>
                        {editingPack.live2dMeta.cdi3Meta?.parameters.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} · {p.id}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={customQuickParamId}
                        onChange={(e) => setCustomQuickParamId(e.target.value)}
                        placeholder="파라미터 ID 예: Param123"
                        className="kora-input text-xs"
                      />
                    )}
                    <input
                      type="text"
                      value={customQuickLabel}
                      onChange={(e) => setCustomQuickLabel(e.target.value)}
                      placeholder="버튼 표시 이름"
                      className="kora-input text-xs"
                    />
                    <select
                      aria-label="빠른 액션 조작 방식"
                      value={customQuickControl}
                      onChange={(e) =>
                        setCustomQuickControl(e.target.value === 'slider' ? 'slider' : 'toggle')
                      }
                      className="kora-input text-xs"
                    >
                      <option value="toggle">토글 버튼</option>
                      <option value="slider">슬라이더</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const pid = customQuickParamId.trim();
                        if (!pid) {
                          onToast('추가할 파라미터 ID를 선택하거나 입력해 주세요.', 'warning');
                          return;
                        }
                        const label =
                          customQuickLabel.trim() ||
                          editingPack.live2dMeta?.cdi3Meta?.parameterDisplayNames?.[pid] ||
                          pid;
                        const currentList =
                          editingPack.live2dQuickActions ??
                          editingPack.live2dMeta?.quickActions ??
                          [];
                        const nextAction: Live2dQuickAction = {
                          id: `manual-${pid}-${Date.now().toString(36)}`,
                          label,
                          category: 'parameter',
                          controlType: customQuickControl,
                          source: 'manual',
                          parameterId: pid,
                          minValue: 0,
                          maxValue: 1,
                          defaultValue: 0,
                          activeValue: 1,
                        };
                        void handleUpdateLive2dQuickActions(editingPack, [...currentList, nextAction]);
                        setCustomQuickParamId('');
                        setCustomQuickLabel('');
                        onToast(`'${label}' 빠른 액션을 추가했습니다.`, 'success');
                      }}
                      className="kora-btn-tonal inline-flex items-center justify-center gap-1 rounded-xl px-3 text-xs"
                    >
                      <Plus className="h-4 w-4" />
                      액션 추가
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* Spine Mood Animation & Skin Binding Editor */}
            {editingPack && editingPack.avatarType === 'spine' && editingPack.spineMeta && (
              <section className="kora-glass-card flex flex-col gap-4 rounded-2xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border"
                      style={{ backgroundColor: 'var(--kora-surface-2)', borderColor: 'var(--kora-border)' }}
                    >
                      {previewUrls.__thumb ? (
                        <img src={previewUrls.__thumb} alt={editingPack.name} className="h-full w-full object-cover" />
                      ) : (
                        <FolderArchive className="h-6 w-6" style={{ color: 'var(--kora-text-muted)' }} />
                      )}
                    </div>
                    <div>
                      <h3 className="text-[15px] font-bold" style={{ color: 'var(--kora-text)' }}>
                        {editingPack.name} 애니메이션 · 스킨 매핑
                      </h3>
                      <p className="text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                        스킨 {editingPack.spineMeta.skins.length}종 · 애니메이션 {editingPack.spineMeta.animations.length}종 · 텍스처 {editingPack.spineMeta.texturePaths.length}장
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => live2dThumbInputRef.current?.click()}
                      className="kora-btn-tonal rounded-xl px-3 text-xs"
                    >
                      썸네일 변경
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingPackId(null)}
                      className="kora-btn-glass rounded-xl px-3 text-xs"
                    >
                      닫기
                    </button>
                  </div>
                </div>

                {editingPack.spineMeta.warnings.length > 0 && (
                  <div
                    className="rounded-xl border px-3 py-2 text-xs leading-relaxed"
                    style={{
                      backgroundColor: 'var(--kora-warn-soft)',
                      borderColor: 'var(--kora-warn-border)',
                      color: 'var(--kora-warn-text)',
                    }}
                  >
                    {editingPack.spineMeta.warnings.join(' · ')}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {BUILT_IN_MOODS.map((mood) => {
                    const current = editingPack.spineMoodBindings?.[mood.key] ?? {};
                    const anims = editingPack.spineMeta?.animations ?? [];
                    const skins = editingPack.spineMeta?.skins ?? [];
                    return (
                      <div key={mood.key} className="kora-glass-tile flex flex-col gap-2 rounded-xl p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[13px] font-bold" style={{ color: 'var(--kora-text)' }}>
                            {mood.label}
                          </span>
                          <span className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                            {mood.key}
                          </span>
                        </div>

                        {anims.length > 0 ? (
                          <select
                            aria-label={`${mood.label} Spine 애니메이션 선택`}
                            value={current.animationName ?? ''}
                            onChange={(e) =>
                              void handleSpineBindingChange(editingPack, mood.key, {
                                animationName: e.target.value || undefined,
                                loop: current.loop ?? true,
                              })
                            }
                            className="kora-input text-xs"
                          >
                            <option value="">애니메이션 선택 안 함</option>
                            {anims.map((anim) => (
                              <option key={anim} value={anim}>
                                애니메이션: {anim}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            aria-label={`${mood.label} Spine 애니메이션 이름`}
                            defaultValue={current.animationName ?? ''}
                            onBlur={(e) =>
                              void handleSpineBindingChange(editingPack, mood.key, {
                                animationName: e.target.value.trim() || undefined,
                                loop: current.loop ?? true,
                              })
                            }
                            placeholder="애니메이션 이름 직접 입력"
                            className="kora-input text-xs"
                          />
                        )}

                        {skins.length > 0 && (
                          <select
                            aria-label={`${mood.label} Spine 스킨 선택`}
                            value={current.skinName ?? ''}
                            onChange={(e) =>
                              void handleSpineBindingChange(editingPack, mood.key, {
                                skinName: e.target.value || undefined,
                              })
                            }
                            className="kora-input text-xs"
                          >
                            <option value="">기본 스킨 유지</option>
                            {skins.map((skin) => (
                              <option key={skin} value={skin}>
                                스킨: {skin}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* VRM Mood Expression Binding Editor */}
            {editingPack && editingPack.avatarType === 'vrm' && editingPack.vrmMeta && (
              <section className="kora-glass-card flex flex-col gap-4 rounded-2xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border"
                      style={{ backgroundColor: 'var(--kora-surface-2)', borderColor: 'var(--kora-border)' }}
                    >
                      {previewUrls.__thumb ? (
                        <img src={previewUrls.__thumb} alt={editingPack.name} className="h-full w-full object-cover" />
                      ) : (
                        <Sparkles className="h-6 w-6" style={{ color: 'var(--kora-text-muted)' }} />
                      )}
                    </div>
                    <div>
                      <h3 className="text-[15px] font-bold" style={{ color: 'var(--kora-text)' }}>
                        {editingPack.name} 3D 표정 매핑
                      </h3>
                      <p className="text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                        VRM {editingPack.vrmMeta.vrmVersion} · 표정 {editingPack.vrmMeta.expressions.length}종 · {formatMegabytes(editingPack.totalBytes)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => live2dThumbInputRef.current?.click()}
                      className="kora-btn-tonal rounded-xl px-3 text-xs"
                    >
                      썸네일 변경
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingPackId(null)}
                      className="kora-btn-glass rounded-xl px-3 text-xs"
                    >
                      닫기
                    </button>
                  </div>
                </div>

                {editingPack.vrmMeta.warnings.length > 0 && (
                  <div
                    className="rounded-xl border px-3 py-2 text-xs leading-relaxed"
                    style={{
                      backgroundColor: 'var(--kora-warn-soft)',
                      borderColor: 'var(--kora-warn-border)',
                      color: 'var(--kora-warn-text)',
                    }}
                  >
                    {editingPack.vrmMeta.warnings.join(' · ')}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {BUILT_IN_MOODS.map((mood) => {
                    const current = editingPack.vrmMoodBindings?.[mood.key] ?? {};
                    return (
                      <div key={mood.key} className="kora-glass-tile flex flex-col gap-2 rounded-xl p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[13px] font-bold" style={{ color: 'var(--kora-text)' }}>
                            {mood.label}
                          </span>
                          <span className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                            {mood.key}
                          </span>
                        </div>

                        <select
                          aria-label={`${mood.label} VRM 표정 선택`}
                          value={current.expressionName ?? ''}
                          onChange={(e) =>
                            void handleVrmBindingChange(editingPack, mood.key, {
                              expressionName: e.target.value || undefined,
                              weight: current.weight ?? 0.85,
                            })
                          }
                          className="kora-input text-xs"
                        >
                          <option value="">기본 자동 매핑 사용</option>
                          {vrmExpressionChoices.map((expr) => (
                            <option key={expr} value={expr}>
                              표정: {expr}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Section 4: Storage Overview & Orphan Cleanup */}
            <section className="kora-glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
              <div className="flex items-center gap-3">
                <HardDrive className="h-5 w-5 shrink-0" style={{ color: 'var(--kora-accent-text)' }} />
                <div>
                  <p className="text-[14px] font-semibold tabular-nums" style={{ color: 'var(--kora-text)' }}>
                    전체 사용 용량 {formatMegabytes(storageSummary.totalBytes)}
                  </p>
                  <p className="text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                    재사용 대기 보관함 {storageSummary.freelistCount}칸 · 미사용 항목 {storageSummary.orphanCount}건
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onRequestConfirm({
                    title: '미사용 저장 공간 일괄 정리',
                    description:
                      '연결이 끊어진 보관 칸과 미사용 데이터를 모두 0바이트로 덮어써 용량을 회수합니다. 진행할까요?',
                    confirmLabel: '일괄 정리 실행',
                    onConfirm: async () => {
                      const res = await storage.cleanupOrphanedStorage();
                      await onPacksChanged();
                      onToast(
                        `미사용 항목 ${res.reclaimedKeys.length}건, ${formatMegabytes(res.reclaimedBytes)}를 정리했습니다.`,
                        'success'
                      );
                    },
                  })
                }
                className="kora-btn-danger-soft inline-flex items-center gap-1.5 rounded-xl px-3.5 text-xs"
              >
                <Trash2 className="h-4 w-4" />
                미사용 공간 정리
              </button>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
