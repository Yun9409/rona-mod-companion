export const COMPANION_OVERLAY_CHANNEL_PREFIX = 'rona-desktop-companion:' as const;

export const COMPANION_OVERLAY_ALLOWED_ACTIONS = [
  'ping',
  'get-state',
  'open',
  'close',
  'set-bounds',
  'move-by',
  'set-always-on-top',
  'set-click-through',
  'set-roaming',
  'sync-state',
  'focus-main',
] as const;

export type CompanionOverlayAction = (typeof COMPANION_OVERLAY_ALLOWED_ACTIONS)[number];

const ALLOWED_ACTION_SET: ReadonlySet<string> = new Set(COMPANION_OVERLAY_ALLOWED_ACTIONS);

const FORBIDDEN_PAYLOAD_KEYS: ReadonlySet<string> = new Set([
  'url',
  'href',
  'src',
  'script',
  'code',
  'eval',
  'html',
  'command',
  'exec',
  'shell',
  'filepath',
  'path',
]);

export interface CompanionOverlayBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
}

export interface CompanionOverlaySyncedState {
  characterId?: string | null;
  characterName?: string;
  avatarPackId?: string | null;
  mood?: string;
  moodIntensity?: number;
  theme?: 'light' | 'dark';
  palette?: 'arona' | 'plana';
  bubbleText?: string;
  isGenerating?: boolean;
  updatedAt?: number;
}

export interface CompanionOverlayHostState {
  open: boolean;
  alwaysOnTop: boolean;
  roaming: boolean;
  roamingPaused: boolean;
  clickThroughLocked: boolean;
  bounds: CompanionOverlayBounds;
  syncedState?: CompanionOverlaySyncedState;
}

export interface CompanionOverlayEventMessage {
  type: 'rona-desktop-companion:event';
  event: 'state-changed' | 'synced-state';
  data: unknown;
}

export interface CompanionOverlayResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export function isAllowedCompanionOverlayAction(action: unknown): action is CompanionOverlayAction {
  return typeof action === 'string' && ALLOWED_ACTION_SET.has(action);
}

function hasForbiddenKeyRecursive(value: unknown, depth = 0): boolean {
  if (depth > 4 || !value || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenKeyRecursive(item, depth + 1));
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_PAYLOAD_KEYS.has(k.toLowerCase())) return true;
    if (hasForbiddenKeyRecursive(v, depth + 1)) return true;
  }
  return false;
}

