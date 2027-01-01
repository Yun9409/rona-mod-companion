import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  FileAudio,
  ImagePlus,
  Maximize2,
  MessageCircleHeart,
  Move,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import {
  clampViewerTransform,
  evaluateAvatarGesture,
  type AvatarAdapter,
  type AvatarRuntimeStatus,
  type AvatarTouchReaction,
} from '../avatars/avatarAdapter.ts';
import { createAvatarAdapter } from '../avatars/avatarFactory.ts';
import { normalizeVtsInitialViewerTransform } from '../avatars/vtsPackParser.ts';
import { getCompanionStorage } from '../services/companionStorage.ts';
import { resolveGimmickDisplayLabel } from '../services/gimmickLabelService.ts';
import {
  SILENT_LIP_SYNC_FRAME,
  evaluateSpeechLipSyncCurve,
} from '../services/lipSyncEngine.ts';
import {
  DEFAULT_AVATAR_VIEWER_TRANSFORM,
  getMoodLabel,
  resolveStageLightingTone,
  type AvatarPackRecord,
  type AvatarViewerTransform,
  type CompanionCharacter,
  type CompanionStageSettings,
  type Live2dQuickAction,
  type MoodKey,
} from '../types/companion.ts';

export interface StageCanvasProps {
  character: CompanionCharacter | null;
  avatarPack: AvatarPackRecord | null;
  cubismCoreVersion: number;
  spineRuntimeVersion: number;
  settings: CompanionStageSettings;
  compactMode: boolean;
  currentMood: MoodKey;
  currentMoodIntensity: number;
  dialogueQueue: string[];
  queueIndex: number;
  innerThought?: string;
  streamingText?: string;
  isGenerating: boolean;
  audioLipLevel: number;
  audioLipPlaying: boolean;
  onPlaySampleAudio: () => void;
  onPlayLocalAudio: (file: File) => void;
  onStopAudio: () => void;
  onAdvanceQueue: () => void;
  onExitCompactMode: () => void;
  onUserInteraction?: () => void;
  onRestoreBaseMood?: () => void;
  onSaveViewerTransform?: (packId: string, transform: AvatarViewerTransform) => void;
  onOpenAvatarRegistry: () => void;
  onOpenSettings: () => void;
}

const LONG_PRESS_PET_MS = 380;
const DOUBLE_TAP_WINDOW_MS = 320;

function getDefaultTransformForPack(pack: AvatarPackRecord | null): AvatarViewerTransform {
  const vtsInit = pack?.live2dMeta?.vtsMeta?.initialTransform;
  if (vtsInit) {
    return clampViewerTransform(normalizeVtsInitialViewerTransform(vtsInit));
  }
  return { ...DEFAULT_AVATAR_VIEWER_TRANSFORM };
}

const DEFAULT_TOP_BUBBLE_SAFE_INSET_RATIO = 0.21;

