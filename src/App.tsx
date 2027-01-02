import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  History,
  Layers,
  MessageSquare,
  Minimize2,
  PanelBottom,
  PictureInPicture2,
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
import { normalizeLorebookEntries } from './services/cardImporter.ts';
import { getCompanionStorage } from './services/companionStorage.ts';
import {
  getDesktopOverlayBridge,
  isCompanionOverlayView,
  type CompanionOverlayHostState,
  type CompanionOverlaySyncedState,
} from './services/desktopOverlayBridge.ts';
import {
  DEFAULT_IDLE_OUTREACH_COOLDOWN_MS,
  evaluateIdleOutreachGuard,
  runCompanionDialogueTurn,
  runIdleOutreachTurn,
  selectOutreachMemorySnippets,
  splitDialogueIntoQueue,
} from './services/dialogueEngine.ts';
import { AudioLipSyncController } from './services/lipSyncEngine.ts';
import {
  BUILT_IN_MOODS,
  DEFAULT_STAGE_SETTINGS,
  type ActiveCompanionState,
  type AvatarPackRecord,
  type AvatarViewerTransform,
  type CompanionCharacter,
  type CompanionLlmRuntime,
  type CompanionStageSettings,
  type CubismCoreMeta,
  type DialogueMessage,
  type MoodKey,
  type SpineRuntimeMeta,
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
  spineRuntimeBytes: 0,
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
  const overlayBridge = useMemo(() => getDesktopOverlayBridge(), []);
  const isOverlayMode = useMemo(() => isCompanionOverlayView(), []);

  // PC desktop floating overlay state
  const [desktopOverlaySupported, setDesktopOverlaySupported] = useState(false);
  const [desktopOverlayState, setDesktopOverlayState] = useState<CompanionOverlayHostState>({
    open: isOverlayMode,
    alwaysOnTop: true,
    roaming: false,
    roamingPaused: false,
    clickThroughLocked: false,
    bounds: { width: 360, height: 480 },
  });
  const [overlaySyncedCharName, setOverlaySyncedCharName] = useState<string | null>(null);
  const [overlaySyncedAvatarId, setOverlaySyncedAvatarId] = useState<string | null>(null);
  const [hostThemeSnapshot, setHostThemeSnapshot] = useState<{
    theme: 'light' | 'dark';
    palette: 'arona' | 'plana';
  }>(() => ({
    theme:
      typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
        ? 'dark'
        : 'light',
    palette:
      typeof document !== 'undefined' && document.documentElement.dataset.palette === 'plana'
        ? 'plana'
        : 'arona',
  }));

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
  const [spineRuntimeMeta, setSpineRuntimeMeta] = useState<SpineRuntimeMeta | null>(null);
  const [spineRuntimeVersion, setSpineRuntimeVersion] = useState(0);
  const [storageSummary, setStorageSummary] = useState<StorageUsageSummary>(EMPTY_STORAGE_SUMMARY);
  const [audioLipLevel, setAudioLipLevel] = useState(0);
  const [audioLipPlaying, setAudioLipPlaying] = useState(false);

  // Dialogue & stage state
  const [messages, setMessages] = useState<DialogueMessage[]>([]);
  const [currentMood, setCurrentMood] = useState<MoodKey>('neutral');
  const [currentMoodIntensity, setCurrentMoodIntensity] = useState<number>(0.5);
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
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [isDocumentHidden, setIsDocumentHidden] = useState(
    () => typeof document !== 'undefined' && document.visibilityState === 'hidden'
  );

  const abortControllerRef = useRef<AbortController | null>(null);
  const outreachAbortRef = useRef<AbortController | null>(null);
  const audioLipControllerRef = useRef<AudioLipSyncController | null>(null);
  const avatarPacksRef = useRef<AvatarPackRecord[]>(avatarPacks);
  avatarPacksRef.current = avatarPacks;
  const activeRequestIdRef = useRef<string | undefined>(undefined);
  const toastTimerRef = useRef<number | null>(null);
  const idleElapsedMsRef = useRef<number>(0);
  const lastIdleTickAtRef = useRef<number>(Date.now());
  const lastOutreachAtRef = useRef<number>(0);
  const outreachFiredInIdleRef = useRef<boolean>(false);
  const outreachInFlightRef = useRef<boolean>(false);

  const markUserActivity = useCallback(() => {
    idleElapsedMsRef.current = 0;
    lastIdleTickAtRef.current = Date.now();
    outreachFiredInIdleRef.current = false;
  }, []);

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
        setHostThemeSnapshot({
          theme: info.theme === 'light' ? 'light' : 'dark',
          palette: info.palette === 'plana' ? 'plana' : 'arona',
        });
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
    const [packs, locals, coreMeta, spineMeta, summary, active] = await Promise.all([
      storage.listAvatarPacks(),
      storage.listLocalCharacters(),
      storage.getCubismCoreMeta(),
      storage.getSpineRuntimeMeta(),
      storage.getStorageUsageSummary(),
      storage.loadActiveState(),
    ]);
    avatarPacksRef.current = packs;
    setAvatarPacks(packs);
    setLocalCharacters(locals);
    setCubismCoreMeta(coreMeta);
    setSpineRuntimeMeta(spineMeta);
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
          const lorebook = normalizeLorebookEntries(full.lorebook);
          const alternateGreetings = Array.isArray(full.alternateGreetings)
            ? full.alternateGreetings
                .filter((greeting): greeting is string => typeof greeting === 'string' && greeting.trim().length > 0)
                .map((greeting) => greeting.trim())
            : [];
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
            systemPrompt: typeof full.systemPrompt === 'string' ? full.systemPrompt : '',
            lorebook,
            alternateGreetings,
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

  // Initial load + 4-theme sync subscription + PC desktop overlay handshake
  useEffect(() => {
    if (isOverlayMode && typeof document !== 'undefined') {
      document.documentElement.dataset.companionOverlay = 'true';
    }

    let alive = true;
    void (async () => {
      await syncThemeFromHost();
      const loadedSettings = await storage.loadSettings();
      if (!alive) return;
      setSettings(loadedSettings);
      await Promise.all([refreshStorageData(), refreshHostCharacters(), refreshLlmStatus()]);
    })();

    void overlayBridge.ping(250).then((res) => {
      if (!alive) return;
      setDesktopOverlaySupported(res.supported);
      if (res.state) {
        setDesktopOverlayState(res.state);
        if (isOverlayMode && res.state.syncedState) {
          const synced = res.state.syncedState;
          if (synced.theme || synced.palette) {
            applyDocumentTheme(synced.theme, synced.palette);
          }
          if (synced.characterName) setOverlaySyncedCharName(synced.characterName);
          if (synced.avatarPackId !== undefined) setOverlaySyncedAvatarId(synced.avatarPackId);
          if (synced.mood) setCurrentMood(synced.mood);
          if (typeof synced.moodIntensity === 'number') setCurrentMoodIntensity(synced.moodIntensity);
          if (synced.bubbleText) {
            setDialogueQueue([synced.bubbleText]);
            setQueueIndex(0);
          }
        }
      }
    });

    const unsubOverlay = overlayBridge.onEvent((evt) => {
      if (!alive) return;
      if (evt.event === 'state-changed' && evt.data && typeof evt.data === 'object') {
        setDesktopOverlayState(evt.data as CompanionOverlayHostState);
      } else if (evt.event === 'synced-state' && isOverlayMode && evt.data && typeof evt.data === 'object') {
        const synced = evt.data as CompanionOverlaySyncedState;
        if (synced.theme || synced.palette) {
          applyDocumentTheme(synced.theme, synced.palette);
          setHostThemeSnapshot((prev) => ({
            theme: synced.theme ?? prev.theme,
            palette: synced.palette ?? prev.palette,
          }));
        }
        if (synced.characterName) setOverlaySyncedCharName(synced.characterName);
        if (synced.avatarPackId !== undefined) {
          setOverlaySyncedAvatarId(synced.avatarPackId);
          if (
            synced.avatarPackId &&
            !avatarPacksRef.current.some((p) => p.id === synced.avatarPackId)
          ) {
            void refreshStorageData();
          }
        }
        if (synced.mood) setCurrentMood(synced.mood);
        if (typeof synced.moodIntensity === 'number') setCurrentMoodIntensity(synced.moodIntensity);
        if (typeof synced.bubbleText === 'string') {
          if (synced.isGenerating) {
            setStreamingText(synced.bubbleText);
          } else {
            setStreamingText('');
            setDialogueQueue(synced.bubbleText ? [synced.bubbleText] : []);
            setQueueIndex(0);
          }
        }
        if (typeof synced.isGenerating === 'boolean') {
          setIsGenerating(synced.isGenerating);
          if (!synced.isGenerating) {
            setStreamingText('');
          }
        }
      }
    });

    const unsubTheme = window.rona?.ui?.onThemeChange?.((theme, palette) => {
      applyDocumentTheme(theme, palette);
      setHostThemeSnapshot((prev) => ({
        theme: theme === 'light' || theme === 'dark' ? theme : prev.theme,
        palette: palette === 'plana' || palette === 'arona' ? palette : prev.palette,
      }));
      // Re-query info.get() to guarantee 4-theme synchronization
      void syncThemeFromHost();
    });

    return () => {
      alive = false;
      unsubOverlay();
      unsubTheme?.();
      outreachAbortRef.current?.abort();
      audioLipControllerRef.current?.dispose();
      audioLipControllerRef.current = null;
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [isOverlayMode, overlayBridge, syncThemeFromHost, storage, refreshStorageData, refreshHostCharacters, refreshLlmStatus]);

  const getOrCreateAudioLipController = useCallback(() => {
    if (!audioLipControllerRef.current) {
      audioLipControllerRef.current = new AudioLipSyncController({
        onLevel: (level) => setAudioLipLevel(level),
        onPlayingChange: (playing) => {
          setAudioLipPlaying(playing);
          if (!playing) {
            setAudioLipLevel(0);
          }
        },
      });
    }
    return audioLipControllerRef.current;
  }, []);

  const handleStopAudioLipSync = useCallback(() => {
    audioLipControllerRef.current?.stop();
    setAudioLipPlaying(false);
    setAudioLipLevel(0);
  }, []);

  const handlePlaySampleAudioLipSync = useCallback(async () => {
    if (!settings.lipSyncEnabled) {
      showToast('설정에서 대화 중 입모양 연동을 먼저 켜 주세요.', 'warning');
      return;
    }
    try {
      const ctrl = getOrCreateAudioLipController();
      if (ctrl.isPlaying()) {
        ctrl.stop();
        return;
      }
      await ctrl.playSampleSpeechTest();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '음성 샘플 테스트를 재생하지 못했습니다.', 'error');
    }
  }, [settings.lipSyncEnabled, getOrCreateAudioLipController, showToast]);

  const handlePlayLocalAudioLipSync = useCallback(
    async (file: File) => {
      if (!settings.lipSyncEnabled) {
        showToast('설정에서 대화 중 입모양 연동을 먼저 켜 주세요.', 'warning');
        return;
      }
      try {
        const ctrl = getOrCreateAudioLipController();
        await ctrl.playLocalAudioFile(file, file.name);
        showToast(`'${file.name}' 오디오 립싱크 테스트를 재생합니다.`, 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '오디오 파일을 디코딩하지 못했습니다.', 'error');
      }
    },
    [settings.lipSyncEnabled, getOrCreateAudioLipController, showToast]
  );

  // Immediately stop audio lip-sync when lipSyncEnabled is turned off
  useEffect(() => {
    if (!settings.lipSyncEnabled) {
      handleStopAudioLipSync();
    }
  }, [settings.lipSyncEnabled, handleStopAudioLipSync]);

  // Track document visibility so idle outreach timer auto-pauses in background
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibilityChange = () => {
      setIsDocumentHidden(document.visibilityState === 'hidden');
      lastIdleTickAtRef.current = Date.now();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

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
    if (isOverlayMode && overlaySyncedAvatarId && avatarPacks.some((p) => p.id === overlaySyncedAvatarId)) {
      return overlaySyncedAvatarId;
    }
    const bound = activeState.avatarByCharacterId[activeCharacter.id] || activeCharacter.avatarPackId || null;
    if (bound && avatarPacks.some((p) => p.id === bound)) {
      return bound;
    }
    return avatarPacks[0]?.id ?? null;
  }, [isOverlayMode, overlaySyncedAvatarId, activeState.avatarByCharacterId, activeCharacter.id, activeCharacter.avatarPackId, avatarPacks]);

  const activeAvatarPack = useMemo(
    () => avatarPacks.find((p) => p.id === activeAvatarId) ?? null,
    [avatarPacks, activeAvatarId]
  );

  const effectiveOverlayCharacter = useMemo<CompanionCharacter>(() => {
    if (isOverlayMode && overlaySyncedCharName && overlaySyncedCharName !== activeCharacter.name) {
      return { ...activeCharacter, name: overlaySyncedCharName };
    }
    return activeCharacter;
  }, [isOverlayMode, overlaySyncedCharName, activeCharacter]);

  const buildCurrentOverlaySyncPayload = useCallback((): CompanionOverlaySyncedState => {
    const activeBubble = isGenerating
      ? streamingText.trim()
      : (dialogueQueue[queueIndex] ?? '').trim();
    return {
      characterId: activeCharacter.id,
      characterName: activeCharacter.name,
      avatarPackId: activeAvatarId,
      mood: String(currentMood),
      moodIntensity: currentMoodIntensity,
      theme: hostThemeSnapshot.theme,
      palette: hostThemeSnapshot.palette,
      bubbleText: activeBubble.slice(0, 400),
      isGenerating,
      updatedAt: Date.now(),
    };
  }, [
    isGenerating,
    streamingText,
    dialogueQueue,
    queueIndex,
    activeCharacter.id,
    activeCharacter.name,
    activeAvatarId,
    currentMood,
    currentMoodIntensity,
    hostThemeSnapshot.theme,
    hostThemeSnapshot.palette,
  ]);

  // Continuously sync stage state to floating desktop overlay when open
  useEffect(() => {
    if (isOverlayMode || !desktopOverlaySupported || !desktopOverlayState.open) return;
    void overlayBridge.syncState(buildCurrentOverlaySyncPayload());
  }, [
    isOverlayMode,
    desktopOverlaySupported,
    desktopOverlayState.open,
    overlayBridge,
    buildCurrentOverlaySyncPayload,
  ]);

  const handleToggleDesktopOverlay = useCallback(async () => {
    if (!desktopOverlaySupported) return;
    if (desktopOverlayState.open) {
      const next = await overlayBridge.close();
      if (next) setDesktopOverlayState(next);
      else setDesktopOverlayState((prev) => ({ ...prev, open: false }));
      showToast('동반자 창으로 복귀했습니다.', 'info');
    } else {
      const next = await overlayBridge.open(buildCurrentOverlaySyncPayload());
      if (next) setDesktopOverlayState(next);
      else setDesktopOverlayState((prev) => ({ ...prev, open: true }));
      showToast('바탕화면 플로팅 동반자를 열었습니다.', 'success');
    }
  }, [desktopOverlaySupported, desktopOverlayState.open, overlayBridge, buildCurrentOverlaySyncPayload, showToast]);

  const handleOverlayToggleRoaming = useCallback(() => {
    const nextEnabled = !desktopOverlayState.roaming;
    setDesktopOverlayState((prev) => ({ ...prev, roaming: nextEnabled, roamingPaused: false }));
    void overlayBridge.setRoaming(nextEnabled, false);
  }, [desktopOverlayState.roaming, overlayBridge]);

  const handleOverlayToggleClickThroughLock = useCallback(() => {
    const nextLocked = !desktopOverlayState.clickThroughLocked;
    setDesktopOverlayState((prev) => ({ ...prev, clickThroughLocked: nextLocked }));
    void overlayBridge.setClickThrough(!nextLocked, nextLocked);
  }, [desktopOverlayState.clickThroughLocked, overlayBridge]);

  const handleOverlayToggleAlwaysOnTop = useCallback(() => {
    const nextTop = !desktopOverlayState.alwaysOnTop;
    setDesktopOverlayState((prev) => ({ ...prev, alwaysOnTop: nextTop }));
    void overlayBridge.setAlwaysOnTop(nextTop);
  }, [desktopOverlayState.alwaysOnTop, overlayBridge]);

  const handleOverlayReturnToMain = useCallback(() => {
    void overlayBridge.focusMain();
    void overlayBridge.close();
  }, [overlayBridge]);

  const handleOverlayMoveBy = useCallback(
    (dx: number, dy: number) => {
      void overlayBridge.moveBy(dx, dy);
    },
    [overlayBridge]
  );

  const handleOverlaySetClickThrough = useCallback(
    (ignore: boolean) => {
      void overlayBridge.setClickThrough(ignore);
    },
    [overlayBridge]
  );

  const handleOverlayInteractionActiveChange = useCallback(
    (active: boolean) => {
      if (!desktopOverlayState.roaming) return;
      void overlayBridge.setRoaming(true, active);
    },
    [desktopOverlayState.roaming, overlayBridge]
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
        setCurrentMoodIntensity(
          typeof lastAssistant.intensity === 'number' ? lastAssistant.intensity : 0.7
        );
        const segs =
          lastAssistant.segments && lastAssistant.segments.length > 0
            ? lastAssistant.segments
            : splitDialogueIntoQueue(lastAssistant.text, 4);
        setDialogueQueue(segs);
        setQueueIndex(Math.max(0, segs.length - 1));
        setActiveInnerThought(lastAssistant.innerThought);
      } else {
        setCurrentMood('neutral');
        setCurrentMoodIntensity(0.5);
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

  const handleSaveViewerTransform = useCallback(
    (packId: string, viewerTransform: AvatarViewerTransform) => {
      setAvatarPacks((prev) =>
        prev.map((p) => (p.id === packId ? { ...p, viewerTransform } : p))
      );
      void storage.updateAvatarPackMeta(packId, { viewerTransform });
    },
    [storage]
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

      markUserActivity();
      outreachAbortRef.current?.abort();
      outreachAbortRef.current = null;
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
          intensity: result.parsed.intensity,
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
        setCurrentMoodIntensity(result.parsed.intensity);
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
      markUserActivity,
    ]
  );

  const hasOpenModal =
    characterDrawerOpen ||
    avatarModalOpen ||
    settingsModalOpen ||
    chatLogOpen ||
    Boolean(pendingConfirm);

  const isComposingInput = isInputFocused || inputValue.trim().length > 0;

  const executeIdleOutreach = useCallback(async () => {
    if (outreachInFlightRef.current || isGenerating) return;
    if (typeof window === 'undefined' || !window.rona?.llm) return;

    const targetCharacter = activeCharacter;
    const historySnapshot = messages;
    outreachInFlightRef.current = true;
    const controller = new AbortController();
    outreachAbortRef.current = controller;

    try {
      let memorySnippets: string[] = [];
      if (settings.idleOutreachUseMemories && window.rona?.memories) {
        const charKey = targetCharacter.hostCharacterId || targetCharacter.id;
        const recentTopic =
          [...historySnapshot]
            .reverse()
            .find((m) => m.text.trim())
            ?.text.slice(0, 80) || targetCharacter.name;
        try {
          const hits = await window.rona.memories.search(recentTopic, {
            charId: charKey,
            maxHits: 3,
          });
          if (Array.isArray(hits) && hits.length > 0) {
            memorySnippets = selectOutreachMemorySnippets(hits, charKey, 3);
          }
        } catch {
          // Ignore memory search error and try recent list fallback
        }
        if (memorySnippets.length < 3 && typeof window.rona.memories.list === 'function') {
          try {
            const listed = await window.rona.memories.list({ limit: 8 });
            if (Array.isArray(listed) && listed.length > 0) {
              const fallbackSnippets = selectOutreachMemorySnippets(listed, charKey, 3);
              for (const snippet of fallbackSnippets) {
                if (!memorySnippets.includes(snippet)) {
                  memorySnippets.push(snippet);
                  if (memorySnippets.length >= 3) break;
                }
              }
            }
          } catch {
            // Ignore memory list fallback error
          }
        }
      }

      if (controller.signal.aborted) return;

      const result = await runIdleOutreachTurn({
        character: targetCharacter,
        history: historySnapshot,
        idleMinutes: settings.idleOutreachIntervalMinutes,
        availableMoods,
        showInnerThought: settings.showInnerThought,
        memorySnippets,
        runtime: settings.llmRuntime,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      const assistantMsg: DialogueMessage = {
        id: `msg-idle-${Date.now().toString(36)}`,
        role: 'assistant',
        text: result.parsed.text,
        mood: result.parsed.mood,
        intensity: result.parsed.intensity,
        innerThought: result.parsed.innerThought,
        segments: result.parsed.segments,
        createdAt: new Date().toISOString(),
        model: result.model,
        runtime: result.runtime,
      };

      setMessages((prev) => {
        const nextHistory = [...prev, assistantMsg];
        void storage.saveChatHistory(targetCharacter.id, nextHistory);
        return nextHistory;
      });
      setCurrentMood(result.parsed.mood);
      setCurrentMoodIntensity(result.parsed.intensity);
      setDialogueQueue(result.parsed.segments);
      setQueueIndex(0);
      setActiveInnerThought(result.parsed.innerThought);
      void refreshLlmStatus();
    } catch {
      // Idle outreach fails quietly without disrupting stage conversation
    } finally {
      if (outreachAbortRef.current === controller) {
        outreachAbortRef.current = null;
      }
      outreachInFlightRef.current = false;
    }
  }, [
    isGenerating,
    activeCharacter,
    messages,
    settings.idleOutreachUseMemories,
    settings.idleOutreachIntervalMinutes,
    settings.showInnerThought,
    settings.llmRuntime,
    settings.temperature,
    settings.maxTokens,
    availableMoods,
    storage,
    refreshLlmStatus,
  ]);

  // Reset idle outreach progress on character change or interval setting toggle
  useEffect(() => {
    markUserActivity();
  }, [
    activeCharacter.id,
    settings.idleOutreachEnabled,
    settings.idleOutreachIntervalMinutes,
    markUserActivity,
  ]);

  // Pause-aware idle outreach timer
  useEffect(() => {
    if (!settings.idleOutreachEnabled) {
      idleElapsedMsRef.current = 0;
      return;
    }

    const intervalMs = settings.idleOutreachIntervalMinutes * 60 * 1000;
    const cooldownMs = Math.max(intervalMs, DEFAULT_IDLE_OUTREACH_COOLDOWN_MS);
    lastIdleTickAtRef.current = Date.now();

    const timer = window.setInterval(() => {
      const now = Date.now();
      const deltaMs = Math.max(0, Math.min(now - lastIdleTickAtRef.current, 10_000));
      lastIdleTickAtRef.current = now;

      const guard = evaluateIdleOutreachGuard({
        enabled: settings.idleOutreachEnabled,
        isDocumentHidden,
        isGenerating: isGenerating || outreachInFlightRef.current,
        isComposingInput,
        hasOpenModal,
        nowMs: now,
        lastOutreachAtMs: lastOutreachAtRef.current,
        cooldownMs,
        quietHoursEnabled: settings.quietHoursEnabled,
        quietHoursStartHour: settings.quietHoursStartHour,
        quietHoursEndHour: settings.quietHoursEndHour,
      });

      if (guard.shouldPauseTimer) {
        return;
      }

      idleElapsedMsRef.current += deltaMs;

      if (
        idleElapsedMsRef.current >= intervalMs &&
        guard.canTriggerNow &&
        !outreachFiredInIdleRef.current
      ) {
        outreachFiredInIdleRef.current = true;
        idleElapsedMsRef.current = 0;
        lastOutreachAtRef.current = now;
        void executeIdleOutreach();
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [
    settings.idleOutreachEnabled,
    settings.idleOutreachIntervalMinutes,
    settings.quietHoursEnabled,
    settings.quietHoursStartHour,
    settings.quietHoursEndHour,
    isDocumentHidden,
    isGenerating,
    isComposingInput,
    hasOpenModal,
    executeIdleOutreach,
  ]);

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

  if (isOverlayMode) {
    return (
      <div
        data-companion-overlay-root="true"
        className="flex h-full flex-col overflow-hidden bg-transparent"
      >
        <StageCanvas
          character={effectiveOverlayCharacter}
          avatarPack={activeAvatarPack}
          cubismCoreVersion={cubismCoreVersion}
          spineRuntimeVersion={spineRuntimeVersion}
          settings={settings}
          compactMode={false}
          overlayMode={true}
          overlayRoaming={desktopOverlayState.roaming}
          overlayClickThroughLocked={desktopOverlayState.clickThroughLocked}
          overlayAlwaysOnTop={desktopOverlayState.alwaysOnTop}
          currentMood={currentMood}
          currentMoodIntensity={currentMoodIntensity}
          dialogueQueue={dialogueQueue}
          queueIndex={queueIndex}
          innerThought={undefined}
          streamingText={streamingText}
          isGenerating={isGenerating}
          audioLipLevel={audioLipLevel}
          audioLipPlaying={audioLipPlaying}
          onPlaySampleAudio={() => void handlePlaySampleAudioLipSync()}
          onPlayLocalAudio={(file) => void handlePlayLocalAudioLipSync(file)}
          onStopAudio={handleStopAudioLipSync}
          onAdvanceQueue={() =>
            setQueueIndex((idx) => Math.min(idx + 1, Math.max(0, dialogueQueue.length - 1)))
          }
          onExitCompactMode={() => {}}
          onUserInteraction={markUserActivity}
          onRestoreBaseMood={() => {
            setCurrentMood('neutral');
            setCurrentMoodIntensity(0.5);
          }}
          onOpenAvatarRegistry={() => {}}
          onOpenSettings={() => {}}
          onOverlayToggleRoaming={handleOverlayToggleRoaming}
          onOverlayToggleClickThroughLock={handleOverlayToggleClickThroughLock}
          onOverlayToggleAlwaysOnTop={handleOverlayToggleAlwaysOnTop}
          onOverlayReturnToMain={handleOverlayReturnToMain}
          onOverlayMoveBy={handleOverlayMoveBy}
          onOverlaySetClickThrough={handleOverlaySetClickThrough}
          onOverlayInteractionActiveChange={handleOverlayInteractionActiveChange}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Fixed 53px Top Header (hidden in Compact View) */}
      {!settings.compactMode && (
        <header
          className="flex h-[53px] shrink-0 items-center justify-between gap-1.5 border-b px-2.5 sm:px-3.5"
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

          <nav aria-label="스테이지 도구" className="flex shrink-0 items-center justify-evenly gap-1">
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
              onClick={() => handleUpdateSettings({ compactMode: true })}
              className="touch-target rounded-xl kora-btn-glass"
              aria-label="컴팩트 보기로 전환"
              title="컴팩트 보기"
            >
              <Minimize2 className="h-5 w-5" />
            </button>

            {desktopOverlaySupported && (
              <button
                type="button"
                data-desktop-overlay-toggle="true"
                onClick={() => void handleToggleDesktopOverlay()}
                className={`touch-target rounded-xl ${
                  desktopOverlayState.open ? 'kora-btn-tonal' : 'kora-btn-glass'
                }`}
                aria-label={desktopOverlayState.open ? '창으로 복귀' : '바탕화면으로 꺼내기'}
                title={desktopOverlayState.open ? '창으로 복귀' : '바탕화면으로 꺼내기'}
              >
                <PictureInPicture2 className="h-5 w-5" />
              </button>
            )}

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
      )}

      {/* Inline Toast Feedback */}
      {bannerToast && (
        <div
          className={`pointer-events-none fixed inset-x-0 z-50 flex justify-center px-3 ${
            settings.compactMode ? 'top-3' : 'top-[61px]'
          }`}
        >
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
        spineRuntimeVersion={spineRuntimeVersion}
        settings={settings}
        compactMode={settings.compactMode}
        currentMood={currentMood}
        currentMoodIntensity={currentMoodIntensity}
        dialogueQueue={dialogueQueue}
        queueIndex={queueIndex}
        innerThought={activeInnerThought}
        streamingText={streamingText}
        isGenerating={isGenerating}
        audioLipLevel={audioLipLevel}
        audioLipPlaying={audioLipPlaying}
        onPlaySampleAudio={() => void handlePlaySampleAudioLipSync()}
        onPlayLocalAudio={(file) => void handlePlayLocalAudioLipSync(file)}
        onStopAudio={handleStopAudioLipSync}
        onAdvanceQueue={() =>
          setQueueIndex((idx) => Math.min(idx + 1, Math.max(0, dialogueQueue.length - 1)))
        }
        onExitCompactMode={() => handleUpdateSettings({ compactMode: false })}
        onUserInteraction={markUserActivity}
        onRestoreBaseMood={() => {
          setCurrentMood('neutral');
          setCurrentMoodIntensity(0.5);
        }}
        onSaveViewerTransform={handleSaveViewerTransform}
        onOpenAvatarRegistry={() => setAvatarModalOpen(true)}
        onOpenSettings={() => setSettingsModalOpen(true)}
      />

      {/* Dialogue Input Bar (hidden in Compact View) */}
      {!settings.compactMode && (
        <DialogueInputBar
          value={inputValue}
          onChange={(nextVal) => {
            setInputValue(nextVal);
            markUserActivity();
          }}
          onFocusChange={setIsInputFocused}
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
      )}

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
        spineRuntimeMeta={spineRuntimeMeta}
        storageSummary={storageSummary}
        llmRuntime={settings.llmRuntime}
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
        spineRuntimeMeta={spineRuntimeMeta}
        storageSummary={storageSummary}
        audioLipPlaying={audioLipPlaying}
        onClose={() => setSettingsModalOpen(false)}
        onUpdateSettings={handleUpdateSettings}
        onCubismCoreChanged={async () => {
          await refreshStorageData();
          setCubismCoreVersion((v) => v + 1);
        }}
        onSpineRuntimeChanged={async () => {
          await refreshStorageData();
          setSpineRuntimeVersion((v) => v + 1);
        }}
        onPlaySampleAudio={() => void handlePlaySampleAudioLipSync()}
        onPlayLocalAudio={(file) => void handlePlayLocalAudioLipSync(file)}
        onStopAudio={handleStopAudioLipSync}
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