export function sanitizeCompanionOverlayRequest(
  action: unknown,
  payload?: Record<string, unknown>
):
  | { ok: true; action: CompanionOverlayAction; payload?: Record<string, unknown> }
  | { ok: false; error: string } {
  if (!isAllowedCompanionOverlayAction(action)) {
    return { ok: false, error: '허용되지 않은 컴패니언 오버레이 액션입니다.' };
  }
  if (payload !== undefined) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, error: '잘못된 오버레이 요청 데이터입니다.' };
    }
    if (hasForbiddenKeyRecursive(payload)) {
      return { ok: false, error: '허용되지 않은 필드가 포함되어 있습니다.' };
    }
  }

  switch (action) {
    case 'ping':
    case 'get-state':
    case 'close':
    case 'focus-main':
      return { ok: true, action };
    case 'open': {
      if (!payload) return { ok: true, action };
      const out: Record<string, unknown> = {};
      if (payload.syncState && typeof payload.syncState === 'object' && !Array.isArray(payload.syncState)) {
        const sanitizedSync = sanitizeCompanionOverlayRequest(
          'sync-state',
          payload.syncState as Record<string, unknown>
        );
        if (!sanitizedSync.ok) return sanitizedSync;
        if (sanitizedSync.payload) out.syncState = sanitizedSync.payload;
      }
      if (payload.bounds && typeof payload.bounds === 'object' && !Array.isArray(payload.bounds)) {
        const sanitizedBounds = sanitizeCompanionOverlayRequest(
          'set-bounds',
          payload.bounds as Record<string, unknown>
        );
        if (!sanitizedBounds.ok) return sanitizedBounds;
        if (sanitizedBounds.payload) out.bounds = sanitizedBounds.payload;
      }
      return { ok: true, action, payload: out };
    }
    case 'set-bounds': {
      if (!payload) return { ok: false, error: '창 좌표 정보가 필요합니다.' };
      const out: Record<string, unknown> = {};
      if (typeof payload.x === 'number' && Number.isFinite(payload.x)) out.x = Math.round(payload.x);
      if (typeof payload.y === 'number' && Number.isFinite(payload.y)) out.y = Math.round(payload.y);
      if (typeof payload.width === 'number' && Number.isFinite(payload.width)) {
        out.width = Math.max(220, Math.min(1200, Math.round(payload.width)));
      }
      if (typeof payload.height === 'number' && Number.isFinite(payload.height)) {
        out.height = Math.max(280, Math.min(1200, Math.round(payload.height)));
      }
      return { ok: true, action, payload: out };
    }
    case 'move-by': {
      if (
        !payload ||
        typeof payload.dx !== 'number' ||
        !Number.isFinite(payload.dx) ||
        typeof payload.dy !== 'number' ||
        !Number.isFinite(payload.dy)
      ) {
        return { ok: false, error: '이동 좌표 값이 올바르지 않습니다.' };
      }
      return {
        ok: true,
        action,
        payload: {
          dx: Math.max(-2000, Math.min(2000, Math.round(payload.dx))),
          dy: Math.max(-2000, Math.min(2000, Math.round(payload.dy))),
        },
      };
    }
    case 'set-always-on-top': {
      if (!payload || typeof payload.alwaysOnTop !== 'boolean') {
        return { ok: false, error: '항상 위 설정 값이 올바르지 않습니다.' };
      }
      return { ok: true, action, payload: { alwaysOnTop: payload.alwaysOnTop } };
    }
    case 'set-click-through': {
      if (!payload || typeof payload.ignore !== 'boolean') {
        return { ok: false, error: '클릭 투과 설정 값이 올바르지 않습니다.' };
      }
      const out: Record<string, unknown> = { ignore: payload.ignore };
      if (typeof payload.locked === 'boolean') out.locked = payload.locked;
      return { ok: true, action, payload: out };
    }
    case 'set-roaming': {
      if (!payload || typeof payload.enabled !== 'boolean') {
        return { ok: false, error: '로밍 설정 값이 올바르지 않습니다.' };
      }
      const out: Record<string, unknown> = { enabled: payload.enabled };
      if (typeof payload.paused === 'boolean') out.paused = payload.paused;
      return { ok: true, action, payload: out };
    }
    case 'sync-state': {
      if (!payload) return { ok: true, action, payload: {} };
      const out: Record<string, unknown> = {};
      if (payload.characterId === null || typeof payload.characterId === 'string') {
        out.characterId = payload.characterId === null ? null : payload.characterId.slice(0, 120);
      }
      if (typeof payload.characterName === 'string') {
        out.characterName = payload.characterName.slice(0, 120);
      }
      if (payload.avatarPackId === null || typeof payload.avatarPackId === 'string') {
        out.avatarPackId = payload.avatarPackId === null ? null : payload.avatarPackId.slice(0, 120);
      }
      if (typeof payload.mood === 'string') {
        out.mood = payload.mood.slice(0, 48);
      }
      if (typeof payload.moodIntensity === 'number' && Number.isFinite(payload.moodIntensity)) {
        out.moodIntensity = Math.max(0, Math.min(1, payload.moodIntensity));
      }
      if (payload.theme === 'light' || payload.theme === 'dark') {
        out.theme = payload.theme;
      }
      if (payload.palette === 'arona' || payload.palette === 'plana') {
        out.palette = payload.palette;
      }
      if (typeof payload.bubbleText === 'string') {
        out.bubbleText = payload.bubbleText.slice(0, 400);
      }
      if (typeof payload.isGenerating === 'boolean') {
        out.isGenerating = payload.isGenerating;
      }
      if (typeof payload.updatedAt === 'number' && Number.isFinite(payload.updatedAt)) {
        out.updatedAt = payload.updatedAt;
      }
      return { ok: true, action, payload: out };
    }
  }
}

