import type { Live2dQuickAction } from '../types/companion.ts';

export interface HotkeyKeyToken {
  /** Accepted KeyboardEvent.code values (e.g. ['Digit0', 'Numpad0'], ['Tab'], ['KeyD']) */
  codes: string[];
  /** Accepted lowercase KeyboardEvent.key fallbacks when event.code is unavailable */
  keys: string[];
  /** Human-friendly keycap display label (e.g. 'Tab', '0', 'Num 0', 'D', 'F1') */
  displayLabel: string;
}

export interface ParsedHotkeyBinding {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  /** Ordered human-friendly modifier labels (e.g. ['Ctrl', 'Alt', 'Shift']) */
  modifiers: string[];
  /** Ordered non-modifier key tokens (1 for standard combos, 2+ for VTS chords like Tab+N8) */
  keyTokens: HotkeyKeyToken[];
  /** Accepted KeyboardEvent.code values for the final trigger key (backward compatibility) */
  codes: string[];
  /** Accepted lowercase KeyboardEvent.key fallbacks for the final trigger key (backward compatibility) */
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

const MODIFIER_CODES = new Set([
  'ControlLeft',
  'ControlRight',
  'ShiftLeft',
  'ShiftRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'OSLeft',
  'OSRight',
]);

const MODIFIER_KEYS = new Set(['control', 'shift', 'alt', 'meta', 'os', 'altgraph']);

const SPECIAL_KEY_MAP: Record<string, HotkeyKeyToken> = {
  space: { codes: ['Space'], keys: [' '], displayLabel: 'Space' },
  spacebar: { codes: ['Space'], keys: [' '], displayLabel: 'Space' },
  tab: { codes: ['Tab'], keys: ['tab'], displayLabel: 'Tab' },
  minus: { codes: ['Minus', 'NumpadSubtract'], keys: ['-'], displayLabel: '-' },
  equal: { codes: ['Equal'], keys: ['='], displayLabel: '=' },
  equals: { codes: ['Equal'], keys: ['='], displayLabel: '=' },
  comma: { codes: ['Comma'], keys: [','], displayLabel: ',' },
  period: { codes: ['Period', 'NumpadDecimal'], keys: ['.'], displayLabel: '.' },
  slash: { codes: ['Slash', 'NumpadDivide'], keys: ['/'], displayLabel: '/' },
  backslash: { codes: ['Backslash'], keys: ['\\'], displayLabel: '\\' },
  backquote: { codes: ['Backquote'], keys: ['`'], displayLabel: '`' },
  bracketleft: { codes: ['BracketLeft'], keys: ['['], displayLabel: '[' },
  bracketright: { codes: ['BracketRight'], keys: [']'], displayLabel: ']' },
  semicolon: { codes: ['Semicolon'], keys: [';'], displayLabel: ';' },
  quote: { codes: ['Quote'], keys: ["'"], displayLabel: "'" },
  arrowup: { codes: ['ArrowUp'], keys: ['arrowup'], displayLabel: '↑' },
  uparrow: { codes: ['ArrowUp'], keys: ['arrowup'], displayLabel: '↑' },
  arrowdown: { codes: ['ArrowDown'], keys: ['arrowdown'], displayLabel: '↓' },
  downarrow: { codes: ['ArrowDown'], keys: ['arrowdown'], displayLabel: '↓' },
  arrowleft: { codes: ['ArrowLeft'], keys: ['arrowleft'], displayLabel: '←' },
  leftarrow: { codes: ['ArrowLeft'], keys: ['arrowleft'], displayLabel: '←' },
  arrowright: { codes: ['ArrowRight'], keys: ['arrowright'], displayLabel: '→' },
  rightarrow: { codes: ['ArrowRight'], keys: ['arrowright'], displayLabel: '→' },
  backspace: { codes: ['Backspace'], keys: ['backspace'], displayLabel: 'Backspace' },
  delete: { codes: ['Delete'], keys: ['delete'], displayLabel: 'Delete' },
  insert: { codes: ['Insert'], keys: ['insert'], displayLabel: 'Insert' },
  home: { codes: ['Home'], keys: ['home'], displayLabel: 'Home' },
  end: { codes: ['End'], keys: ['end'], displayLabel: 'End' },
  pageup: { codes: ['PageUp'], keys: ['pageup'], displayLabel: 'PageUp' },
  pagedown: { codes: ['PageDown'], keys: ['pagedown'], displayLabel: 'PageDown' },
};

function resolveMainKeyToken(token: string): HotkeyKeyToken | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  const low = trimmed.toLowerCase();

