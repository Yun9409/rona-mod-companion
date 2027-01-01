import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  FileAudio,
  ImagePlus,
  Maximize2,
  MessageCircleHeart,
  Settings,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import {
  evaluateAvatarTouchInteraction,
  type AvatarAdapter,
  type AvatarRuntimeStatus,
  type AvatarTouchReaction,
} from '../avatars/avatarAdapter.ts';
import { createAvatarAdapter } from '../avatars/avatarFactory.ts';
import { getCompanionStorage } from '../services/companionStorage.ts';
import {
  SILENT_LIP_SYNC_FRAME,
  evaluateSpeechLipSyncCurve,
} from '../services/lipSyncEngine.ts';
import {
  getMoodLabel,
  type AvatarPackRecord,
  type CompanionCharacter,
  type CompanionStageSettings,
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
  onOpenAvatarRegistry: () => void;
  onOpenSettings: () => void;
}

export const StageCanvas: React.FC<StageCanvasProps> = ({
  character,
  avatarPack,
  cubismCoreVersion,
  spineRuntimeVersion,
  settings,
  compactMode,
  currentMood,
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
  onOpenAvatarRegistry,
  onOpenSettings,
}) => {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const avatarMountRef = useRef<HTMLDivElement | null>(null);
  const stageAudioInputRef = useRef<HTMLInputElement | null>(null);
  const adapterRef = useRef<AvatarAdapter | null>(null);
  const lastTouchAtRef = useRef<number>(0);
  const touchCountRef = useRef<number>(0);
  const touchRevertTimerRef = useRef<number | null>(null);
  const lookResetTimerRef = useRef<number | null>(null);
  const restoreFullLengthRef = useRef<boolean>(false);
  const pointerGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);

  const [runtimeStatus, setRuntimeStatus] = useState<AvatarRuntimeStatus>({ mode: 'empty' });
  const [typedLength, setTypedLength] = useState(0);
  const [touchReaction, setTouchReaction] = useState<AvatarTouchReaction | null>(null);

  const activeSegment = dialogueQueue[queueIndex] ?? '';
  const activeTextSource = touchReaction ? touchReaction.line : activeSegment;
  const effectiveMood: MoodKey = touchReaction?.mood ?? currentMood;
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

  // Cleanup ephemeral timers on unmount
  useEffect(() => {
    return () => {
      clearTouchRevertTimer();
      clearLookResetTimer();
    };
  }, [clearTouchRevertTimer, clearLookResetTimer]);

  // Clear temporary touch reaction whenever a new dialogue turn, character switch, or setting toggle occurs
  useEffect(() => {
    clearTouchRevertTimer();
    restoreFullLengthRef.current = false;
    setTouchReaction(null);
  }, [dialogueQueue, queueIndex, isGenerating, character?.id, settings.touchReactionEnabled, clearTouchRevertTimer]);

  // Mount or remount adapter whenever avatar pack or Cubism Core changes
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
        onStatusChange: (nextStatus) => {
          if (!cancelled) setRuntimeStatus(nextStatus);
        },
      })
      .then((status) => {
        if (cancelled) {
          adapter.dispose();
          return;
        }
        setRuntimeStatus(status);
        adapter.setMood(effectiveMood);
        adapter.setAutoBlink(settings.autoBlink);
        adapter.setIdleEyeMovement(settings.idleEyeMovement);
        if (!settings.pointerLookAt) {
          adapter.setLookAt(0, 0);
        }
        const speakingNow = settings.lipSyncEnabled && (audioLipPlaying || isTyping || (isGenerating && Boolean(streamingText)));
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

  // Live mood sync (includes temporary touch reaction mood override)
  useEffect(() => {
    adapterRef.current?.setMood(effectiveMood);
  }, [effectiveMood]);

  // Live liveliness & performance settings sync
  useEffect(() => {
    const adapter = adapterRef.current;
    if (!adapter) return;
    adapter.setAutoBlink(settings.autoBlink);
    adapter.setIdleEyeMovement(settings.idleEyeMovement);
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

  const handleAvatarPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!avatarPack) return;
      clearLookResetTimer();
      onUserInteraction?.();
      pointerGestureRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
      };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }
      updateLookAtFromClient(e.clientX, e.clientY);
    },
    [avatarPack, clearLookResetTimer, onUserInteraction, updateLookAtFromClient]
  );

  const handleAvatarPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      updateLookAtFromClient(e.clientX, e.clientY);
      const gesture = pointerGestureRef.current;
      if (!gesture || gesture.pointerId !== e.pointerId) return;
      const distance = Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY);
      if (distance > 10) {
        gesture.moved = true;
      }
    },
    [updateLookAtFromClient]
  );

  const handleAvatarPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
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

      if (!avatarPack || isGenerating || !settings.touchReactionEnabled) return;
      if (!gesture || gesture.moved) return;

      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.height <= 0) return;
      const relativeY = (e.clientY - rect.top) / rect.height;

      const evaluated = evaluateAvatarTouchInteraction({
        enabled: settings.touchReactionEnabled,
        relativeY,
        nowMs: Date.now(),
        lastTouchAtMs: lastTouchAtRef.current,
        reactionIndex: touchCountRef.current,
      });

      if (!evaluated.allowed || !evaluated.reaction) return;

      const reaction = evaluated.reaction;
      lastTouchAtRef.current = evaluated.nextLastTouchAt;
      touchCountRef.current += 1;
      setTouchReaction(reaction);
      adapterRef.current?.triggerInteractionPulse?.(reaction.zone, reaction.mood);

      clearTouchRevertTimer();
      touchRevertTimerRef.current = window.setTimeout(() => {
        restoreFullLengthRef.current = true;
        setTouchReaction(null);
        onRestoreBaseMood?.();
        touchRevertTimerRef.current = null;
      }, reaction.durationMs);
    },
    [
      avatarPack,
      isGenerating,
      settings.pointerLookAt,
      settings.touchReactionEnabled,
      clearLookResetTimer,
      clearTouchRevertTimer,
      onRestoreBaseMood,
    ]
  );

  const handleAvatarPointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const gesture = pointerGestureRef.current;
      if (gesture && gesture.pointerId === e.pointerId) {
        pointerGestureRef.current = null;
      }
      adapterRef.current?.setLookAt(0, 0);
    },
    []
  );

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

  return (
    <section
      ref={stageContainerRef}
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

      {/* Top status notices (Cubism Core / Spine Runtime banner or fallback message) */}
      {!compactMode &&
        (runtimeStatus.needsCubismCore ||
          runtimeStatus.needsSpineRuntime ||
          runtimeStatus.mode === 'reserved' ||
          runtimeStatus.mode === 'error') && (
          <div className="z-20 mx-3 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 kora-glass-card">
            <div className="flex min-w-0 flex-1 items-center gap-2 text-xs" style={{ color: 'var(--kora-warn-text)' }}>
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span className="leading-snug">{runtimeStatus.message}</span>
            </div>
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
          </div>
        )}

      {/* Avatar layer */}
      <div className="relative flex-1 overflow-hidden">
        <div ref={avatarMountRef} className="absolute inset-0 z-0" />

        {/* Interactive Avatar Touch & Drag Surface (Head / Center / Lower zones) */}
        {avatarPack && (
          <div
            role="presentation"
            data-avatar-interaction-layer="true"
            onPointerDown={handleAvatarPointerDown}
            onPointerMove={handleAvatarPointerMove}
            onPointerUp={handleAvatarPointerUp}
            onPointerCancel={handleAvatarPointerCancel}
            className={`absolute inset-0 z-10 ${settings.touchReactionEnabled ? 'cursor-pointer' : 'cursor-default'}`}
            style={{ touchAction: 'none' }}
          />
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
          <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex flex-col items-center gap-2 px-3 sm:top-5 sm:px-6">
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