export function isCompanionOverlayView(): boolean {
  if (typeof window === 'undefined') return false;
  const winRecord = window as unknown as Record<string, unknown>;
  if (winRecord.__RONA_COMPANION_OVERLAY__ === true) return true;
  try {
    if (typeof document !== 'undefined' && document.documentElement?.dataset?.companionOverlay === 'true') {
      return true;
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get('overlay') === '1' || params.get('companionOverlay') === '1') {
      return true;
    }
  } catch {
    // Ignore restricted location/document environments
  }
  return false;
}

export interface DesktopOverlayBridgeTransport {
  postMessage: (message: unknown) => void;
  addMessageListener: (handler: (event: { data: unknown }) => void) => () => void;
}

export interface DesktopOverlayBridge {
  ping: (timeoutMs?: number) => Promise<{ supported: boolean; state?: CompanionOverlayHostState }>;
  invoke: <T = unknown>(
    action: CompanionOverlayAction,
    payload?: Record<string, unknown>,
    timeoutMs?: number
  ) => Promise<CompanionOverlayResponse<T>>;
  getState: () => Promise<CompanionOverlayHostState | null>;
  open: (syncState?: CompanionOverlaySyncedState) => Promise<CompanionOverlayHostState | null>;
  close: () => Promise<CompanionOverlayHostState | null>;
  setBounds: (bounds: Partial<CompanionOverlayBounds>) => Promise<CompanionOverlayHostState | null>;
  moveBy: (dx: number, dy: number) => Promise<CompanionOverlayHostState | null>;
  setAlwaysOnTop: (alwaysOnTop: boolean) => Promise<CompanionOverlayHostState | null>;
  setClickThrough: (ignore: boolean, locked?: boolean) => Promise<CompanionOverlayHostState | null>;
  setRoaming: (enabled: boolean, paused?: boolean) => Promise<CompanionOverlayHostState | null>;
  syncState: (state: CompanionOverlaySyncedState) => Promise<boolean>;
  focusMain: () => Promise<boolean>;
  onEvent: (listener: (evt: CompanionOverlayEventMessage) => void) => () => void;
  dispose: () => void;
}

function createDefaultBrowserTransport(): DesktopOverlayBridgeTransport | null {
  if (typeof window === 'undefined') return null;
  const targetWindow = window.parent && window.parent !== window ? window.parent : window;
  return {
    postMessage: (message: unknown) => {
      try {
        targetWindow.postMessage(message, '*');
      } catch {
        // Ignore postMessage failure in restricted frames
      }
    },
    addMessageListener: (handler) => {
      const listener = (ev: MessageEvent) => handler({ data: ev.data });
      window.addEventListener('message', listener);
      return () => window.removeEventListener('message', listener);
    },
  };
}

