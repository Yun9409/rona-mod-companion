import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  History,
  Layers,
  MessageSquare,
  PanelBottom,
  Settings,
  Users,
} from 'lucide-react';
import type { RonaLlmStatusSnapshot } from './rona-sdk.d.ts';
import { AvatarRegistryModal } from './components/AvatarRegistryModal.tsx';
import { CharacterDrawer } from './components/CharacterDrawer.tsx';
import { ChatLogModal } from './components/ChatLogModal.tsx';
import { ConfirmActionModal } from './components/ConfirmActionModal.tsx';
import { DialogueInputBar } from './components/DialogueInputBar.tsx';
import { StageCanvas } from './components/StageCanvas.tsx';
import { StageSettingsModal } from './components/StageSettingsModal.tsx';
import { getCompanionStorage } from './services/companionStorage.ts';
import {
  runCompanionDialogueTurn,
  splitDialogueIntoQueue,
} from './services/dialogueEngine.ts';
import {
  BUILT_IN_MOODS,
  DEFAULT_STAGE_SETTINGS,
  type ActiveCompanionState,
  type AvatarPackRecord,
  type CompanionCharacter,
  type CompanionLlmRuntime,
  type CompanionStageSettings,
  type CubismCoreMeta,
  type DialogueMessage,
  type MoodKey,
  type StorageUsageSummary,
} from './types/companion.ts';