  // Explicit numpad digits: Numpad0~Numpad9, Num0~Num9, Keypad0~Keypad9
  const numpadMatch = /^(?:numpad|num|keypad)([0-9])$/i.exec(low);
  if (numpadMatch) {
    const d = numpadMatch[1];
    return {
      codes: [`Numpad${d}`, `Digit${d}`],
      keys: [d],
      displayLabel: `Num ${d}`,
    };
  }

  // Digits: 0~9, N0~N9, Digit0~Digit9, Alpha0~Alpha9 (matches both top row Digit0~9 and Numpad0~9)
  const digitMatch = /^(?:n|digit|alpha)?([0-9])$/i.exec(low);
  if (digitMatch) {
    const d = digitMatch[1];
    return {
      codes: [`Digit${d}`, `Numpad${d}`],
      keys: [d],
      displayLabel: d,
    };
  }

  // Function keys: F1~F12
  const fnMatch = /^f(1[0-2]|[1-9])$/i.exec(low);
  if (fnMatch) {
    const num = fnMatch[1];
    return {
      codes: [`F${num}`],
      keys: [`f${num}`],
      displayLabel: `F${num}`,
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
      displayLabel: upperChar,
    };
  }

  if (SPECIAL_KEY_MAP[low]) {
    return SPECIAL_KEY_MAP[low];
  }

  return null;
}

export function getNormalizedKeyboardEventCode(event: KeyboardEventLike): string {
  const code = typeof event.code === 'string' ? event.code.trim() : '';
  if (code) return code;
  const key = typeof event.key === 'string' ? event.key.trim().toLowerCase() : '';
  return key;
}

export function isModifierCodeOrKey(codeOrKey: string): boolean {
  if (!codeOrKey) return false;
  return MODIFIER_CODES.has(codeOrKey) || MODIFIER_KEYS.has(codeOrKey.toLowerCase());
}

function tokenMatchesCodeOrKey(token: HotkeyKeyToken, codeOrKey: string): boolean {
  if (!codeOrKey) return false;
  return token.codes.includes(codeOrKey) || token.keys.includes(codeOrKey.toLowerCase());
}

function tokenMatchesEvent(token: HotkeyKeyToken, event: KeyboardEventLike): boolean {
  const code = typeof event.code === 'string' ? event.code.trim() : '';
  if (code) {
    return token.codes.includes(code);
  }
  const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';
  return Boolean(key && token.keys.includes(key));
}

function sameKeyToken(a: HotkeyKeyToken, b: HotkeyKeyToken): boolean {
  return a.codes.length === b.codes.length && a.codes.every((c, idx) => c === b.codes[idx]);
}

/**
 * Parses a VTS / key.txt `hotkeyHint` string (e.g. "LeftControl+N0", "Ctrl+0", "Tab+N8",
 * "Tab+D", "Alt+Shift+Q") into a structured binding supporting modifier combos and VTS 2-key chords.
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
  const keyTokens: HotkeyKeyToken[] = [];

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
      // Unrecognized token (e.g. LeftMouseButton): refuse to guess or hijack unrelated keys
      return null;
    }
    if (!keyTokens.some((existing) => sameKeyToken(existing, resolved))) {
      keyTokens.push(resolved);
    }
    if (keyTokens.length > 4) {
      return null;
    }
  }

  if (keyTokens.length === 0) return null;

  const modifiers: string[] = [];
  if (ctrl) modifiers.push('Ctrl');
  if (alt) modifiers.push('Alt');
  if (shift) modifiers.push('Shift');
  if (meta) modifiers.push('Meta');

  const lastToken = keyTokens[keyTokens.length - 1];
  return {
    ctrl,
    alt,
    shift,
    meta,
    modifiers,
    keyTokens,
    codes: lastToken.codes,
    keys: lastToken.keys,
  };
}

/**
 * Converts a VTS / key.txt `hotkeyHint` into human-friendly keycap segments
 * (e.g. "LeftControl+N0" -> ["Ctrl", "0"], "Tab+N8" -> ["Tab", "8"], "Numpad5" -> ["Num 5"]).
 */
export function formatHotkeyKeycaps(hotkeyHint?: string | null): string[] {
  const binding = parseHotkeyHint(hotkeyHint);
  if (!binding) return [];
  return [...binding.modifiers, ...binding.keyTokens.map((token) => token.displayLabel)];
}

/**
 * Converts a VTS / key.txt `hotkeyHint` into a readable display string
 * (e.g. "Ctrl + 0", "Tab + 8", "Tab + D", "Alt + Shift + Num 5").
 */
