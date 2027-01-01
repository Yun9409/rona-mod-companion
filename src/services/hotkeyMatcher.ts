import type { Live2dQuickAction } from '../types/companion.ts';

export interface ParsedHotkeyBinding {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  /** Accepted KeyboardEvent.code values (e.g. ['Digit0', 'Numpad0'], ['KeyQ'], ['F1']) */
  codes: string[];
  /** Accepted lowercase KeyboardEvent.key fallbacks when event.code is unavailable */
  keys: string[];
}

export interface KeyboardEventTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

export interface KeyboardEventLike {
  code?: string;
  key?: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
  repeat?: boolean;
  target?: KeyboardEventTargetLike | EventTarget | null;
}

const CTRL_TOKENS = new Set([
  'ctrl',
  'control',
  'leftcontrol',
  'rightcontrol',
  'lctrl',
  'rctrl',
  'controlleft',
  'controlright',
]);

const ALT_TOKENS = new Set([
  'alt',
  'leftalt',
  'rightalt',
  'lalt',
  'ralt',
  'altleft',
  'altright',
  'option',
  'leftoption',
  'rightoption',
]);

const SHIFT_TOKENS = new Set([
  'shift',
  'leftshift',
  'rightshift',
  'lshift',
  'rshift',
  'shiftleft',
  'shiftright',
]);

const META_TOKENS = new Set([
  'meta',
  'cmd',
  'command',
  'leftcommand',
  'rightcommand',
  'leftmeta',
  'rightmeta',
  'metaleft',
  'metaright',
  'win',
  'super',
]);

const SPECIAL_KEY_MAP: Record<string, { codes: string[]; keys: string[] }> = {
  space: { codes: ['Space'], keys: [' '] },
  spacebar: { codes: ['Space'], keys: [' '] },
  tab: { codes: ['Tab'], keys: ['tab'] },
  minus: { codes: ['Minus', 'NumpadSubtract'], keys: ['-'] },
  equal: { codes: ['Equal'], keys: ['='] },
  equals: { codes: ['Equal'], keys: ['='] },
  comma: { codes: ['Comma'], keys: [','] },
  period: { codes: ['Period', 'NumpadDecimal'], keys: ['.'] },
  slash: { codes: ['Slash', 'NumpadDivide'], keys: ['/'] },
  backslash: { codes: ['Backslash'], keys: ['\\'] },
  backquote: { codes: ['Backquote'], keys: ['`'] },
  bracketleft: { codes: ['BracketLeft'], keys: ['['] },
  bracketright: { codes: ['BracketRight'], keys: [']'] },
  semicolon: { codes: ['Semicolon'], keys: [';'] },
  quote: { codes: ['Quote'], keys: ["'"] },
};

function resolveMainKeyToken(token: string): { codes: string[]; keys: string[] } | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  const low = trimmed.toLowerCase();

  // Digits: 0~9, N0~N9, Digit0~Digit9, Numpad0~Numpad9, Num0~Num9, Keypad0~Keypad9, Alpha0~Alpha9
  const digitMatch = /^(?:n|digit|numpad|num|keypad|alpha)?([0-9])$/i.exec(low);
  if (digitMatch) {
    const d = digitMatch[1];
    return {
      codes: [`Digit${d}`, `Numpad${d}`],
      keys: [d],
    };
  }

  // Function keys: F1~F12
  const fnMatch = /^f(1[0-2]|[1-9])$/i.exec(low);
  if (fnMatch) {
    const num = fnMatch[1];
    return {
      codes: [`F${num}`],
      keys: [`f${num}`],
    };
  }

  // English letters: A~Z or KeyA~KeyZ
  const letterMatch = /^(?:key)?([a-z])$/i.exec(low);
  if (letterMatch) {
    const lowerChar = letterMatch[1].toLowerCase();
    const upperChar = lowerChar.toUpperCase();
    return {
      codes: [`Key${upperChar}`],
      keys: [lowerChar],
    };
  }

  if (SPECIAL_KEY_MAP[low]) {
    return SPECIAL_KEY_MAP[low];
  }

  return null;
}