interface PendingConfirmState {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

const DEFAULT_FALLBACK_CHARACTER: CompanionCharacter = {
  id: 'default-companion',
  source: 'local',
  name: '동반자',
  subtitle: '언제나 곁에 있는 대화 파트너',
  description: '사용자의 이야기에 귀 기울이며 다정하고 자연스럽게 호응하는 동반자 캐릭터입니다.',
  personality: '친근하고 배려심 있으며 감정이 풍부하다.',
  scenario: '편안한 스테이지 공간에서 사용자와 일대일 대화를 나누고 있다.',
  firstMessage: '안녕하세요! 오늘 어떤 하루를 보내고 계신가요? 편하게 말을 걸어 주세요.',
  tags: ['동반자'],
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
};

const EMPTY_STORAGE_SUMMARY: StorageUsageSummary = {
  totalBytes: 0,
  avatarBytes: 0,
  cubismCoreBytes: 0,
  portraitBytes: 0,
  orphanBytes: 0,
  orphanCount: 0,
  freelistCount: 0,
  items: [],
};

function applyDocumentTheme(theme?: string, palette?: string): void {
  if (theme === 'dark' || theme === 'light') {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }
  if (palette === 'arona' || palette === 'plana') {
    document.documentElement.dataset.palette = palette;
  }
}

export const App: React.FC = () => {
  const storage = useMemo(() => getCompanionStorage(), []);

  // Core data state
  const [settings, setSettings] = useState<CompanionStageSettings>(DEFAULT_STAGE_SETTINGS);
  const [avatarPacks, setAvatarPacks] = useState<AvatarPackRecord[]>([]);
  const [hostCharacters, setHostCharacters] = useState<CompanionCharacter[]>([]);
  const [localCharacters, setLocalCharacters] = useState<CompanionCharacter[]>([]);
  const [activeState, setActiveState] = useState<ActiveCompanionState>({
    activeCharacterId: null,
    avatarByCharacterId: {},
  });
  const [cubismCoreMeta, setCubismCoreMeta] = useState<CubismCoreMeta | null>(null);
  const [cubismCoreVersion, setCubismCoreVersion] = useState(0);
  const [storageSummary, setStorageSummary] = useState<StorageUsageSummary>(EMPTY_STORAGE_SUMMARY);

  // Dialogue & stage state
  const [messages, setMessages] = useState<DialogueMessage[]>([]);
  const [currentMood, setCurrentMood] = useState<MoodKey>('neutral');
  const [dialogueQueue, setDialogueQueue] = useState<string[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [activeInnerThought, setActiveInnerThought] = useState<string | undefined>(undefined);
  const [inputValue, setInputValue] = useState('');
  const [streamingText, setStreamingText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastFailedInput, setLastFailedInput] = useState<string | null>(null);
  const [llmStatus, setLlmStatus] = useState<RonaLlmStatusSnapshot | null>(null);

  // UI overlays
  const [characterDrawerOpen, setCharacterDrawerOpen] = useState(false);
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [chatLogOpen, setChatLogOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [bannerToast, setBannerToast] = useState<{ text: string; tone: 'info' | 'success' | 'warning' | 'error' } | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const activeRequestIdRef = useRef<string | undefined>(undefined);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, tone: 'info' | 'success' | 'warning' | 'error' = 'info') => {
    if (window.rona?.ui?.toast) {
      void window.rona.ui.toast(message, { tone });
    }
    setBannerToast({ text: message, tone });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setBannerToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  const syncThemeFromHost = useCallback(async () => {
    try {
      const info = await window.rona?.info?.get?.();
      if (info) {
        applyDocumentTheme(info.theme, info.palette);
      }
    } catch {
      // Standalone preview mode fallback
    }
  }, []);

  const refreshLlmStatus = useCallback(async () => {
    try {
      const status = await window.rona?.llm?.getStatus?.();
      if (status) {
        setLlmStatus(status);
      }
    } catch {
      setLlmStatus(null);
    }
  }, []);

  const refreshStorageData = useCallback(async () => {
    const [packs, locals, coreMeta, summary, active] = await Promise.all([
      storage.listAvatarPacks(),
      storage.listLocalCharacters(),
      storage.getCubismCoreMeta(),
      storage.getStorageUsageSummary(),
      storage.loadActiveState(),
    ]);
    setAvatarPacks(packs);
    setLocalCharacters(locals);
    setCubismCoreMeta(coreMeta);
    setStorageSummary(summary);
    setActiveState(active);
  }, [storage]);

  const refreshHostCharacters = useCallback(async () => {
    if (!window.rona?.characters?.list) return;
    try {
      const list = await window.rona.characters.list();
      if (!Array.isArray(list)) return;
      const detailed = await Promise.all(
        list.map(async (item) => {
          let full = item;
          try {
            const fetched = await window.rona.characters.get(item.id);
            if (fetched) full = fetched;
          } catch {
            // Use summary item
          }
          const now = new Date().toISOString();
          return {
            id: `host:${full.id}`,
            source: 'host' as const,
            hostCharacterId: full.id,
            name: full.name,
            subtitle: full.subtitle || '',
            description: full.description || '',
            personality: full.personality || '',
            scenario: full.scenario || '',
            firstMessage: full.firstMessage || `안녕하세요, ${full.name}입니다.`,
            tags: Array.isArray(full.tags) ? full.tags : [],
            portraitDataUrl: full.avatar || undefined,
            createdAt: now,
            updatedAt: now,
          } satisfies CompanionCharacter;
        })
      );
      setHostCharacters(detailed);
    } catch {
      // Ignore if host characters unavailable
    }
  }, []);

  // Initial load + 4-theme sync subscription
  useEffect(() => {
    void (async () => {
      await syncThemeFromHost();
      const loadedSettings = await storage.loadSettings();
      setSettings(loadedSettings);
      await Promise.all([refreshStorageData(), refreshHostCharacters(), refreshLlmStatus()]);
    })();

    const unsubTheme = window.rona?.ui?.onThemeChange?.((theme, palette) => {
      applyDocumentTheme(theme, palette);
      // Re-query info.get() to guarantee 4-theme synchronization
      void syncThemeFromHost();
    });

    return () => {
      unsubTheme?.();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [syncThemeFromHost, storage, refreshStorageData, refreshHostCharacters, refreshLlmStatus]);

  const allCharacters = useMemo(
    () => [...localCharacters, ...hostCharacters],
    [localCharacters, hostCharacters]
  );

  const activeCharacter = useMemo<CompanionCharacter>(() => {
    if (activeState.activeCharacterId) {
      const found = allCharacters.find((c) => c.id === activeState.activeCharacterId);
      if (found) return found;
    }
    return allCharacters[0] ?? DEFAULT_FALLBACK_CHARACTER;
  }, [activeState.activeCharacterId, allCharacters]);

  const activeAvatarId = useMemo(() => {
    const bound = activeState.avatarByCharacterId[activeCharacter.id] || activeCharacter.avatarPackId || null;
    if (bound && avatarPacks.some((p) => p.id === bound)) {
      return bound;
    }
    return avatarPacks[0]?.id ?? null;
  }, [activeState.avatarByCharacterId, activeCharacter.id, activeCharacter.avatarPackId, avatarPacks]);

  const activeAvatarPack = useMemo(
    () => avatarPacks.find((p) => p.id === activeAvatarId) ?? null,
    [avatarPacks, activeAvatarId]
  );

  // Load chat history when active character changes
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const history = await storage.loadChatHistory(activeCharacter.id);
      if (cancelled) return;
      setMessages(history);
      const lastAssistant = [...history].reverse().find((m) => m.role === 'assistant');
      if (lastAssistant) {
        setCurrentMood(lastAssistant.mood || 'neutral');
        const segs =
          lastAssistant.segments && lastAssistant.segments.length > 0
            ? lastAssistant.segments
            : splitDialogueIntoQueue(lastAssistant.text, 4);
        setDialogueQueue(segs);
        setQueueIndex(Math.max(0, segs.length - 1));
        setActiveInnerThought(lastAssistant.innerThought);
      } else {
        setCurrentMood('neutral');
        const introSegs = splitDialogueIntoQueue(activeCharacter.firstMessage, 4);
        setDialogueQueue(introSegs);
        setQueueIndex(0);
        setActiveInnerThought(undefined);
      }
      setLastError(null);
      setLastFailedInput(null);
    })();
    return () => {
      cancelled = true;
    };
  }, [activeCharacter.id, activeCharacter.firstMessage, storage]);

  const handleUpdateSettings = useCallback(
    (patch: Partial<CompanionStageSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        void storage.saveSettings(next);
        return next;
      });
    },
    [storage]
  );

  const handleSelectCharacter = useCallback(
    (character: CompanionCharacter) => {
      setActiveState((prev) => {
        const next = { ...prev, activeCharacterId: character.id };
        void storage.saveActiveState(next);
        return next;
      });
    },
    [storage]
  );

  const handleBindAvatarToCharacter = useCallback(
    async (characterId: string, packId: string | null) => {
      setActiveState((prev) => {
        const nextMap = { ...prev.avatarByCharacterId };
        if (packId) nextMap[characterId] = packId;
        else delete nextMap[characterId];
        const next = { ...prev, avatarByCharacterId: nextMap };
        void storage.saveActiveState(next);
        return next;
      });
    },
    [storage]
  );

  const handleSelectAvatar = useCallback(
    (packId: string) => {
      void handleBindAvatarToCharacter(activeCharacter.id, packId);
    },
    [handleBindAvatarToCharacter, activeCharacter.id]
  );

  const availableMoods = useMemo(() => {
    const keys = new Set<string>(BUILT_IN_MOODS.map((m) => m.key));
    if (activeAvatarPack?.expressions) {
      for (const key of Object.keys(activeAvatarPack.expressions)) {
        keys.add(key);
      }
    }
    if (activeAvatarPack?.customMoodLabels) {
      for (const key of Object.keys(activeAvatarPack.customMoodLabels)) {
        keys.add(key);
      }
    }
    return Array.from(keys);
  }, [activeAvatarPack]);

  const executeDialogueTurn = useCallback(
    async (promptText: string, isRetry = false) => {
      const cleaned = promptText.trim();
      if (!cleaned || isGenerating) return;

      setIsGenerating(true);
      setLastError(null);
      setStreamingText('');
      if (!isRetry) {
        setInputValue('');
      }

      const now = new Date().toISOString();
      const userMsg: DialogueMessage = {
        id: `msg-u-${Date.now().toString(36)}`,
        role: 'user',
        text: cleaned,
        mood: 'neutral',
        createdAt: now,
      };

      const baseHistory = isRetry ? messages : [...messages, userMsg];
      if (!isRetry) {
        setMessages(baseHistory);
        void storage.saveChatHistory(activeCharacter.id, baseHistory);
      }

      // Optional memory search
      let memorySnippets: string[] = [];
      if (settings.memorySearchEnabled && window.rona?.memories?.search) {
        try {
          const hits = await window.rona.memories.search(cleaned, {
            charId: activeCharacter.hostCharacterId || activeCharacter.id,
            maxHits: 4,
          });
          if (Array.isArray(hits)) {
            memorySnippets = hits
              .map((h) => (h.summary || h.title || h.detail || '').trim())
              .filter(Boolean)
              .slice(0, 4);
          }
        } catch {
          // Ignore memory search errors silently
        }
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      activeRequestIdRef.current = undefined;

      try {
        const result = await runCompanionDialogueTurn({
          character: activeCharacter,
          history: baseHistory.slice(0, -1),
          userInput: cleaned,
          availableMoods,
          showInnerThought: settings.showInnerThought,
          memorySnippets,
          runtime: settings.llmRuntime,
          temperature: settings.temperature,
          maxTokens: settings.maxTokens,
          useStreaming: settings.useStreaming,
          signal: controller.signal,
          onStreamPreview: (preview, reqId) => {
            if (reqId) activeRequestIdRef.current = reqId;
            setStreamingText(preview);
          },
        });

        const assistantMsg: DialogueMessage = {
          id: `msg-a-${Date.now().toString(36)}`,
          role: 'assistant',
          text: result.parsed.text,
          mood: result.parsed.mood,
          innerThought: result.parsed.innerThought,
          segments: result.parsed.segments,
          createdAt: new Date().toISOString(),
          model: result.model,
          runtime: result.runtime,
        };

        const nextHistory = [...baseHistory, assistantMsg];
        setMessages(nextHistory);
        void storage.saveChatHistory(activeCharacter.id, nextHistory);

        setCurrentMood(result.parsed.mood);
        setDialogueQueue(result.parsed.segments);
        setQueueIndex(0);
        setActiveInnerThought(result.parsed.innerThought);
        setLastFailedInput(null);
        setLastError(null);
        void refreshLlmStatus();
      } catch (err) {
        const aborted =
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError');
        const errMsg = aborted
          ? '응답 생성을 중단했습니다.'
          : err instanceof Error
            ? err.message
            : '응답을 받지 못했습니다.';
        setLastError(errMsg);
        setLastFailedInput(cleaned);
        showToast(errMsg, aborted ? 'info' : 'error');
      } finally {
        abortControllerRef.current = null;
        activeRequestIdRef.current = undefined;
        setIsGenerating(false);
        setStreamingText('');
      }
    },
    [
      isGenerating,
      messages,
      storage,
      activeCharacter,
      settings,
      availableMoods,
      refreshLlmStatus,
      showToast,
    ]
  );

  const handleAbort = useCallback(() => {
    abortControllerRef.current?.abort();
    if (window.rona?.llm?.abort) {
      void window.rona.llm.abort(activeRequestIdRef.current);
    }
  }, []);

  const handleRetryLast = useCallback(() => {
    if (lastFailedInput) {
      void executeDialogueTurn(lastFailedInput, true);
    }
  }, [lastFailedInput, executeDialogueTurn]);

  const handleConfirmExecute = useCallback(async () => {
    if (!pendingConfirm || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await pendingConfirm.onConfirm();
      setPendingConfirm(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '작업 처리에 실패했습니다.', 'error');
    } finally {
      setConfirmBusy(false);
    }
  }, [pendingConfirm, confirmBusy, showToast]);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Fixed 53px Top Header */}
      <header
        className="flex h-[53px] shrink-0 items-center justify-between gap-2 border-b px-2.5 sm:px-3.5"
        style={{
          backgroundColor: 'var(--kora-header)',
          borderColor: 'var(--kora-border)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setCharacterDrawerOpen(true)}
            className="touch-target rounded-xl kora-btn-glass"
            aria-label="캐릭터 선택 열기"
            title="캐릭터 선택"
          >
            <Users className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-bold leading-tight" style={{ color: 'var(--kora-text)' }}>
              {activeCharacter.name}
            </h1>
            <p className="truncate text-xs leading-tight" style={{ color: 'var(--kora-text-muted)' }}>
              {activeAvatarPack ? activeAvatarPack.name : '아바타 미연결'}
            </p>
          </div>
        </div>

        <nav aria-label="스테이지 도구" className="flex shrink-0 items-center justify-evenly gap-1.5">
          <button
            type="button"
            onClick={() =>
              handleUpdateSettings({
                displayMode: settings.displayMode === 'bubble' ? 'visual-novel' : 'bubble',
              })
            }
            className="touch-target rounded-xl kora-btn-glass"
            aria-label={settings.displayMode === 'bubble' ? '하단 대사창 모드로 전환' : '말풍선 모드로 전환'}
            title={settings.displayMode === 'bubble' ? '하단 대사창 모드로 전환' : '말풍선 모드로 전환'}
          >
            {settings.displayMode === 'bubble' ? (
              <PanelBottom className="h-5 w-5" />
            ) : (
              <MessageSquare className="h-5 w-5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setChatLogOpen(true)}
            className="touch-target rounded-xl kora-btn-glass"
            aria-label="이전 대화 기록 열기"
            title="이전 대화 기록"
          >
            <History className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => setAvatarModalOpen(true)}
            className="touch-target rounded-xl kora-btn-glass"
            aria-label="아바타 관리 열기"
            title="아바타 관리"
          >
            <Layers className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            className="touch-target rounded-xl kora-btn-glass"
            aria-label="스테이지 설정 열기"
            title="스테이지 설정"
          >
            <Settings className="h-5 w-5" />
          </button>
        </nav>
      </header>

      {/* Inline Toast Feedback */}
      {bannerToast && (
        <div className="pointer-events-none fixed inset-x-0 top-[61px] z-50 flex justify-center px-3">
          <div
            className="kora-glass-modal rounded-xl px-4 py-2 text-xs font-semibold"
            style={{
              color:
                bannerToast.tone === 'error'
                  ? 'var(--kora-danger-text)'
                  : bannerToast.tone === 'warning'
                    ? 'var(--kora-warn-text)'
                    : bannerToast.tone === 'success'
                      ? 'var(--kora-success-text)'
                      : 'var(--kora-text)',
            }}
          >
            {bannerToast.text}
          </div>
        </div>
      )}

      {/* Main Stage */}
      <StageCanvas
        character={activeCharacter}
        avatarPack={activeAvatarPack}
        cubismCoreVersion={cubismCoreVersion}
        settings={settings}
        currentMood={currentMood}
        dialogueQueue={dialogueQueue}
        queueIndex={queueIndex}
        innerThought={activeInnerThought}
        streamingText={streamingText}
        isGenerating={isGenerating}
        onAdvanceQueue={() =>
          setQueueIndex((idx) => Math.min(idx + 1, Math.max(0, dialogueQueue.length - 1)))
        }
        onOpenAvatarRegistry={() => setAvatarModalOpen(true)}
        onOpenSettings={() => setSettingsModalOpen(true)}
      />

      {/* Dialogue Input Bar */}
      <DialogueInputBar
        value={inputValue}
        onChange={setInputValue}
        onSubmit={() => void executeDialogueTurn(inputValue, false)}
        onAbort={handleAbort}
        onRetryLast={handleRetryLast}
        onRefreshStatus={() => void refreshLlmStatus()}
        onRuntimeChange={(runtime: CompanionLlmRuntime) => handleUpdateSettings({ llmRuntime: runtime })}
        runtime={settings.llmRuntime}
        memorySearchEnabled={settings.memorySearchEnabled}
        llmStatus={llmStatus}
        isGenerating={isGenerating}
        lastError={lastError}
        canRetry={Boolean(lastFailedInput)}
      />

      {/* Modals & Drawers */}
      <CharacterDrawer
        open={characterDrawerOpen}
        hostCharacters={hostCharacters}
        localCharacters={localCharacters}
        avatarPacks={avatarPacks}
        activeCharacterId={activeCharacter.id}
        avatarByCharacterId={activeState.avatarByCharacterId}
        onClose={() => setCharacterDrawerOpen(false)}
        onSelectCharacter={handleSelectCharacter}
        onRefreshHostCharacters={refreshHostCharacters}
        onLocalCharactersChanged={refreshStorageData}
        onBindAvatarToCharacter={handleBindAvatarToCharacter}
        onToast={showToast}
        onRequestConfirm={(opts) => setPendingConfirm(opts)}
      />

      <AvatarRegistryModal
        open={avatarModalOpen}
        packs={avatarPacks}
        activeAvatarId={activeAvatarId}
        cubismCoreMeta={cubismCoreMeta}
        storageSummary={storageSummary}
        onClose={() => setAvatarModalOpen(false)}
        onSelectAvatar={handleSelectAvatar}
        onPacksChanged={refreshStorageData}
        onOpenSettings={() => {
          setAvatarModalOpen(false);
          setSettingsModalOpen(true);
        }}
        onToast={showToast}
        onRequestConfirm={(opts) => setPendingConfirm(opts)}
      />

      <StageSettingsModal
        open={settingsModalOpen}
        settings={settings}
        cubismCoreMeta={cubismCoreMeta}
        storageSummary={storageSummary}
        onClose={() => setSettingsModalOpen(false)}
        onUpdateSettings={handleUpdateSettings}
        onCubismCoreChanged={async () => {
          await refreshStorageData();
          setCubismCoreVersion((v) => v + 1);
        }}
        onStorageChanged={refreshStorageData}
        onToast={showToast}
        onRequestConfirm={(opts) => setPendingConfirm(opts)}
      />

      <ChatLogModal
        open={chatLogOpen}
        characterName={activeCharacter.name}
        messages={messages}
        showInnerThought={settings.showInnerThought}
        customMoodLabels={activeAvatarPack?.customMoodLabels}
        onClose={() => setChatLogOpen(false)}
        onRequestClear={() =>
          setPendingConfirm({
            title: '대화 기록 비우기',
            description: `'${activeCharacter.name}' 캐릭터의 저장된 대화 기록을 모두 삭제할까요?`,
            confirmLabel: '기록 비우기',
            onConfirm: async () => {
              await storage.clearChatHistory(activeCharacter.id);
              setMessages([]);
              const introSegs = splitDialogueIntoQueue(activeCharacter.firstMessage, 4);
              setDialogueQueue(introSegs);
              setQueueIndex(0);
              setActiveInnerThought(undefined);
              setCurrentMood('neutral');
              showToast('대화 기록을 비웠습니다.', 'success');
            },
          })
        }
      />

      <ConfirmActionModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        description={pendingConfirm?.description || ''}
        confirmLabel={pendingConfirm?.confirmLabel || '확인'}
        busy={confirmBusy}
        onCancel={() => {
          if (!confirmBusy) setPendingConfirm(null);
        }}
        onConfirm={() => void handleConfirmExecute()}
      />
    </div>
  );
};