export const StageCanvas: React.FC<StageCanvasProps> = ({
  character,
  avatarPack,
  cubismCoreVersion,
  spineRuntimeVersion,
  settings,
  compactMode,
  currentMood,
  currentMoodIntensity,
  dialogueQueue,
  queueIndex,
  innerThought,
  streamingText,
  isGenerating,
  audioLipLevel,
  audioLipPlaying,
  onPlaySampleAudio,
  onPlayLocalAudio,
  onStopAudio,
  onAdvanceQueue,
  onExitCompactMode,
  onUserInteraction,
  onRestoreBaseMood,
  onSaveViewerTransform,
  onOpenAvatarRegistry,
  onOpenSettings,
}) => {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const avatarMountRef = useRef<HTMLDivElement | null>(null);
  const topBubbleOverlayRef = useRef<HTMLDivElement | null>(null);
  const stageAudioInputRef = useRef<HTMLInputElement | null>(null);
  const adapterRef = useRef<AvatarAdapter | null>(null);

  // Gesture & cooldown refs
  const lastTouchAtRef = useRef<number>(0);
  const lastTapUpAtRef = useRef<number>(0);
  const recentTapTimestampsRef = useRef<number[]>([]);
  const touchCountRef = useRef<number>(0);
  const touchRevertTimerRef = useRef<number | null>(null);
  const lookResetTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const viewerSaveTimerRef = useRef<number | null>(null);
  const restoreFullLengthRef = useRef<boolean>(false);

  // Multi-pointer pinch/pan & gesture state
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchSessionRef = useRef<{
    initialDistance: number;
    initialMidX: number;
    initialMidY: number;
    startTransform: AvatarViewerTransform;
  } | null>(null);
  const pointerGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    mode: 'pending' | 'pan' | 'pet';
    startTransform: AvatarViewerTransform;
  } | null>(null);

  const [runtimeStatus, setRuntimeStatus] = useState<AvatarRuntimeStatus>({ mode: 'empty' });
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [topSafeInsetRatio, setTopSafeInsetRatio] = useState<number>(() =>
    !compactMode && settings.displayMode === 'bubble' ? DEFAULT_TOP_BUBBLE_SAFE_INSET_RATIO : 0
  );
  const topSafeInsetRatioRef = useRef<number>(topSafeInsetRatio);
  topSafeInsetRatioRef.current = topSafeInsetRatio;
  const [typedLength, setTypedLength] = useState(0);
  const [touchReaction, setTouchReaction] = useState<AvatarTouchReaction | null>(null);
  const [panMode, setPanMode] = useState(false);
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const [quickActionFilter, setQuickActionFilter] = useState<'all' | 'expression' | 'prop' | 'motion'>('all');
  const [quickActionQuery, setQuickActionQuery] = useState('');
  const [activeQuickToggles, setActiveQuickToggles] = useState<Record<string, boolean>>({});
  const [quickSliderValues, setQuickSliderValues] = useState<Record<string, number>>({});
  const [lightingClockTick, setLightingClockTick] = useState(() => Date.now());

  const [viewerTransform, setViewerTransform] = useState<AvatarViewerTransform>(() =>
    clampViewerTransform(avatarPack?.viewerTransform ?? getDefaultTransformForPack(avatarPack))
  );
  const viewerTransformRef = useRef<AvatarViewerTransform>(viewerTransform);
  viewerTransformRef.current = viewerTransform;

  const quickActions = useMemo<Live2dQuickAction[]>(() => {
    if (!avatarPack || avatarPack.avatarType !== 'live2d') return [];
    return avatarPack.live2dQuickActions ?? avatarPack.live2dMeta?.quickActions ?? [];
  }, [avatarPack]);

  const activeLightingTone = useMemo(
    () =>
      resolveStageLightingTone(
        settings.stageLightingMode,
        settings.stageLightingTone,
        new Date(lightingClockTick)
      ),
    [settings.stageLightingMode, settings.stageLightingTone, lightingClockTick]
  );

  // Periodically update clock when auto stage lighting is active
  useEffect(() => {
    if (settings.stageLightingMode !== 'auto') return;
    setLightingClockTick(Date.now());
    const id = window.setInterval(() => setLightingClockTick(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [settings.stageLightingMode]);

  // Sync viewer transform and reset ephemeral quick action states when switching avatar packs
  useEffect(() => {
    const initial = clampViewerTransform(
      avatarPack?.viewerTransform ?? getDefaultTransformForPack(avatarPack)
    );
    setViewerTransform(initial);
    viewerTransformRef.current = initial;
    setPanMode(false);
    setQuickActionsOpen(false);
    setQuickActionFilter('all');
    setQuickActionQuery('');
    setActiveQuickToggles({});
    setQuickSliderValues({});
    recentTapTimestampsRef.current = [];
  }, [avatarPack?.id]);

  const activeSegment = dialogueQueue[queueIndex] ?? '';
  const activeTextSource = touchReaction ? touchReaction.line : activeSegment;
  const effectiveMood: MoodKey = touchReaction?.mood ?? currentMood;
  const effectiveIntensity = touchReaction?.intensity ?? currentMoodIntensity;
  const isTyping = !isGenerating && activeTextSource.length > 0 && typedLength < activeTextSource.length;
  const displayedText = isGenerating
    ? streamingText?.trim() || '생각을 정리하고 있어요...'
    : activeTextSource.slice(0, typedLength);

  const clearTouchRevertTimer = useCallback(() => {
    if (touchRevertTimerRef.current !== null) {
      window.clearTimeout(touchRevertTimerRef.current);
      touchRevertTimerRef.current = null;
    }
  }, []);

  const clearLookResetTimer = useCallback(() => {
    if (lookResetTimerRef.current !== null) {
      window.clearTimeout(lookResetTimerRef.current);
      lookResetTimerRef.current = null;
    }
  }, []);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const applyViewerTransform = useCallback(
    (next: AvatarViewerTransform, persist = true) => {
      const clamped = clampViewerTransform(next);
      viewerTransformRef.current = clamped;
      setViewerTransform(clamped);

      const adapter = adapterRef.current;
      if (adapter?.setViewerTransform) {
        adapter.setViewerTransform(clamped);
        if (avatarMountRef.current) {
          avatarMountRef.current.style.transform = '';
        }
      } else if (avatarMountRef.current) {
        const tx = clamped.offsetX * 180;
        const ty = clamped.offsetY * 180;
        avatarMountRef.current.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${clamped.scale.toFixed(3)})`;
      }

      if (persist && avatarPack && onSaveViewerTransform) {
        if (viewerSaveTimerRef.current !== null) {
          window.clearTimeout(viewerSaveTimerRef.current);
        }
        const targetPackId = avatarPack.id;
        viewerSaveTimerRef.current = window.setTimeout(() => {
          onSaveViewerTransform(targetPackId, clamped);
          viewerSaveTimerRef.current = null;
        }, 280);
      }
    },
    [avatarPack, onSaveViewerTransform]
  );

  const handleResetViewerTransform = useCallback(() => {
    onUserInteraction?.();
    const initial = getDefaultTransformForPack(avatarPack);
    applyViewerTransform(initial, true);
  }, [avatarPack, applyViewerTransform, onUserInteraction]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      clearTouchRevertTimer();
      clearLookResetTimer();
      clearLongPressTimer();
      if (viewerSaveTimerRef.current !== null) {
        window.clearTimeout(viewerSaveTimerRef.current);
      }
    };
  }, [clearTouchRevertTimer, clearLookResetTimer, clearLongPressTimer]);

  // Clear temporary touch reaction whenever a new dialogue turn, character switch, or setting toggle occurs
  useEffect(() => {
    clearTouchRevertTimer();
    restoreFullLengthRef.current = false;
    setTouchReaction(null);
  }, [dialogueQueue, queueIndex, isGenerating, character?.id, settings.touchReactionEnabled, clearTouchRevertTimer]);

  // Measure top speech bubble height so Live2D framing reserves unobstructed headroom for head & face
  useEffect(() => {
    if (compactMode || settings.displayMode !== 'bubble') {
      setTopSafeInsetRatio(0);
      return;
    }
    const measure = () => {
      const stageEl = stageContainerRef.current;
      const bubbleEl = topBubbleOverlayRef.current;
      if (!stageEl || !bubbleEl) {
        setTopSafeInsetRatio(DEFAULT_TOP_BUBBLE_SAFE_INSET_RATIO);
        return;
      }
      const stageRect = stageEl.getBoundingClientRect();
      const bubbleRect = bubbleEl.getBoundingClientRect();
      if (stageRect.height <= 0 || bubbleRect.height <= 0) {
        setTopSafeInsetRatio(DEFAULT_TOP_BUBBLE_SAFE_INSET_RATIO);
        return;
      }
      const occupiedBottom = Math.max(0, bubbleRect.bottom - stageRect.top + 8);
      const ratio = Math.max(0.18, Math.min(0.32, occupiedBottom / stageRect.height));
      setTopSafeInsetRatio(Number(ratio.toFixed(3)));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    if (stageContainerRef.current) ro.observe(stageContainerRef.current);
    if (topBubbleOverlayRef.current) ro.observe(topBubbleOverlayRef.current);
    return () => ro.disconnect();
  }, [compactMode, settings.displayMode, displayedText, innerThought, settings.showInnerThought]);

  // Sync top safe inset ratio live to the mounted adapter
  useEffect(() => {
    adapterRef.current?.setTopSafeInsetRatio?.(topSafeInsetRatio);
  }, [topSafeInsetRatio]);

  // Reset banner dismissal whenever runtime status changes
  useEffect(() => {
    setBannerDismissed(false);
  }, [runtimeStatus.mode, runtimeStatus.message, avatarPack?.id]);

  // Mount or remount adapter whenever avatar pack or runtime installation changes
  useEffect(() => {
    let cancelled = false;
    const mountEl = avatarMountRef.current;

    if (adapterRef.current) {
      adapterRef.current.dispose();
      adapterRef.current = null;
    }

    if (!mountEl || !avatarPack) {
      setRuntimeStatus({ mode: 'empty' });
      return;
    }

    const adapter = createAvatarAdapter(avatarPack.avatarType);
    adapterRef.current = adapter;
    const storage = getCompanionStorage();

    void adapter
      .mount(mountEl, avatarPack, {
        readBlobBytes: (key) => storage.readBlobBytes(key),
        readCubismCoreBytes: () => storage.readCubismCoreBytes(),
        readSpineRuntimeBytes: () => storage.readSpineRuntimeBytes(),
        settings,
        topSafeInsetRatio: topSafeInsetRatioRef.current,
        onStatusChange: (nextStatus) => {
          if (!cancelled) {
            setBannerDismissed(false);
            setRuntimeStatus(nextStatus);
          }
        },
      })
      .then((status) => {
        if (cancelled) {
          adapter.dispose();
          return;
        }
        setBannerDismissed(false);
        setRuntimeStatus(status);
        adapter.setMood(effectiveMood);
        adapter.setMoodIntensity?.(effectiveIntensity);
        adapter.setAutoBlink(settings.autoBlink);
        adapter.setIdleEyeMovement(settings.idleEyeMovement);
        adapter.setPhysicsEnabled?.(settings.physicsEnabled);
        adapter.setTopSafeInsetRatio?.(topSafeInsetRatioRef.current);
        if (adapter.setViewerTransform) {
          adapter.setViewerTransform(viewerTransformRef.current);
          if (mountEl) mountEl.style.transform = '';
        } else if (mountEl) {
          const vt = viewerTransformRef.current;
          mountEl.style.transform = `translate3d(${(vt.offsetX * 180).toFixed(1)}px, ${(vt.offsetY * 180).toFixed(1)}px, 0) scale(${vt.scale.toFixed(3)})`;
        }
        if (!settings.pointerLookAt) {
          adapter.setLookAt(0, 0);
        }
        const speakingNow =
          settings.lipSyncEnabled &&
          (audioLipPlaying || isTyping || (isGenerating && Boolean(streamingText)));
        if (settings.lipSyncEnabled && audioLipPlaying) {
          adapter.setSpeaking(true);
          adapter.setAudioLipSyncLevel(audioLipLevel);
        } else if (speakingNow) {
          const textForLip = isGenerating && streamingText ? streamingText : activeTextSource;
          const cursorLen = isGenerating && streamingText ? streamingText.length : typedLength;
          const frame = evaluateSpeechLipSyncCurve(textForLip, cursorLen, true, cursorLen * 0.04);
          adapter.setSpeaking(true);
          adapter.setAudioLipSyncLevel(frame.level);
          adapter.setLipSyncViseme?.(frame);
        } else {
          adapter.setSpeaking(false);
          adapter.setAudioLipSyncLevel(0);
          adapter.setLipSyncViseme?.(SILENT_LIP_SYNC_FRAME);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setRuntimeStatus({
          mode: 'error',
          message: err instanceof Error ? err.message : '아바타를 불러오지 못했습니다.',
        });
      });

    return () => {
      cancelled = true;
      adapter.dispose();
      if (adapterRef.current === adapter) {
        adapterRef.current = null;
      }
    };
    // Intentionally remount only when pack content or runtime installation changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avatarPack?.id, avatarPack?.updatedAt, cubismCoreVersion, spineRuntimeVersion]);

  // Live mood & emotion intensity sync
  useEffect(() => {
    adapterRef.current?.setMood(effectiveMood);
    adapterRef.current?.setMoodIntensity?.(effectiveIntensity);
  }, [effectiveMood, effectiveIntensity]);

  // Live liveliness & performance settings sync
  useEffect(() => {
    const adapter = adapterRef.current;
    if (!adapter) return;
    adapter.setAutoBlink(settings.autoBlink);
    adapter.setIdleEyeMovement(settings.idleEyeMovement);
    adapter.setPhysicsEnabled?.(settings.physicsEnabled);
    if (!settings.pointerLookAt) {
      adapter.setLookAt(0, 0);
    }
    if (!settings.lipSyncEnabled) {
      adapter.setSpeaking(false);
      adapter.setAudioLipSyncLevel(0);
      adapter.setLipSyncViseme?.(SILENT_LIP_SYNC_FRAME);
    }
    adapter.updateRenderOptions?.({
      powerSave30Fps: settings.powerSave30Fps,
      maxDpr: settings.maxDpr,
    });
  }, [
    settings.autoBlink,
    settings.idleEyeMovement,
    settings.physicsEnabled,
    settings.pointerLookAt,
    settings.lipSyncEnabled,
    settings.powerSave30Fps,
    settings.maxDpr,
  ]);

  // Typing animation for active queue segment or temporary touch reaction line
  useEffect(() => {
    if (isGenerating || !activeTextSource) {
      setTypedLength(0);
      return;
    }
    if (!touchReaction && restoreFullLengthRef.current) {
      restoreFullLengthRef.current = false;
      setTypedLength(activeTextSource.length);
      return;
    }
    setTypedLength(0);
    const stepMs = Math.max(10, Math.min(60, settings.typingSpeedMs));
    let current = 0;
    const timer = window.setInterval(() => {
      current += 1;
      setTypedLength(current);
      if (current >= activeTextSource.length) {
        window.clearInterval(timer);
      }
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [activeTextSource, queueIndex, isGenerating, settings.typingSpeedMs, touchReaction]);

  // Speaking lip-sync tied cleanly to syllable/vowel analysis and Web Audio AnalyserNode playback
  useEffect(() => {
    const adapter = adapterRef.current;
    if (!adapter) return;
    if (!settings.lipSyncEnabled) {
      adapter.setSpeaking(false);
      adapter.setAudioLipSyncLevel(0);
      adapter.setLipSyncViseme?.(SILENT_LIP_SYNC_FRAME);
      return;
    }

    if (audioLipPlaying) {
      adapter.setSpeaking(audioLipLevel > 0.01);
      adapter.setAudioLipSyncLevel(audioLipLevel);
      return;
    }

    const speakingTextNow = isTyping || (isGenerating && Boolean(streamingText));
    if (speakingTextNow) {
      const textForLip = isGenerating && streamingText ? streamingText : activeTextSource;
      const cursorLen = isGenerating && streamingText ? streamingText.length : typedLength;
      const frame = evaluateSpeechLipSyncCurve(textForLip, cursorLen, true, cursorLen * 0.04);
      adapter.setSpeaking(true);
      adapter.setAudioLipSyncLevel(frame.level);
      adapter.setLipSyncViseme?.(frame);
      return;
    }

    adapter.setSpeaking(false);
    adapter.setAudioLipSyncLevel(0);
    adapter.setLipSyncViseme?.(SILENT_LIP_SYNC_FRAME);
  }, [
    settings.lipSyncEnabled,
    audioLipPlaying,
    audioLipLevel,
    isTyping,
    isGenerating,
    streamingText,
    activeTextSource,
    typedLength,
  ]);

  // Immediately reset lip-sync level to 0 when document goes to background
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        onStopAudio();
        adapterRef.current?.setSpeaking(false);
        adapterRef.current?.setAudioLipSyncLevel(0);
        adapterRef.current?.setLipSyncViseme?.(SILENT_LIP_SYNC_FRAME);
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, [onStopAudio]);

  const scheduleReactionRevert = useCallback(
    (durationMs: number) => {
      clearTouchRevertTimer();
      touchRevertTimerRef.current = window.setTimeout(() => {
        restoreFullLengthRef.current = true;
        setTouchReaction(null);
        onRestoreBaseMood?.();
        touchRevertTimerRef.current = null;
      }, durationMs);
    },
    [clearTouchRevertTimer, onRestoreBaseMood]
  );

  const computeNormalizedCoords = useCallback((clientX: number, clientY: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const normX = Math.max(0, Math.min(1, (clientX - rect.left) / w));
    const normY = Math.max(0, Math.min(1, (clientY - rect.top) / h));
    return {
      normX,
      normY,
      lookX: normX * 2 - 1,
      lookY: normY * 2 - 1,
      width: w,
      height: h,
    };
  }, []);

  const updateLookAtFromClient = useCallback(
    (clientX: number, clientY: number) => {
      if (!settings.pointerLookAt || !adapterRef.current || !stageContainerRef.current) return;
      const rect = stageContainerRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((clientY - rect.top) / rect.height) * 2 - 1;
      adapterRef.current.setLookAt(nx, ny);
    },
    [settings.pointerLookAt]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      updateLookAtFromClient(e.clientX, e.clientY);
    },
    [updateLookAtFromClient]
  );

  const handlePointerLeave = useCallback(() => {
    adapterRef.current?.setLookAt(0, 0);
  }, []);

  const handleWheelZoom = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (!avatarPack) return;
      e.preventDefault();
      onUserInteraction?.();
      const factor = e.deltaY < 0 ? 1.09 : 0.92;
      const cur = viewerTransformRef.current;
      applyViewerTransform({
        ...cur,
        scale: cur.scale * factor,
      });
    },
    [avatarPack, applyViewerTransform, onUserInteraction]
  );

  const handleAvatarPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!avatarPack) return;
      clearLookResetTimer();
      clearLongPressTimer();
      onUserInteraction?.();

      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }

      // 2-finger pinch zoom & drag pan
      if (activePointersRef.current.size >= 2) {
        pointerGestureRef.current = null;
        adapterRef.current?.setPettingState?.(false);
        const pts = Array.from(activePointersRef.current.values());
        const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        pinchSessionRef.current = {
          initialDistance: dist,
          initialMidX: (pts[0].x + pts[1].x) * 0.5,
          initialMidY: (pts[0].y + pts[1].y) * 0.5,
          startTransform: { ...viewerTransformRef.current },
        };
        return;
      }

      const startPanImmediately = panMode || e.shiftKey || e.button === 1;
      const targetEl = e.currentTarget;
      const startX = e.clientX;
      const startY = e.clientY;

      pointerGestureRef.current = {
        pointerId: e.pointerId,
        startX,
        startY,
        lastX: startX,
        lastY: startY,
        moved: false,
        mode: startPanImmediately ? 'pan' : 'pending',
        startTransform: { ...viewerTransformRef.current },
      };

      updateLookAtFromClient(startX, startY);

      // Schedule long-press petting activation when not in pan mode
      if (!startPanImmediately && settings.touchReactionEnabled && !isGenerating) {
        longPressTimerRef.current = window.setTimeout(() => {
          const g = pointerGestureRef.current;
          if (!g || g.pointerId !== e.pointerId || g.mode !== 'pending') return;
          g.mode = 'pet';
          const coords = computeNormalizedCoords(g.lastX, g.lastY, targetEl);
          const hitMatch = adapterRef.current?.hitTest?.(coords.normX, coords.normY) ?? null;
          const evaluated = evaluateAvatarGesture({
            enabled: settings.touchReactionEnabled,
            gesture: 'pet-drag',
            relativeY: coords.normY,
            hitAreaMatch: hitMatch,
            nowMs: Date.now(),
            lastTouchAtMs: lastTouchAtRef.current,
            recentTapTimestamps: recentTapTimestampsRef.current,
            reactionIndex: touchCountRef.current,
          });
          if (evaluated.allowed && evaluated.reaction) {
            lastTouchAtRef.current = evaluated.nextLastTouchAt;
            recentTapTimestampsRef.current = evaluated.nextTapTimestamps;
            touchCountRef.current += 1;
            setTouchReaction(evaluated.reaction);
            clearTouchRevertTimer();
            adapterRef.current?.setPettingState?.(true, coords.lookX, coords.lookY);
            adapterRef.current?.triggerGestureReaction?.(
              'pet-drag',
              evaluated.hitTarget.region,
              evaluated.reaction.mood
            );
          }
        }, LONG_PRESS_PET_MS);
      }
    },
    [
      avatarPack,
      panMode,
      isGenerating,
      settings.touchReactionEnabled,
      clearLookResetTimer,
      clearLongPressTimer,
      clearTouchRevertTimer,
      onUserInteraction,
      updateLookAtFromClient,
      computeNormalizedCoords,
    ]
  );

  const handleAvatarPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (activePointersRef.current.has(e.pointerId)) {
        activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      // Active 2-finger pinch & pan
      if (pinchSessionRef.current && activePointersRef.current.size >= 2) {
        const pts = Array.from(activePointersRef.current.values());
        const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;
        const rect = e.currentTarget.getBoundingClientRect();
        const scaleRatio = dist / pinchSessionRef.current.initialDistance;
        const dx = (midX - pinchSessionRef.current.initialMidX) / Math.max(1, rect.width);
        const dy = (midY - pinchSessionRef.current.initialMidY) / Math.max(1, rect.height);
        applyViewerTransform({
          scale: pinchSessionRef.current.startTransform.scale * scaleRatio,
          offsetX: pinchSessionRef.current.startTransform.offsetX + dx,
          offsetY: pinchSessionRef.current.startTransform.offsetY + dy,
        });
        return;
      }

      updateLookAtFromClient(e.clientX, e.clientY);

      const gesture = pointerGestureRef.current;
      if (!gesture || gesture.pointerId !== e.pointerId) return;
      gesture.lastX = e.clientX;
      gesture.lastY = e.clientY;
      const distance = Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY);

      if (gesture.mode === 'pan') {
        const rect = e.currentTarget.getBoundingClientRect();
        const dx = (e.clientX - gesture.startX) / Math.max(1, rect.width);
        const dy = (e.clientY - gesture.startY) / Math.max(1, rect.height);
        gesture.moved = true;
        applyViewerTransform({
          scale: gesture.startTransform.scale,
          offsetX: gesture.startTransform.offsetX + dx,
          offsetY: gesture.startTransform.offsetY + dy,
        });
        return;
      }

      if (gesture.mode === 'pet') {
        gesture.moved = true;
        const coords = computeNormalizedCoords(e.clientX, e.clientY, e.currentTarget);
        adapterRef.current?.setPettingState?.(true, coords.lookX, coords.lookY);
        return;
      }

      if (distance > 12) {
        gesture.moved = true;
        clearLongPressTimer();
        // Smooth drag over upper/head region starts gentle petting when touch reactions are on
        if (settings.touchReactionEnabled && !isGenerating) {
          const coords = computeNormalizedCoords(e.clientX, e.clientY, e.currentTarget);
          const hitMatch = adapterRef.current?.hitTest?.(coords.normX, coords.normY) ?? null;
          if (coords.normY < 0.45 || hitMatch?.region === 'head' || hitMatch?.region === 'face') {
            gesture.mode = 'pet';
            const evaluated = evaluateAvatarGesture({
              enabled: settings.touchReactionEnabled,
              gesture: 'pet-drag',
              relativeY: coords.normY,
              hitAreaMatch: hitMatch,
              nowMs: Date.now(),
              lastTouchAtMs: lastTouchAtRef.current,
              recentTapTimestamps: recentTapTimestampsRef.current,
              reactionIndex: touchCountRef.current,
            });
            if (evaluated.allowed && evaluated.reaction) {
              lastTouchAtRef.current = evaluated.nextLastTouchAt;
              recentTapTimestampsRef.current = evaluated.nextTapTimestamps;
              touchCountRef.current += 1;
              setTouchReaction(evaluated.reaction);
              clearTouchRevertTimer();
              adapterRef.current?.setPettingState?.(true, coords.lookX, coords.lookY);
            }
          }
        }
      }
    },
    [
      applyViewerTransform,
      updateLookAtFromClient,
      clearLongPressTimer,
      clearTouchRevertTimer,
      computeNormalizedCoords,
      settings.touchReactionEnabled,
      isGenerating,
    ]
  );

  const handleAvatarPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      activePointersRef.current.delete(e.pointerId);
      if (activePointersRef.current.size < 2) {
        pinchSessionRef.current = null;
      }

      clearLongPressTimer();

      const gesture = pointerGestureRef.current;
      if (gesture && gesture.pointerId === e.pointerId) {
        pointerGestureRef.current = null;
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore release failures
        }
      }

      if (e.pointerType !== 'mouse' && settings.pointerLookAt) {
        clearLookResetTimer();
        lookResetTimerRef.current = window.setTimeout(() => {
          adapterRef.current?.setLookAt(0, 0);
          lookResetTimerRef.current = null;
        }, 750);
      }

      if (!gesture) return;

      if (gesture.mode === 'pet') {
        adapterRef.current?.setPettingState?.(false);
        scheduleReactionRevert(2400);
        return;
      }

      if (gesture.mode === 'pan' || gesture.moved) {
        return;
      }

      if (!avatarPack || isGenerating || !settings.touchReactionEnabled) return;

      const now = Date.now();
      const coords = computeNormalizedCoords(e.clientX, e.clientY, e.currentTarget);
      const hitMatch = adapterRef.current?.hitTest?.(coords.normX, coords.normY) ?? null;

      const isDoubleTap =
        lastTapUpAtRef.current > 0 && now - lastTapUpAtRef.current <= DOUBLE_TAP_WINDOW_MS;
      lastTapUpAtRef.current = now;

      const evaluated = evaluateAvatarGesture({
        enabled: settings.touchReactionEnabled,
        gesture: isDoubleTap ? 'double-tap' : 'single-tap',
        relativeY: coords.normY,
        hitAreaMatch: hitMatch,
        nowMs: now,
        lastTouchAtMs: lastTouchAtRef.current,
        recentTapTimestamps: recentTapTimestampsRef.current,
        reactionIndex: touchCountRef.current,
      });

      recentTapTimestampsRef.current = evaluated.nextTapTimestamps;
      if (!evaluated.allowed || !evaluated.reaction) return;

      const reaction = evaluated.reaction;
      lastTouchAtRef.current = evaluated.nextLastTouchAt;
      touchCountRef.current += 1;
      setTouchReaction(reaction);

      if (adapterRef.current?.triggerGestureReaction) {
        adapterRef.current.triggerGestureReaction(
          evaluated.gesture,
          evaluated.hitTarget.region,
          reaction.mood
        );
      } else {
        const legacyMood = reaction.mood === 'angry' ? 'surprised' : reaction.mood;
        adapterRef.current?.triggerInteractionPulse?.(reaction.zone, legacyMood);
      }

      scheduleReactionRevert(reaction.durationMs);
    },
    [
      avatarPack,
      isGenerating,
      settings.pointerLookAt,
      settings.touchReactionEnabled,
      clearLongPressTimer,
      clearLookResetTimer,
      computeNormalizedCoords,
      scheduleReactionRevert,
    ]
  );

  const handleAvatarPointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      activePointersRef.current.delete(e.pointerId);
      if (activePointersRef.current.size < 2) {
        pinchSessionRef.current = null;
      }
      clearLongPressTimer();
      const gesture = pointerGestureRef.current;
      if (gesture && gesture.pointerId === e.pointerId) {
        pointerGestureRef.current = null;
      }
      adapterRef.current?.setPettingState?.(false);
      adapterRef.current?.setLookAt(0, 0);
    },
    [clearLongPressTimer]
  );

  const handleTriggerQuickAction = useCallback(
    (action: Live2dQuickAction) => {
      onUserInteraction?.();
      const adapter = adapterRef.current;
      if (!adapter) return;

      if (action.controlType === 'trigger') {
        adapter.triggerQuickActionMotion?.(action.motionFile, action.motionGroup);
        return;
      }

      if (action.controlType === 'toggle') {
        setActiveQuickToggles((prev) => {
          const nextActive = !prev[action.id];
          if (action.expressionName) {
            adapter.setQuickActionExpression?.(action.expressionName, nextActive);
          }
          if (action.parameterId) {
            if (adapter.toggleQuickActionParameter) {
              adapter.toggleQuickActionParameter(action.parameterId, nextActive);
            } else {
              adapter.setQuickActionParameter?.(
                action.parameterId,
                nextActive ? (action.activeValue ?? 1) : null
              );
            }
          }
          return { ...prev, [action.id]: nextActive };
        });
      }
    },
    [onUserInteraction]
  );

  const handleQuickSliderChange = useCallback(
    (action: Live2dQuickAction, value: number) => {
      onUserInteraction?.();
      setQuickSliderValues((prev) => ({ ...prev, [action.id]: value }));
      if (action.parameterId) {
        adapterRef.current?.setQuickActionParameter?.(action.parameterId, value);
      }
    },
    [onUserInteraction]
  );

  const handleResetQuickActions = useCallback(() => {
    onUserInteraction?.();
    const adapter = adapterRef.current;
    for (const action of quickActions) {
      if (action.expressionName) {
        adapter?.setQuickActionExpression?.(action.expressionName, false);
      }
      if (action.parameterId) {
        adapter?.setQuickActionParameter?.(action.parameterId, null);
      }
    }
    setActiveQuickToggles({});
    setQuickSliderValues({});
  }, [quickActions, onUserInteraction]);

  const handleStageTap = useCallback(() => {
    onUserInteraction?.();
    if (isGenerating || !activeTextSource) return;
    if (typedLength < activeTextSource.length) {
      setTypedLength(activeTextSource.length);
      return;
    }
    if (touchReaction) {
      clearTouchRevertTimer();
      restoreFullLengthRef.current = true;
      setTouchReaction(null);
      onRestoreBaseMood?.();
      return;
    }
    if (queueIndex < dialogueQueue.length - 1) {
      onAdvanceQueue();
    }
  }, [
    onUserInteraction,
    isGenerating,
    activeTextSource,
    typedLength,
    touchReaction,
    clearTouchRevertTimer,
    onRestoreBaseMood,
    queueIndex,
    dialogueQueue.length,
    onAdvanceQueue,
  ]);

  const hasMoreSegments = !touchReaction && queueIndex < dialogueQueue.length - 1;
  const moodLabel = getMoodLabel(effectiveMood, avatarPack?.customMoodLabels);
  const showThought =
    !compactMode &&
    !touchReaction &&
    settings.showInnerThought &&
    Boolean(innerThought?.trim()) &&
    !isGenerating;

  const isViewerModified =
    Math.abs(viewerTransform.scale - getDefaultTransformForPack(avatarPack).scale) > 0.02 ||
    Math.abs(viewerTransform.offsetX - getDefaultTransformForPack(avatarPack).offsetX) > 0.01 ||
    Math.abs(viewerTransform.offsetY - getDefaultTransformForPack(avatarPack).offsetY) > 0.01;

  const filteredQuickActions = useMemo(() => {
    const query = quickActionQuery.trim().toLowerCase();
    return quickActions.filter((action) => {
      if (quickActionFilter === 'expression' && action.category !== 'expression') {
        return false;
      }
      if (
        quickActionFilter === 'prop' &&
        action.category !== 'prop' &&
        action.category !== 'outfit' &&
        action.category !== 'parameter'
      ) {
        return false;
      }
      if (quickActionFilter === 'motion' && action.category !== 'motion') {
        return false;
      }
      if (query) {
        const displayLabel = resolveGimmickDisplayLabel(action, avatarPack?.gimmickDisplayLabels);
        const hay = `${displayLabel} ${action.label} ${action.originalLabel ?? ''} ${action.expressionName ?? ''} ${action.parameterId ?? ''} ${action.hotkeyHint ?? ''}`.toLowerCase();
        return hay.includes(query);
      }
      return true;
    });
  }, [quickActions, quickActionFilter, quickActionQuery, avatarPack?.gimmickDisplayLabels]);

  const activeToggleCount = Object.values(activeQuickToggles).filter(Boolean).length;

  return (
    <section
      ref={stageContainerRef}
      data-stage-lighting={activeLightingTone ?? 'off'}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="stage-aurora-backdrop relative flex flex-1 flex-col overflow-hidden"
    >
      {/* Persistent 44x44 touch-target restore button in Compact View */}
      {compactMode && (
        <button
          type="button"
          onClick={onExitCompactMode}
          className="touch-target kora-btn-glass absolute right-3 top-3 z-30 rounded-xl shadow-md"
          aria-label="전체 화면으로 복귀"
          title="전체 화면으로 복귀"
        >
          <Maximize2 className="h-5 w-5" />
        </button>
      )}

      {/* Hidden audio file input for stage lip-sync testing */}
      <input
        ref={stageAudioInputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.ogg,.m4a,.webm"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onPlayLocalAudio(file);
        }}
      />

      {/* Top status notices (Cubism Core / Spine Runtime / WebGL fallback & blank-frame diagnostic banner) */}
      {!compactMode &&
        !bannerDismissed &&
        (runtimeStatus.needsCubismCore ||
          runtimeStatus.needsSpineRuntime ||
          runtimeStatus.mode === 'reserved' ||
          runtimeStatus.mode === 'error' ||
          (runtimeStatus.mode === 'fallback-thumbnail' && Boolean(runtimeStatus.message)) ||
          (runtimeStatus.mode === 'ready' && Boolean(runtimeStatus.message))) && (
          <div
            role="status"
            data-runtime-status-banner="true"
            className="z-30 mx-3 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 kora-glass-card"
          >
            <div
              className="flex min-w-0 flex-1 items-start gap-2 text-xs"
              style={{
                color:
                  runtimeStatus.mode === 'error'
                    ? 'var(--kora-danger-text)'
                    : 'var(--kora-warn-text)',
              }}
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 break-words leading-snug">{runtimeStatus.message}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {(runtimeStatus.needsCubismCore || runtimeStatus.needsSpineRuntime) && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="kora-btn-tonal inline-flex items-center gap-1.5 rounded-xl px-3 text-xs"
                >
                  <Settings className="h-3.5 w-3.5" />
                  {runtimeStatus.needsSpineRuntime ? '런타임 등록' : '코어 등록'}
                </button>
              )}
              {!runtimeStatus.needsCubismCore &&
                !runtimeStatus.needsSpineRuntime &&
                (runtimeStatus.mode === 'error' || runtimeStatus.mode === 'fallback-thumbnail') && (
                  <button
                    type="button"
                    onClick={onOpenAvatarRegistry}
                    className="kora-btn-tonal inline-flex items-center gap-1.5 rounded-xl px-3 text-xs"
                  >
                    아바타 관리
                  </button>
                )}
              <button
                type="button"
                onClick={() => setBannerDismissed(true)}
                className="touch-target rounded-xl kora-btn-glass"
                aria-label="알림 배너 닫기"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

      {/* Avatar layer */}
      <div className="relative flex-1 overflow-hidden">
        <div
          ref={avatarMountRef}
          className="absolute inset-0 z-0"
          style={{ transformOrigin: '50% 60%', transition: panMode ? 'none' : 'transform 120ms ease-out' }}
        />

        {/* Interactive Avatar Touch, Petting, Pinch-Zoom & Drag-Pan Surface */}
        {avatarPack && (
          <div
            role="presentation"
            data-avatar-interaction-layer="true"
            onWheel={handleWheelZoom}
            onPointerDown={handleAvatarPointerDown}
            onPointerMove={handleAvatarPointerMove}
            onPointerUp={handleAvatarPointerUp}
            onPointerCancel={handleAvatarPointerCancel}
            className={`absolute inset-0 z-10 ${
              panMode
                ? 'cursor-grab active:cursor-grabbing'
                : settings.touchReactionEnabled
                  ? 'cursor-pointer'
                  : 'cursor-default'
            }`}
            style={{ touchAction: 'none' }}
          />
        )}

        {/* Stage Viewer Controls (Pan Mode, One-Tap Reset, Quick Actions) */}
        {!compactMode && avatarPack && (
          <div
            className={`absolute left-3 z-20 flex items-center gap-1.5 ${
              settings.displayMode === 'bubble' ? 'bottom-3' : 'top-3'
            }`}
          >
            <button
              type="button"
              data-viewer-pan-toggle="true"
              onClick={() => setPanMode((prev) => !prev)}
              className={`touch-target rounded-xl shadow-sm ${
                panMode ? 'kora-btn-primary' : 'kora-btn-glass'
              }`}
              aria-label={panMode ? '구도 이동 모드 끄기' : '구도 이동 모드 켜기'}
              title={panMode ? '구도 이동 모드 끄기' : '구도 이동 모드 켜기'}
            >
              <Move className="h-5 w-5" />
            </button>

            <button
              type="button"
              data-viewer-reset-btn="true"
              onClick={handleResetViewerTransform}
              className={`touch-target rounded-xl shadow-sm ${
                isViewerModified ? 'kora-btn-tonal' : 'kora-btn-glass'
              }`}
              aria-label="초기 구도 복귀"
              title="초기 구도 복귀"
            >
              <RotateCcw className="h-5 w-5" />
            </button>

            {quickActions.length > 0 && (
              <button
                type="button"
                data-quick-actions-toggle="true"
                onClick={() => setQuickActionsOpen((prev) => !prev)}
                className={`touch-target relative rounded-xl shadow-sm ${
                  quickActionsOpen || activeToggleCount > 0 ? 'kora-btn-primary' : 'kora-btn-glass'
                }`}
                aria-label="빠른 액션 열기"
                title="빠른 액션 열기"
              >
                <SlidersHorizontal className="h-5 w-5" />
              </button>
            )}

            {isViewerModified && (
              <span
                className="rounded-xl px-2.5 py-1.5 text-xs font-semibold tabular-nums kora-glass-card"
                style={{ color: 'var(--kora-text)' }}
              >
                {Math.round(viewerTransform.scale * 100)}%
              </span>
            )}
          </div>
        )}

        {/* Stage Audio Lip-Sync Sample Test Controls */}
        {!compactMode && avatarPack && settings.lipSyncEnabled && (
          <div
            className={`absolute right-3 z-20 flex items-center gap-1.5 ${
              settings.displayMode === 'bubble' ? 'bottom-3' : 'top-3'
            }`}
          >
            <button
              type="button"
              onClick={audioLipPlaying ? onStopAudio : onPlaySampleAudio}
              className={`touch-target rounded-xl shadow-sm ${
                audioLipPlaying ? 'kora-btn-primary' : 'kora-btn-glass'
              }`}
              aria-label={audioLipPlaying ? '오디오 립싱크 정지' : '음성 샘플 립싱크 테스트'}
              title={audioLipPlaying ? '오디오 립싱크 정지' : '음성 샘플 립싱크 테스트'}
            >
              {audioLipPlaying ? <Square className="h-4 w-4 fill-current" /> : <Volume2 className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={() => stageAudioInputRef.current?.click()}
              className="touch-target rounded-xl kora-btn-glass shadow-sm"
              aria-label="로컬 오디오 파일로 립싱크 테스트"
              title="로컬 오디오 파일로 립싱크 테스트"
            >
              <FileAudio className="h-5 w-5" />
            </button>
          </div>
        )}

        {/* Floating Live2D Quick Actions Panel */}
        {!compactMode && avatarPack && quickActionsOpen && quickActions.length > 0 && (
          <div
            data-quick-actions-panel="true"
            className={`kora-glass-modal absolute inset-x-3 z-30 flex max-h-[42vh] flex-col gap-2.5 overflow-x-hidden overflow-y-auto rounded-2xl p-3 sm:left-3 sm:right-auto sm:w-96 ${
              settings.displayMode === 'bubble' ? 'bottom-16' : 'top-16'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-[13px] font-bold" style={{ color: 'var(--kora-text)' }}>
                  빠른 액션 · 소품과 표정
                </span>
                <span className="shrink-0 text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                  {filteredQuickActions.length}개
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleResetQuickActions}
                  className="kora-btn-glass rounded-xl px-2.5 text-xs"
                >
                  초기화
                </button>
                <button
                  type="button"
                  onClick={() => setQuickActionsOpen(false)}
                  className="touch-target rounded-xl kora-btn-glass"
                  aria-label="빠른 액션 닫기"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {quickActions.length > 12 && (
              <div className="flex flex-col gap-2">
                <input
                  type="text"
                  aria-label="빠른 액션 검색"
                  value={quickActionQuery}
                  onChange={(e) => setQuickActionQuery(e.target.value)}
                  placeholder="표정 · 소품 이름으로 검색..."
                  className="kora-input w-full text-xs"
                />
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { key: 'all', label: '전체' },
                      { key: 'expression', label: '표정' },
                      { key: 'prop', label: '소품' },
                      { key: 'motion', label: '모션' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setQuickActionFilter(tab.key)}
                      className={`rounded-xl px-2 text-xs ${
                        quickActionFilter === tab.key ? 'kora-btn-tonal' : 'kora-btn-glass'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Toggle & Trigger Pills */}
            {filteredQuickActions.some((a) => a.controlType !== 'slider') && (
              <div className="grid grid-cols-2 gap-1.5">
                {filteredQuickActions
                  .filter((a) => a.controlType !== 'slider')
                  .map((action) => {
                    const isOn = Boolean(activeQuickToggles[action.id]);
                    const displayLabel = resolveGimmickDisplayLabel(
                      action,
                      avatarPack?.gimmickDisplayLabels
                    );
                    return (
                      <button
                        key={action.id}
                        type="button"
                        onClick={() => handleTriggerQuickAction(action)}
                        title={
                          action.hotkeyHint
                            ? `${displayLabel} · ${action.hotkeyHint}`
                            : displayLabel
                        }
                        className={`truncate rounded-xl px-3 text-xs ${
                          isOn ? 'kora-btn-primary' : 'kora-btn-glass'
                        }`}
                      >
                        {displayLabel}
                      </button>
                    );
                  })}
              </div>
            )}

            {filteredQuickActions.length === 0 && (
              <p className="py-2 text-center text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                조건에 맞는 표정이나 소품이 없습니다.
              </p>
            )}

            {/* Continuous Parameter Sliders */}
            {filteredQuickActions
              .filter((a) => a.controlType === 'slider')
              .map((action) => {
                const min = action.minValue ?? 0;
                const max = action.maxValue ?? 1;
                const val = quickSliderValues[action.id] ?? action.defaultValue ?? min;
                const displayLabel = resolveGimmickDisplayLabel(
                  action,
                  avatarPack?.gimmickDisplayLabels
                );
                return (
                  <div key={action.id} className="flex flex-col gap-1 rounded-xl border px-3 py-2" style={{ borderColor: 'var(--kora-border)' }}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate font-semibold" style={{ color: 'var(--kora-text)' }}>
                        {displayLabel}
                      </span>
                      <span className="tabular-nums font-semibold" style={{ color: 'var(--kora-accent-text)' }}>
                        {val.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label={displayLabel}
                      min={min}
                      max={max}
                      step={0.05}
                      value={val}
                      onChange={(e) => handleQuickSliderChange(action, Number(e.target.value))}
                      className="w-full"
                    />
                  </div>
                );
              })}
          </div>
        )}

        {/* Empty avatar onboarding */}
        {!avatarPack && (
          <div className="absolute inset-0 z-20 flex items-center justify-center p-5">
            <div className="kora-glass-card flex max-w-sm flex-col items-center gap-3 rounded-3xl p-6 text-center">
              <div
                className="flex h-16 w-16 items-center justify-center rounded-2xl"
                style={{
                  backgroundColor: 'var(--kora-accent-soft)',
                  color: 'var(--kora-accent-text)',
                  border: '1px solid var(--kora-accent-border)',
                }}
              >
                {character?.portraitDataUrl ? (
                  <img
                    src={character.portraitDataUrl}
                    alt={character.name}
                    className="h-full w-full rounded-2xl object-cover"
                  />
                ) : (
                  <MessageCircleHeart className="h-8 w-8" />
                )}
              </div>
              <div>
                <h2 className="text-[16px] font-bold" style={{ color: 'var(--kora-text)' }}>
                  {character ? `${character.name} 아바타 연결하기` : '동반자 아바타 등록하기'}
                </h2>
                <p className="mt-1 text-[13px] leading-relaxed" style={{ color: 'var(--kora-text-secondary)' }}>
                  정적 표정 세트, Live2D, Spine, VRM 아바타를 등록하면 감정에 맞춰 표정이 바뀌는 스테이지가 열립니다.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAvatarRegistry}
                className="kora-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px]"
              >
                <ImagePlus className="h-4 w-4" />
                아바타 등록 열기
              </button>
            </div>
          </div>
        )}

        {/* Compact Mode Minimal Speech Bubble */}
        {compactMode && displayedText && (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-3 sm:px-6">
            <button
              type="button"
              onClick={handleStageTap}
              className="pointer-events-auto w-full max-w-lg rounded-2xl border px-4 py-3 text-left backdrop-blur-md transition-transform active:scale-[0.99]"
              style={{
                backgroundColor: 'var(--stage-bubble-bg)',
                borderColor: 'var(--kora-border-strong)',
                boxShadow: 'var(--kora-matte-shadow)',
              }}
            >
              <div className="mb-1 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-bold" style={{ color: 'var(--kora-text)' }}>
                    {character?.name || '동반자'}
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--kora-accent-soft)',
                      color: 'var(--kora-accent-text)',
                    }}
                  >
                    {touchReaction ? touchReaction.zoneLabel : moodLabel}
                  </span>
                </div>
                {!touchReaction && dialogueQueue.length > 1 && !isGenerating && (
                  <span className="text-xs font-medium tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                    {queueIndex + 1} / {dialogueQueue.length}
                  </span>
                )}
              </div>
              <p className="text-[14px] leading-relaxed" style={{ color: 'var(--kora-text)' }}>
                {displayedText}
                {(isTyping || isGenerating) && (
                  <span
                    className="companion-caret ml-0.5 inline-block h-4 w-0.5 align-middle"
                    style={{ backgroundColor: 'var(--kora-accent)' }}
                  />
                )}
              </p>
            </button>
          </div>
        )}

        {/* Mode 1: Speech Bubble overlay */}
        {!compactMode && settings.displayMode === 'bubble' && (displayedText || showThought) && (
          <div
            ref={topBubbleOverlayRef}
            data-top-dialogue-bubble="true"
            className="pointer-events-none absolute inset-x-0 top-3 z-20 flex flex-col items-center gap-2 px-3 sm:top-5 sm:px-6"
          >
            {showThought && innerThought && (
              <div
                className="pointer-events-auto max-w-md rounded-2xl border border-dashed px-3.5 py-2 text-xs leading-relaxed shadow-sm"
                style={{
                  backgroundColor: 'var(--stage-thought-bg)',
                  borderColor: 'var(--kora-accent-border)',
                  color: 'var(--kora-text-secondary)',
                }}
              >
                <span className="mr-1.5 inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--kora-accent-text)' }}>
                  <Sparkles className="h-3.5 w-3.5" />
                  속마음
                </span>
                {innerThought}
              </div>
            )}

            <button
              type="button"
              onClick={handleStageTap}
              className="pointer-events-auto relative w-full max-w-xl rounded-3xl border px-4 py-3.5 text-left transition-transform active:scale-[0.99]"
              style={{
                backgroundColor: 'var(--stage-bubble-bg)',
                borderColor: 'var(--kora-border-strong)',
                boxShadow: 'var(--kora-matte-shadow)',
              }}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-bold" style={{ color: 'var(--kora-text)' }}>
                    {character?.name || '동반자'}
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--kora-accent-soft)',
                      color: 'var(--kora-accent-text)',
                    }}
                  >
                    {moodLabel}
                  </span>
                  {touchReaction && (
                    <span
                      className="rounded-full px-2 py-0.5 text-xs font-medium"
                      style={{
                        backgroundColor: 'var(--kora-surface-2)',
                        color: 'var(--kora-text-secondary)',
                        border: '1px solid var(--kora-border)',
                      }}
                    >
                      {touchReaction.zoneLabel}
                    </span>
                  )}
                </div>
                {!touchReaction && dialogueQueue.length > 1 && !isGenerating && (
                  <span className="text-xs font-medium tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                    {queueIndex + 1} / {dialogueQueue.length}
                  </span>
                )}
              </div>

              <p className="text-[15px] leading-relaxed" style={{ color: 'var(--kora-text)' }}>
                {displayedText}
                {(isTyping || isGenerating) && (
                  <span
                    className="companion-caret ml-0.5 inline-block h-4 w-0.5 align-middle"
                    style={{ backgroundColor: 'var(--kora-accent)' }}
                  />
                )}
              </p>

              {!isGenerating && (isTyping || hasMoreSegments) && (
                <div
                  className="mt-2 flex items-center justify-end gap-1 text-xs font-medium"
                  style={{ color: 'var(--kora-accent-text)' }}
                >
                  <span>{isTyping ? '탭하여 전체 보기' : '탭하여 다음 대사'}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </div>
              )}
            </button>
          </div>
        )}

        {/* Mode 2: Visual Novel Bottom Dialogue Box */}
        {!compactMode && settings.displayMode === 'visual-novel' && (displayedText || showThought) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col gap-2 px-3 sm:px-5">
            {showThought && innerThought && (
              <div
                className="pointer-events-auto self-end rounded-2xl border border-dashed px-3.5 py-2 text-xs leading-relaxed"
                style={{
                  maxWidth: 'min(92%, 34rem)',
                  backgroundColor: 'var(--stage-thought-bg)',
                  borderColor: 'var(--kora-accent-border)',
                  color: 'var(--kora-text-secondary)',
                }}
              >
                <span className="mr-1.5 inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--kora-accent-text)' }}>
                  <Sparkles className="h-3.5 w-3.5" />
                  속마음
                </span>
                {innerThought}
              </div>
            )}

            <button
              type="button"
              onClick={handleStageTap}
              className="pointer-events-auto w-full rounded-2xl border px-4 py-3.5 text-left backdrop-blur-md transition-transform active:scale-[0.995]"
              style={{
                backgroundColor: 'var(--stage-vn-bg)',
                borderColor: 'var(--kora-border-strong)',
                boxShadow: 'var(--kora-matte-shadow)',
                minHeight: '112px',
              }}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="rounded-lg px-2.5 py-0.5 text-[13px] font-bold"
                    style={{
                      backgroundColor: 'var(--kora-accent)',
                      color: 'var(--kora-accent-ink)',
                    }}
                  >
                    {character?.name || '동반자'}
                  </span>
                  <span
                    className="rounded-full px-2.5 py-0.5 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--kora-surface-2)',
                      color: 'var(--kora-text-secondary)',
                      border: '1px solid var(--kora-border)',
                    }}
                  >
                    {moodLabel}
                  </span>
                  {touchReaction && (
                    <span
                      className="rounded-full px-2.5 py-0.5 text-xs font-medium"
                      style={{
                        backgroundColor: 'var(--kora-accent-soft)',
                        color: 'var(--kora-accent-text)',
                      }}
                    >
                      {touchReaction.zoneLabel}
                    </span>
                  )}
                </div>

                {!touchReaction && dialogueQueue.length > 1 && !isGenerating && (
                  <div className="flex items-center gap-1.5">
                    {dialogueQueue.map((_, idx) => (
                      <span
                        key={idx}
                        className="h-2 w-2 rounded-full transition-opacity"
                        style={{
                          backgroundColor:
                            idx === queueIndex ? 'var(--kora-accent)' : 'var(--kora-border-strong)',
                          opacity: idx <= queueIndex ? 1 : 0.45,
                        }}
                      />
                    ))}
                    <span className="ml-1 text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                      {queueIndex + 1}/{dialogueQueue.length}
                    </span>
                  </div>
                )}
              </div>

              <p className="text-[15px] leading-relaxed" style={{ color: 'var(--kora-text)' }}>
                {displayedText}
                {(isTyping || isGenerating) && (
                  <span
                    className="companion-caret ml-0.5 inline-block h-4 w-0.5 align-middle"
                    style={{ backgroundColor: 'var(--kora-accent)' }}
                  />
                )}
              </p>

              {!isGenerating && (isTyping || hasMoreSegments) && (
                <div
                  className="mt-2 flex items-center justify-end gap-1 text-xs font-medium"
                  style={{ color: 'var(--kora-accent-text)' }}
                >
                  <span>{isTyping ? '탭하여 즉시 표시' : '탭하여 이어서 보기'}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </div>
              )}
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