export function formatHotkeyDisplay(hotkeyHint?: string | null): string {
  return formatHotkeyKeycaps(hotkeyHint).join(' + ');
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
  event: KeyboardEventLike,
  pressedCodes?: ReadonlySet<string>
): boolean {
  if (event.repeat) return false;
  if (Boolean(event.ctrlKey) !== binding.ctrl) return false;
  if (Boolean(event.altKey) !== binding.alt) return false;
  if (Boolean(event.shiftKey) !== binding.shift) return false;
  if (Boolean(event.metaKey) !== binding.meta) return false;

  const eventEntry = getNormalizedKeyboardEventCode(event);
  if (!eventEntry || isModifierCodeOrKey(eventEntry)) return false;

  // Single non-modifier key binding (e.g. LeftControl+N0, Ctrl+Q, F1, D)
  if (binding.keyTokens.length === 1) {
    const token = binding.keyTokens[0];
    if (!tokenMatchesEvent(token, event)) return false;
    if (pressedCodes && pressedCodes.size > 0) {
      for (const held of pressedCodes) {
        if (!held || isModifierCodeOrKey(held)) continue;
        if (!tokenMatchesCodeOrKey(token, held)) {
          return false;
        }
      }
    }
    return true;
  }

  // Multi-key non-modifier VTS chord (e.g. Tab+N8, Tab+D, Tab+A)
  if (!pressedCodes || pressedCodes.size === 0) return false;
  if (!binding.keyTokens.some((token) => tokenMatchesEvent(token, event))) {
    return false;
  }

  const activeNonMod: string[] = [];
  const seenEntries = new Set<string>();
  const addActive = (entry: string) => {
    if (!entry || isModifierCodeOrKey(entry) || seenEntries.has(entry)) return;
    seenEntries.add(entry);
    activeNonMod.push(entry);
  };
  for (const held of pressedCodes) {
    addActive(held);
  }
  addActive(eventEntry);

  if (activeNonMod.length !== binding.keyTokens.length) {
    return false;
  }

  const consumed = new Set<number>();
  for (const token of binding.keyTokens) {
    const matchIdx = activeNonMod.findIndex(
      (entry, idx) => !consumed.has(idx) && tokenMatchesCodeOrKey(token, entry)
    );
    if (matchIdx === -1) return false;
    consumed.add(matchIdx);
  }
  return consumed.size === activeNonMod.length;
}

/**
 * Returns true when `event` is the lead/prefix key (such as Tab) of any registered multi-key
 * chord binding, allowing StageCanvas to suppress default focus traversal while the chord is held.
 */
export function isRegisteredChordPrefixKey(params: {
  stageFocused: boolean;
  quickActions: ReadonlyArray<Live2dQuickAction>;
  event: KeyboardEventLike;
}): boolean {
  const { stageFocused, quickActions, event } = params;
  if (!stageFocused) return false;
  if (isEditableKeyboardTarget(event.target)) return false;

  for (const action of quickActions) {
    if (!action.hotkeyHint) continue;
    const binding = parseHotkeyHint(action.hotkeyHint);
    if (!binding || binding.keyTokens.length < 2) continue;
    if (Boolean(event.ctrlKey) !== binding.ctrl) continue;
    if (Boolean(event.altKey) !== binding.alt) continue;
    if (Boolean(event.shiftKey) !== binding.shift) continue;
    if (Boolean(event.metaKey) !== binding.meta) continue;

    const prefixTokens = binding.keyTokens.slice(0, -1);
    if (prefixTokens.some((token) => tokenMatchesEvent(token, event))) {
      return true;
    }
  }
  return false;
}

export function findMatchingQuickActionForKeyEvent(params: {
  stageFocused: boolean;
  quickActions: ReadonlyArray<Live2dQuickAction>;
  event: KeyboardEventLike;
  pressedCodes?: ReadonlySet<string>;
}): Live2dQuickAction | null {
  const { stageFocused, quickActions, event, pressedCodes } = params;
  if (!stageFocused) return null;
  if (event.repeat) return null;
  if (isEditableKeyboardTarget(event.target)) return null;

  let bestAction: Live2dQuickAction | null = null;
  let bestSpecificity = -1;

  for (const action of quickActions) {
    if (!action.hotkeyHint) continue;
    const binding = parseHotkeyHint(action.hotkeyHint);
    if (!binding) continue;
    if (matchesHotkeyBinding(binding, event, pressedCodes)) {
      if (binding.keyTokens.length > bestSpecificity) {
        bestAction = action;
        bestSpecificity = binding.keyTokens.length;
      }
    }
  }
  return bestAction;
}