export function createDesktopOverlayBridge(
  customTransport?: DesktopOverlayBridgeTransport | null
): DesktopOverlayBridge {
  const transport =
    customTransport !== undefined ? customTransport : createDefaultBrowserTransport();
  let reqSeq = 0;
  const pending = new Map<
    string,
    {
      resolve: (res: CompanionOverlayResponse) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const eventListeners = new Set<(evt: CompanionOverlayEventMessage) => void>();

  const unsubscribeMessage = transport
    ? transport.addMessageListener((event) => {
        const data = event.data as Record<string, unknown> | null;
        if (!data || typeof data !== 'object') return;
        if (data.type === `${COMPANION_OVERLAY_CHANNEL_PREFIX}response`) {
          const reqId = typeof data.requestId === 'string' ? data.requestId : '';
          const entry = pending.get(reqId);
          if (!entry) return;
          pending.delete(reqId);
          clearTimeout(entry.timer);
          entry.resolve({
            ok: Boolean(data.ok),
            data: data.data,
            ...(typeof data.error === 'string' ? { error: data.error } : {}),
          });
          return;
        }
        if (
          data.type === `${COMPANION_OVERLAY_CHANNEL_PREFIX}event` &&
          (data.event === 'state-changed' || data.event === 'synced-state')
        ) {
          const evt: CompanionOverlayEventMessage = {
            type: 'rona-desktop-companion:event',
            event: data.event,
            data: data.data,
          };
          for (const listener of eventListeners) {
            try {
              listener(evt);
            } catch {
              // Ignore listener errors
            }
          }
        }
      })
    : () => {};

  const invoke = async <T = unknown>(
    action: CompanionOverlayAction,
    payload?: Record<string, unknown>,
    timeoutMs = 1200
  ): Promise<CompanionOverlayResponse<T>> => {
    const validated = sanitizeCompanionOverlayRequest(action, payload);
    if (!validated.ok) {
      return { ok: false, error: validated.error };
    }
    if (!transport) {
      return { ok: false, error: 'PC 데스크톱 호스트를 사용할 수 없는 환경입니다.' };
    }

    const requestId = `cov-${Date.now().toString(36)}-${++reqSeq}`;
    return new Promise<CompanionOverlayResponse<T>>((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        resolve({ ok: false, error: '응답 시간이 초과되었습니다.' });
      }, Math.max(30, timeoutMs));

      pending.set(requestId, {
        resolve: (res) => resolve(res as CompanionOverlayResponse<T>),
        timer,
      });

      transport.postMessage({
        type: `${COMPANION_OVERLAY_CHANNEL_PREFIX}${validated.action}`,
        requestId,
        ...(validated.payload !== undefined ? { payload: validated.payload } : {}),
      });
    });
  };

  const ping = async (
    timeoutMs = 250
  ): Promise<{ supported: boolean; state?: CompanionOverlayHostState }> => {
    if (!transport) return { supported: false };
    const res = await invoke<{ supported?: boolean; state?: CompanionOverlayHostState }>(
      'ping',
      undefined,
      timeoutMs
    );
    if (!res.ok || !res.data || res.data.supported !== true) {
      return { supported: false };
    }
    return {
      supported: true,
      state: res.data.state,
    };
  };

  return {
    ping,
    invoke,
    async getState() {
      const res = await invoke<CompanionOverlayHostState>('get-state');
      return res.ok && res.data ? res.data : null;
    },
    async open(syncState) {
      const res = await invoke<CompanionOverlayHostState>(
        'open',
        syncState ? { syncState } : undefined
      );
      return res.ok && res.data ? res.data : null;
    },
    async close() {
      const res = await invoke<CompanionOverlayHostState>('close');
      return res.ok && res.data ? res.data : null;
    },
    async setBounds(bounds) {
      const res = await invoke<CompanionOverlayHostState>(
        'set-bounds',
        bounds as Record<string, unknown>
      );
      return res.ok && res.data ? res.data : null;
    },
    async moveBy(dx, dy) {
      const res = await invoke<CompanionOverlayHostState>('move-by', { dx, dy }, 500);
      return res.ok && res.data ? res.data : null;
    },
    async setAlwaysOnTop(alwaysOnTop) {
      const res = await invoke<CompanionOverlayHostState>('set-always-on-top', { alwaysOnTop });
      return res.ok && res.data ? res.data : null;
    },
    async setClickThrough(ignore, locked) {
      const res = await invoke<CompanionOverlayHostState>(
        'set-click-through',
        locked === undefined ? { ignore } : { ignore, locked },
        500
      );
      return res.ok && res.data ? res.data : null;
    },
    async setRoaming(enabled, paused) {
      const res = await invoke<CompanionOverlayHostState>(
        'set-roaming',
        paused === undefined ? { enabled } : { enabled, paused }
      );
      return res.ok && res.data ? res.data : null;
    },
    async syncState(state) {
      const res = await invoke('sync-state', state as Record<string, unknown>, 800);
      return res.ok;
    },
    async focusMain() {
      const res = await invoke('focus-main');
      return res.ok;
    },
    onEvent(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
    dispose() {
      unsubscribeMessage();
      for (const [, entry] of pending) {
        clearTimeout(entry.timer);
      }
      pending.clear();
      eventListeners.clear();
    },
  };
}

let singletonBridge: DesktopOverlayBridge | null = null;

export function getDesktopOverlayBridge(): DesktopOverlayBridge {
  if (!singletonBridge) {
    singletonBridge = createDesktopOverlayBridge();
  }
  return singletonBridge;
}
