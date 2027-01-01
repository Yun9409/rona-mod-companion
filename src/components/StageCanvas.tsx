import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  ImagePlus,
  MessageCircleHeart,
  Settings,
  Sparkles,
} from 'lucide-react';
import type { AvatarAdapter, AvatarRuntimeStatus } from '../avatars/avatarAdapter.ts';
import { createAvatarAdapter } from '../avatars/avatarFactory.ts';
import { getCompanionStorage } from '../services/companionStorage.ts';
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
  settings: CompanionStageSettings;
  currentMood: MoodKey;
  dialogueQueue: string[];
  queueIndex: number;
  innerThought?: string;
  streamingText?: string;
  isGenerating: boolean;
  onAdvanceQueue: () => void;
  onOpenAvatarRegistry: () => void;
  onOpenSettings: () => void;
}

export const StageCanvas: React.FC<StageCanvasProps> = ({
  character,
  avatarPack,
  cubismCoreVersion,
  settings,
  currentMood,
  dialogueQueue,
  queueIndex,
  innerThought,
  streamingText,
  isGenerating,
  onAdvanceQueue,
  onOpenAvatarRegistry,
  onOpenSettings,
}) => {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const avatarMountRef = useRef<HTMLDivElement | null>(null);
  const adapterRef = useRef<AvatarAdapter | null>(null);

  const [runtimeStatus, setRuntimeStatus] = useState<AvatarRuntimeStatus>({ mode: 'empty' });
  const [typedLength, setTypedLength] = useState(0);

  const activeSegment = dialogueQueue[queueIndex] ?? '';
  const isTyping = !isGenerating && activeSegment.length > 0 && typedLength < activeSegment.length;
  const displayedText = isGenerating
    ? streamingText?.trim() || '생각을 정리하고 있어요...'
    : activeSegment.slice(0, typedLength);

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
        settings,
      })
      .then((status) => {
        if (cancelled) {
          adapter.dispose();
          return;
        }
        setRuntimeStatus(status);
        adapter.setMood(currentMood);
        adapter.setAutoBlink(settings.autoBlink);
        adapter.setIdleEyeMovement(settings.idleEyeMovement);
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
    // Intentionally remount only when pack content or Cubism core installation changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avatarPack?.id, avatarPack?.updatedAt, cubismCoreVersion]);

  // Live mood sync
  useEffect(() => {
    adapterRef.current?.setMood(currentMood);
  }, [currentMood]);

  // Live liveliness & performance settings sync
  useEffect(() => {
    const adapter = adapterRef.current;
    if (!adapter) return;
    adapter.setAutoBlink(settings.autoBlink);
    adapter.setIdleEyeMovement(settings.idleEyeMovement);
    if (!settings.pointerLookAt) {
      adapter.setLookAt(0, 0);
    }
    adapter.updateRenderOptions?.({
      powerSave30Fps: settings.powerSave30Fps,
      maxDpr: settings.maxDpr,
    });
  }, [
    settings.autoBlink,
    settings.idleEyeMovement,
    settings.pointerLookAt,
    settings.powerSave30Fps,
    settings.maxDpr,
  ]);

  // Typing animation for active queue segment
  useEffect(() => {
    if (isGenerating || !activeSegment) {
      setTypedLength(0);
      return;
    }
    setTypedLength(0);
    const stepMs = Math.max(10, Math.min(60, settings.typingSpeedMs));
    let current = 0;
    const timer = window.setInterval(() => {
      current += 1;
      setTypedLength(current);
      if (current >= activeSegment.length) {
        window.clearInterval(timer);
      }
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [activeSegment, queueIndex, isGenerating, settings.typingSpeedMs]);

  // Speaking lip-sync tied to typing or active generation
  useEffect(() => {
    const speakingNow = isTyping || (isGenerating && Boolean(streamingText));
    adapterRef.current?.setSpeaking(speakingNow);
    adapterRef.current?.setAudioLipSyncLevel(speakingNow ? 0.55 : 0);
  }, [isTyping, isGenerating, streamingText]);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!settings.pointerLookAt || !adapterRef.current || !stageContainerRef.current) return;
      const rect = stageContainerRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      adapterRef.current.setLookAt(nx, ny);
    },
    [settings.pointerLookAt]
  );

  const handlePointerLeave = useCallback(() => {
    adapterRef.current?.setLookAt(0, 0);
  }, []);

  const handleStageTap = useCallback(() => {
    if (isGenerating || !activeSegment) return;
    if (typedLength < activeSegment.length) {
      setTypedLength(activeSegment.length);
      return;
    }
    if (queueIndex < dialogueQueue.length - 1) {
      onAdvanceQueue();
    }
  }, [isGenerating, activeSegment, typedLength, queueIndex, dialogueQueue.length, onAdvanceQueue]);

  const hasMoreSegments = queueIndex < dialogueQueue.length - 1;
  const moodLabel = getMoodLabel(currentMood, avatarPack?.customMoodLabels);
  const showThought =
    settings.showInnerThought && Boolean(innerThought?.trim()) && !isGenerating;

  return (
    <section
      ref={stageContainerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="stage-aurora-backdrop relative flex flex-1 flex-col overflow-hidden"
    >
      {/* Top status notices (Cubism Core banner or fallback message) */}
      {(runtimeStatus.needsCubismCore || runtimeStatus.mode === 'reserved' || runtimeStatus.mode === 'error') && (
        <div className="z-20 mx-3 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 kora-glass-card">
          <div className="flex min-w-0 flex-1 items-center gap-2 text-xs" style={{ color: 'var(--kora-warn-text)' }}>
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="leading-snug">{runtimeStatus.message}</span>
          </div>
          {runtimeStatus.needsCubismCore && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="kora-btn-tonal inline-flex items-center gap-1.5 rounded-xl px-3 text-xs"
            >
              <Settings className="h-3.5 w-3.5" />
              코어 등록
            </button>
          )}
        </div>
      )}

      {/* Avatar layer */}
      <div className="relative flex-1 overflow-hidden">
        <div ref={avatarMountRef} className="absolute inset-0 z-0" />

        {/* Empty avatar onboarding */}
        {!avatarPack && (
          <div className="absolute inset-0 z-10 flex items-center justify-center p-5">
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
                  정적 표정 세트나 Live2D 모델을 등록하면 감정에 맞춰 표정이 바뀌는 스테이지가 열립니다.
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

        {/* Mode 1: Speech Bubble overlay */}
        {settings.displayMode === 'bubble' && (displayedText || showThought) && (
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
                </div>
                {dialogueQueue.length > 1 && !isGenerating && (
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
        {settings.displayMode === 'visual-novel' && (displayedText || showThought) && (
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
                </div>

                {dialogueQueue.length > 1 && !isGenerating && (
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