/**
 * Parses a VTS / key.txt `hotkeyHint` string (e.g. "LeftControl+N0", "Ctrl+0", "Ctrl+F1", "Alt+Shift+Q")
 * into a structured binding matched against KeyboardEvent.
 */
export function parseHotkeyHint(hotkeyHint?: string | null): ParsedHotkeyBinding | null {
  if (!hotkeyHint || typeof hotkeyHint !== 'string') return null;
  const cleaned = hotkeyHint
    .replace(/^[[\](（）【】]+|[[\](（）【】]+$/g, '')
    .replace(/[＋&]/g, '+')
    .replace(/\s+/g, '')
    .trim();
  if (!cleaned) return null;

  const rawParts = cleaned.split(/[+-]/).filter(Boolean);
  if (rawParts.length === 0) return null;

  let ctrl = false;
  let alt = false;
  let shift = false;
  let meta = false;
  let mainKey: { codes: string[]; keys: string[] } | null = null;

  for (const part of rawParts) {
    const low = part.toLowerCase();
    if (low === 'none') continue;
    // Ignore VTS screen button tokens like B1, B2 when present
    if (/^b\d+$/i.test(low)) continue;

    if (CTRL_TOKENS.has(low)) {
      ctrl = true;
      continue;
    }
    if (ALT_TOKENS.has(low)) {
      alt = true;
      continue;
    }
    if (SHIFT_TOKENS.has(low)) {
      shift = true;
      continue;
    }
    if (META_TOKENS.has(low)) {
      meta = true;
      continue;
    }

    const resolved = resolveMainKeyToken(part);
    if (!resolved) {
      // Unrecognized token: refuse to guess or hijack unrelated keys
      return null;
    }
    if (mainKey) {
      // Multiple simultaneous non-modifier keys cannot match a single keydown
      return null;
    }
    mainKey = resolved;
  }

  if (!mainKey) return null;

  return {
    ctrl,
    alt,
    shift,
    meta,
    codes: mainKey.codes,
    keys: mainKey.keys,
  };
}

export function isEditableKeyboardTarget(target: KeyboardEventLike['target']): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as KeyboardEventTargetLike;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (el.isContentEditable) {
    return true;
  }
  if (typeof el.closest === 'function') {
    try {
      if (el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) {
        return true;
      }
    } catch {
      // Ignore selector errors on non-DOM mocks
    }
  }
  return false;
}

export function matchesHotkeyBinding(
  binding: ParsedHotkeyBinding,
  event: KeyboardEventLike
): boolean {
  if (event.repeat) return false;
  if (Boolean(event.ctrlKey) !== binding.ctrl) return false;
  if (Boolean(event.altKey) !== binding.alt) return false;
  if (Boolean(event.shiftKey) !== binding.shift) return false;
  if (Boolean(event.metaKey) !== binding.meta) return false;

  const code = typeof event.code === 'string' ? event.code.trim() : '';
  if (code) {
    return binding.codes.includes(code);
  }
  const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';
  return Boolean(key && binding.keys.includes(key));
}

export function findMatchingQuickActionForKeyEvent(params: {
  stageFocused: boolean;
  quickActions: ReadonlyArray<Live2dQuickAction>;
  event: KeyboardEventLike;
}): Live2dQuickAction | null {
  const { stageFocused, quickActions, event } = params;
  if (!stageFocused) return null;
  if (event.repeat) return null;
  if (isEditableKeyboardTarget(event.target)) return null;

  for (const action of quickActions) {
    if (!action.hotkeyHint) continue;
    const binding = parseHotkeyHint(action.hotkeyHint);
    if (!binding) continue;
    if (matchesHotkeyBinding(binding, event)) {
      return action;
    }
  }
  return null;
}
