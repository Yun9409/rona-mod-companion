import {
  BUILT_IN_MOODS,
  type CompanionCharacter,
  type CompanionLlmRuntime,
  type CompanionLorebookEntry,
  type DialogueMessage,
  type MoodKey,
} from '../types/companion.ts';

export interface ParsedCompanionReply {
  text: string;
  mood: MoodKey;
  intensity: number;
  innerThought?: string;
  segments: string[];
  parseMode: 'json' | 'tag' | 'fallback';
}

export function clampEmotionIntensity(rawValue: unknown, fallback = 0.7): number {
  const safeFallback = Number.isFinite(fallback) ? Math.max(0, Math.min(1, fallback)) : 0.7;
  if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
    return Number(Math.max(0, Math.min(1, rawValue)).toFixed(3));
  }
  if (typeof rawValue === 'string' && rawValue.trim()) {
    const parsed = Number(rawValue.trim());
    if (Number.isFinite(parsed)) {
      return Number(Math.max(0, Math.min(1, parsed)).toFixed(3));
    }
  }
  return Number(safeFallback.toFixed(3));
}

const MOOD_SYNONYMS: Record<string, string> = {
  neutral: 'neutral',
  normal: 'neutral',
  calm: 'neutral',
  default: 'neutral',
  기본: 'neutral',
  평온: 'neutral',
  happy: 'happy',
  joy: 'happy',
  smile: 'happy',
  excited: 'happy',
  기쁨: 'happy',
  행복: 'happy',
  웃음: 'happy',
  shy: 'shy',
  blush: 'shy',
  embarrassed: 'shy',
  bashful: 'shy',
  수줍음: 'shy',
  수줍: 'shy',
  부끄러움: 'shy',
  surprised: 'surprised',
  surprise: 'surprised',
  shocked: 'surprised',
  amazed: 'surprised',
  놀람: 'surprised',
  깜짝: 'surprised',
  sad: 'sad',
  sorrow: 'sad',
  cry: 'sad',
  melancholy: 'sad',
  슬픔: 'sad',
  우울: 'sad',
  angry: 'angry',
  mad: 'angry',
  annoyed: 'angry',
  pout: 'angry',
  화남: 'angry',
  분노: 'angry',
  짜증: 'angry',
};

function stripModelThinkingTags(input: string): string {
  return input.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export function normalizeMoodKey(rawMood: unknown, allowedMoods?: string[]): MoodKey {
  if (typeof rawMood !== 'string') return 'neutral';
  const cleaned = rawMood.trim().toLowerCase();
  if (!cleaned) return 'neutral';

  const allowedSet = new Set<string>(
    (allowedMoods && allowedMoods.length > 0
      ? allowedMoods
      : BUILT_IN_MOODS.map((m) => m.key)
    ).map((m) => m.trim().toLowerCase())
  );

  if (allowedSet.has(cleaned)) {
    return cleaned;
  }

  const mapped = MOOD_SYNONYMS[cleaned];
  if (mapped && (allowedSet.has(mapped) || !allowedMoods || allowedMoods.length === 0)) {
    return mapped;
  }

  // Allow custom keys that contain valid slug characters when no strict allowlist rejects them
  if (!allowedMoods && /^[a-z0-9가-힣_-]{1,24}$/i.test(cleaned)) {
    return cleaned;
  }

  return 'neutral';
}

export function splitDialogueIntoQueue(rawText: string, maxSegments = 4): string[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const limit = Math.max(1, Math.min(4, maxSegments));
  if (normalized.length <= 68 && !normalized.includes('\n')) {
    return [normalized];
  }

  // Step 1: Split into paragraphs first
  const paragraphs = normalized
    .split(/\n{2,}|\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  // Step 2: Break paragraphs into sentence units
  const units: string[] = [];
  for (const para of paragraphs) {
    if (para.length <= 72) {
      units.push(para);
      continue;
    }
    const matches = para.match(/[^.!?。！？…]+(?:[.!?。！？…]+["'”’)\]]*|$)/g);
    if (!matches || matches.length <= 1) {
      units.push(para);
    } else {
      for (const sentence of matches) {
        const trimmed = sentence.trim();
        if (trimmed) units.push(trimmed);
      }
    }
  }

  if (units.length <= 1) {
    // Long single sentence without punctuation: split softly on comma/clause if very long
    if (normalized.length > 130) {
      const mid = Math.floor(normalized.length / 2);
      const breakIdx = normalized.indexOf(' ', mid);
      if (breakIdx > 24 && breakIdx < normalized.length - 16) {
        return [normalized.slice(0, breakIdx).trim(), normalized.slice(breakIdx).trim()];
      }
    }
    return [normalized];
  }

  // Step 3: Merge very short adjacent sentences so beats feel natural (target 2~4 segments)
  const merged: string[] = [];
  for (const unit of units) {
    if (merged.length === 0) {
      merged.push(unit);
      continue;
    }
    const prev = merged[merged.length - 1];
    if (prev.length < 28 && prev.length + unit.length + 1 <= 92) {
      merged[merged.length - 1] = `${prev} ${unit}`;
    } else {
      merged.push(unit);
    }
  }

  // Step 4: Cap segment count to maxSegments (2~4) by balancing trailing items
  while (merged.length > limit) {
    // Find shortest adjacent pair to combine
    let bestIdx = 0;
    let bestLen = Infinity;
    for (let i = 0; i < merged.length - 1; i++) {
      const len = merged[i].length + merged[i + 1].length;
      if (len < bestLen) {
        bestLen = len;
        bestIdx = i;
      }
    }
    merged.splice(bestIdx, 2, `${merged[bestIdx]} ${merged[bestIdx + 1]}`);
  }

  return merged;
}

function tryExtractJsonCandidate(text: string): Record<string, unknown> | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates: string[] = [];
  if (fenced?.[1]) {
    candidates.push(fenced[1].trim());
  }
  const trimmed = text.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    candidates.push(trimmed);
  } else {
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
    }
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

/**
 * 3-stage safe parser:
 * 1) Structured JSON ({ mood, text, innerThought?, segments? })
 * 2) Inline tags ([mood:happy], [thought:...], <thought>...</thought>)
 * 3) Raw text fallback with mood='neutral'
 */
export function parseCompanionResponse(rawOutput: string, allowedMoods?: string[]): ParsedCompanionReply {
  const cleanedRaw = stripModelThinkingTags(String(rawOutput ?? ''));
  if (!cleanedRaw) {
    return {
      text: '...',
      mood: 'neutral',
      intensity: 0.5,
      segments: ['...'],
      parseMode: 'fallback',
    };
  }

  // Stage 1: Structured JSON
  const jsonObj = tryExtractJsonCandidate(cleanedRaw);
  if (jsonObj) {
    const rawSegments = Array.isArray(jsonObj.segments)
      ? jsonObj.segments
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean)
      : [];

    const rawDialogue =
      typeof jsonObj.text === 'string'
        ? jsonObj.text.trim()
        : typeof jsonObj.reply === 'string'
          ? jsonObj.reply.trim()
          : typeof jsonObj.dialogue === 'string'
            ? jsonObj.dialogue.trim()
            : typeof jsonObj.message === 'string'
              ? jsonObj.message.trim()
              : rawSegments.join(' ');

    if (rawDialogue) {
      const mood = normalizeMoodKey(jsonObj.mood ?? jsonObj.emotion, allowedMoods);
      const defaultIntensity = mood === 'neutral' ? 0.5 : 0.7;
      const intensity = clampEmotionIntensity(
        jsonObj.intensity ?? jsonObj.moodIntensity ?? jsonObj.emotion_intensity,
        defaultIntensity
      );
      const rawThought = jsonObj.innerThought ?? jsonObj.inner_thought ?? jsonObj.thought;
      const innerThought = typeof rawThought === 'string' && rawThought.trim() ? rawThought.trim() : undefined;
      const segments =
        rawSegments.length >= 1 && rawSegments.length <= 4
          ? rawSegments
          : splitDialogueIntoQueue(rawDialogue, 4);

      return {
        text: rawDialogue,
        mood,
        intensity,
        ...(innerThought ? { innerThought } : {}),
        segments: segments.length > 0 ? segments : [rawDialogue],
        parseMode: 'json',
      };
    }
  }

  // Stage 2: Inline mood / intensity / thought tags
  let working = cleanedRaw;
  let detectedMood: MoodKey | null = null;
  let detectedIntensity: number | null = null;
  let detectedThought: string | undefined;

  const moodTagRegex = /\[(?:mood|emotion)\s*:\s*([^\]\r\n]+)\]/gi;
  let moodMatch: RegExpExecArray | null;
  while ((moodMatch = moodTagRegex.exec(working)) !== null) {
    detectedMood = normalizeMoodKey(moodMatch[1], allowedMoods);
  }
  working = working.replace(moodTagRegex, '').trim();

  const intensityTagRegex = /\[(?:intensity|강도)\s*:\s*([^\]\r\n]+)\]/gi;
  let intensityMatch: RegExpExecArray | null;
  while ((intensityMatch = intensityTagRegex.exec(working)) !== null) {
    detectedIntensity = clampEmotionIntensity(intensityMatch[1], 0.7);
  }
  working = working.replace(intensityTagRegex, '').trim();

  const bracketThoughtRegex = /\[(?:thought|innerThought|inner_thought|속마음)\s*:\s*([^\]]+)\]/gi;
  const bracketThoughtMatch = bracketThoughtRegex.exec(working);
  if (bracketThoughtMatch?.[1]?.trim()) {
    detectedThought = bracketThoughtMatch[1].trim();
  }
  working = working.replace(bracketThoughtRegex, '').trim();

  const xmlThoughtRegex = /<thought>([\s\S]*?)<\/thought>/gi;
  const xmlThoughtMatch = xmlThoughtRegex.exec(working);
  if (!detectedThought && xmlThoughtMatch?.[1]?.trim()) {
    detectedThought = xmlThoughtMatch[1].trim();
  }
  working = working.replace(xmlThoughtRegex, '').trim();

  if (detectedMood !== null || detectedThought !== undefined || detectedIntensity !== null) {
    const safeText = working || cleanedRaw;
    const finalMood = detectedMood ?? 'neutral';
    const segments = splitDialogueIntoQueue(safeText, 4);
    return {
      text: safeText,
      mood: finalMood,
      intensity: detectedIntensity ?? (finalMood === 'neutral' ? 0.5 : 0.7),
      ...(detectedThought ? { innerThought: detectedThought } : {}),
      segments: segments.length > 0 ? segments : [safeText],
      parseMode: 'tag',
    };
  }

  // Stage 3: Safe raw fallback
  const segments = splitDialogueIntoQueue(cleanedRaw, 4);
  return {
    text: cleanedRaw,
    mood: 'neutral',
    intensity: 0.5,
    segments: segments.length > 0 ? segments : [cleanedRaw],
    parseMode: 'fallback',
  };
}

export const DEFAULT_LOREBOOK_MAX_ENTRIES = 8;
export const DEFAULT_LOREBOOK_MAX_CHARS = 3200;

export interface SelectLorebookOptions {
  maxEntries?: number;
  maxChars?: number;
}

function matchesAnyLorebookKey(
  keys: ReadonlyArray<string> | undefined,
  haystack: string,
  caseSensitive: boolean
): boolean {
  if (!haystack || !Array.isArray(keys) || keys.length === 0) {
    return false;
  }
  for (const rawKey of keys) {
    if (typeof rawKey !== 'string') continue;
    const key = rawKey.trim();
    if (!key) continue;
    const needle = caseSensitive ? key : key.toLowerCase();
    if (haystack.includes(needle)) {
      return true;
    }
  }
  return false;
}

export function selectActiveLorebookEntries(
  entries: ReadonlyArray<CompanionLorebookEntry> | undefined,
  recentText: string,
  options?: SelectLorebookOptions
): CompanionLorebookEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }

  const maxEntries =
    typeof options?.maxEntries === 'number' && Number.isFinite(options.maxEntries)
      ? Math.max(0, Math.floor(options.maxEntries))
      : DEFAULT_LOREBOOK_MAX_ENTRIES;
  const maxChars =
    typeof options?.maxChars === 'number' && Number.isFinite(options.maxChars)
      ? Math.max(0, Math.floor(options.maxChars))
      : DEFAULT_LOREBOOK_MAX_CHARS;

  if (maxEntries === 0 || maxChars === 0) {
    return [];
  }

  const rawText = typeof recentText === 'string' ? recentText : '';
  const lowerText = rawText.toLowerCase();

  const matched: Array<{ entry: CompanionLorebookEntry; content: string; order: number; index: number }> = [];

  entries.forEach((entry, index) => {
    if (!entry || entry.enabled === false) return;
    const content = typeof entry.content === 'string' ? entry.content.trim() : '';
    if (!content) return;

    const isConstant = entry.constant === true || entry.alwaysActive === true;
    let isMatched = isConstant;

    if (!isMatched) {
      const caseSensitive = entry.caseSensitive === true;
      const haystack = caseSensitive ? rawText : lowerText;
      const primaryHit = matchesAnyLorebookKey(entry.keys, haystack, caseSensitive);
      if (primaryHit) {
        const hasSecondary =
          entry.selective === true &&
          Array.isArray(entry.secondaryKeys) &&
          entry.secondaryKeys.some((k: unknown) => typeof k === 'string' && k.trim().length > 0);
        isMatched = hasSecondary
          ? matchesAnyLorebookKey(entry.secondaryKeys, haystack, caseSensitive)
          : true;
      }
    }

    if (isMatched) {
      const order =
        typeof entry.insertionOrder === 'number' && Number.isFinite(entry.insertionOrder)
          ? entry.insertionOrder
          : 0;
      matched.push({ entry, content, order, index });
    }
  });

  matched.sort((a, b) => b.order - a.order || a.index - b.index);

  const selected: CompanionLorebookEntry[] = [];
  let totalChars = 0;

  for (const item of matched) {
    if (selected.length >= maxEntries) break;
    const remaining = maxChars - totalChars;
    if (remaining <= 0) break;

    if (item.content.length <= remaining) {
      selected.push({ ...item.entry, content: item.content });
      totalChars += item.content.length;
    } else {
      const truncated =
        remaining > 1
          ? `${item.content.slice(0, remaining - 1).trimEnd()}…`
          : item.content.slice(0, remaining);
      if (truncated.length > 0) {
        selected.push({ ...item.entry, content: truncated });
        totalChars += truncated.length;
      }
      break;
    }
  }

  return selected;
}

function buildRecentLorebookContextText(
  history: ReadonlyArray<DialogueMessage>,
  userInput?: string
): string {
  const parts = history
    .slice(-6)
    .map((msg) => msg.text)
    .filter((text): text is string => typeof text === 'string' && text.trim().length > 0);
  if (typeof userInput === 'string' && userInput.trim().length > 0) {
    parts.push(userInput.trim());
  }
  return parts.join('\n');
}

export function buildCompanionSystemPrompt(params: {
  character: CompanionCharacter;
  availableMoods: string[];
  showInnerThought: boolean;
  memorySnippets?: string[];
  activeLorebookEntries?: CompanionLorebookEntry[];
  recentText?: string;
}): string {
  const moods =
    params.availableMoods.length > 0
      ? params.availableMoods
      : BUILT_IN_MOODS.map((m) => m.key);

  const blocks: string[] = [
    `당신은 '${params.character.name}' 역할로 사용자와 1대1 대화를 나누는 동반자 캐릭터입니다.`,
    '자연스러운 한국어로 몰입감 있게 대답하며, 메타 설명이나 시스템 지침을 언급하지 마세요.',
  ];

  if (params.character.description.trim()) {
    blocks.push(`[캐릭터 소개]\n${params.character.description.trim()}`);
  }
  if (params.character.personality.trim()) {
    blocks.push(`[성격과 말투]\n${params.character.personality.trim()}`);
  }
  if (params.character.scenario.trim()) {
    blocks.push(`[현재 상황]\n${params.character.scenario.trim()}`);
  }
  if (params.character.systemPrompt?.trim()) {
    blocks.push(`[추가 지침]\n${params.character.systemPrompt.trim()}`);
  }

  const selectedLorebook = Array.isArray(params.activeLorebookEntries)
    ? params.activeLorebookEntries.filter(
        (entry) =>
          entry &&
          entry.enabled !== false &&
          typeof entry.content === 'string' &&
          entry.content.trim().length > 0
      )
    : selectActiveLorebookEntries(params.character.lorebook, params.recentText ?? '');

  if (selectedLorebook.length > 0) {
    const loreLines = selectedLorebook.map((entry) => {
      const title = typeof entry.name === 'string' ? entry.name.trim() : '';
      const body = entry.content.trim();
      return title ? `- [${title}] ${body}` : `- ${body}`;
    });
    blocks.push(`[세계관 및 로어북]\n${loreLines.join('\n')}`);
  }

  if (params.memorySnippets && params.memorySnippets.length > 0) {
    blocks.push(`[참고 기억]\n${params.memorySnippets.map((line) => `- ${line}`).join('\n')}`);
  }

  if (params.showInnerThought) {
    blocks.push(
      `[응답 형식]\n가능하면 아래 JSON 형식으로만 답하세요.\n{"mood":"${moods[0]}","intensity":0.7,"text":"대사 내용","innerThought":"짧은 속마음 한 문장"}\n사용 가능한 mood 값: ${moods.join(', ')}\nintensity는 0.0~1.0 범위의 감정 강도 선택 항목입니다.\nJSON 작성이 어렵다면 맨 앞에 [mood:표정키] 태그를 붙여 대사를 작성하세요.`
    );
  } else {
    blocks.push(
      `[응답 형식]\n가능하면 아래 JSON 형식으로만 답하세요.\n{"mood":"${moods[0]}","intensity":0.7,"text":"대사 내용"}\n사용 가능한 mood 값: ${moods.join(', ')}\nintensity는 0.0~1.0 범위의 감정 강도 선택 항목입니다.\nJSON 작성이 어렵다면 맨 앞에 [mood:표정키] 태그를 붙여 대사를 작성하세요.`
    );
  }

  return blocks.join('\n\n');
}

export interface RunCompanionTurnParams {
  character: CompanionCharacter;
  history: DialogueMessage[];
  userInput: string;
  availableMoods: string[];
  showInnerThought: boolean;
  memorySnippets?: string[];
  runtime: CompanionLlmRuntime;
  temperature: number;
  maxTokens: number;
  useStreaming: boolean;
  signal?: AbortSignal;
  onStreamPreview?: (previewText: string, requestId?: string) => void;
}

export interface RunCompanionTurnResult {
  rawText: string;
  parsed: ParsedCompanionReply;
  model: string;
  runtime: string;
  requestId?: string;
}

export async function runCompanionDialogueTurn(
  params: RunCompanionTurnParams
): Promise<RunCompanionTurnResult> {
  if (typeof window === 'undefined' || !window.rona?.llm) {
    throw new Error('대화 엔진에 연결할 수 없는 환경입니다.');
  }

  const recentLoreText = buildRecentLorebookContextText(params.history, params.userInput);
  const activeLorebookEntries = selectActiveLorebookEntries(
    params.character.lorebook,
    recentLoreText
  );

  const system = buildCompanionSystemPrompt({
    character: params.character,
    availableMoods: params.availableMoods,
    showInnerThought: params.showInnerThought,
    memorySnippets: params.memorySnippets,
    activeLorebookEntries,
  });

  const recentHistory = params.history.slice(-18).map((msg) => ({
    role: msg.role,
    content: msg.text,
  }));

  const messages = [...recentHistory, { role: 'user' as const, content: params.userInput }];

  if (params.useStreaming && typeof window.rona.llm.stream === 'function') {
    const handle = window.rona.llm.stream({
      system,
      messages,
      runtime: params.runtime,
      temperature: params.temperature,
      maxTokens: params.maxTokens,
      signal: params.signal,
    });

    let accumulated = '';
    for await (const chunk of handle) {
      if (typeof chunk.text === 'string' && chunk.text.length >= accumulated.length) {
        accumulated = chunk.text;
      } else if (typeof chunk.delta === 'string') {
        accumulated += chunk.delta;
      }
      if (accumulated) {
        params.onStreamPreview?.(accumulated, handle.requestId);
      }
    }

    const finalRes = await handle.result;
    const rawText = finalRes?.text || accumulated;
    return {
      rawText,
      parsed: parseCompanionResponse(rawText, params.availableMoods),
      model: finalRes?.model || '',
      runtime: finalRes?.runtime || params.runtime,
      requestId: handle.requestId,
    };
  }

  const res = await window.rona.llm.chat({
    system,
    messages,
    runtime: params.runtime,
    temperature: params.temperature,
    maxTokens: params.maxTokens,
    signal: params.signal,
  });

  return {
    rawText: res.text,
    parsed: parseCompanionResponse(res.text, params.availableMoods),
    model: res.model || '',
    runtime: res.runtime || params.runtime,
  };
}

export const IDLE_OUTREACH_INTERVAL_OPTIONS = [5, 15, 30] as const;
export const DEFAULT_IDLE_OUTREACH_COOLDOWN_MS = 5 * 60 * 1000;

export type IdleOutreachPauseReason =
  | 'disabled'
  | 'hidden'
  | 'generating'
  | 'composing'
  | 'modal-open'
  | 'quiet-hours'
  | 'cooldown'
  | null;

export interface IdleOutreachGuardInput {
  enabled: boolean;
  isDocumentHidden: boolean;
  isGenerating: boolean;
  isComposingInput: boolean;
  hasOpenModal: boolean;
  nowMs: number;
  lastOutreachAtMs: number;
  cooldownMs: number;
  quietHoursEnabled: boolean;
  quietHoursStartHour: number;
  quietHoursEndHour: number;
}

export interface IdleOutreachGuardResult {
  shouldPauseTimer: boolean;
  canTriggerNow: boolean;
  pauseReason: IdleOutreachPauseReason;
  remainingCooldownMs: number;
}

export interface OutreachMemoryCandidate {
  id?: string;
  primaryCharId?: string;
  title?: string;
  summary?: string;
  detail?: string;
  pinned?: boolean;
  importance?: number;
}

function normalizeHour(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return ((Math.floor(value) % 24) + 24) % 24;
}

export function isWithinQuietHours(
  dateOrHour: Date | number,
  startHour: number,
  endHour: number,
  enabled = true
): boolean {
  if (!enabled) return false;
  const currentHour =
    dateOrHour instanceof Date
      ? dateOrHour.getHours()
      : normalizeHour(dateOrHour);
  const start = normalizeHour(startHour);
  const end = normalizeHour(endHour);
  if (start === end) return false;
  if (start < end) {
    return currentHour >= start && currentHour < end;
  }
  return currentHour >= start || currentHour < end;
}

export function evaluateIdleOutreachGuard(
  input: IdleOutreachGuardInput
): IdleOutreachGuardResult {
  if (!input.enabled) {
    return {
      shouldPauseTimer: true,
      canTriggerNow: false,
      pauseReason: 'disabled',
      remainingCooldownMs: 0,
    };
  }
  if (input.isDocumentHidden) {
    return {
      shouldPauseTimer: true,
      canTriggerNow: false,
      pauseReason: 'hidden',
      remainingCooldownMs: 0,
    };
  }
  if (input.isGenerating) {
    return {
      shouldPauseTimer: true,
      canTriggerNow: false,
      pauseReason: 'generating',
      remainingCooldownMs: 0,
    };
  }
  if (input.isComposingInput) {
    return {
      shouldPauseTimer: true,
      canTriggerNow: false,
      pauseReason: 'composing',
      remainingCooldownMs: 0,
    };
  }
  if (input.hasOpenModal) {
    return {
      shouldPauseTimer: true,
      canTriggerNow: false,
      pauseReason: 'modal-open',
      remainingCooldownMs: 0,
    };
  }
  if (
    isWithinQuietHours(
      new Date(input.nowMs),
      input.quietHoursStartHour,
      input.quietHoursEndHour,
      input.quietHoursEnabled
    )
  ) {
    return {
      shouldPauseTimer: true,
      canTriggerNow: false,
      pauseReason: 'quiet-hours',
      remainingCooldownMs: 0,
    };
  }

  const cooldownMs = Math.max(0, input.cooldownMs);
  const elapsed = input.nowMs - input.lastOutreachAtMs;
  if (input.lastOutreachAtMs > 0 && elapsed < cooldownMs) {
    return {
      shouldPauseTimer: false,
      canTriggerNow: false,
      pauseReason: 'cooldown',
      remainingCooldownMs: Math.max(0, cooldownMs - elapsed),
    };
  }

  return {
    shouldPauseTimer: false,
    canTriggerNow: true,
    pauseReason: null,
    remainingCooldownMs: 0,
  };
}

export function selectOutreachMemorySnippets(
  entries: ReadonlyArray<OutreachMemoryCandidate>,
  charId?: string,
  maxItems = 3
): string[] {
  if (!Array.isArray(entries) || entries.length === 0 || maxItems <= 0) {
    return [];
  }
  const scored = entries
    .map((entry, index) => {
      const text = (entry.summary || entry.title || entry.detail || '').trim();
      if (!text) return null;
      const charMatch = Boolean(charId && entry.primaryCharId && entry.primaryCharId === charId);
      const score =
        (charMatch ? 100 : 0) +
        (entry.pinned ? 30 : 0) +
        (typeof entry.importance === 'number' ? entry.importance * 5 : 0);
      return { text, score, index };
    })
    .filter((item): item is { text: string; score: number; index: number } => item !== null);

  scored.sort((a, b) => b.score - a.score || a.index - b.index);

  const unique: string[] = [];
  for (const item of scored) {
    if (!unique.includes(item.text)) {
      unique.push(item.text);
      if (unique.length >= maxItems) break;
    }
  }
  return unique;
}

export function buildIdleOutreachPrompt(params: {
  character: CompanionCharacter;
  idleMinutes: number;
  memorySnippets?: string[];
  showInnerThought: boolean;
}): string {
  const safeMinutes = Math.max(1, Math.round(params.idleMinutes));
  const lines: string[] = [
    `사용자가 약 ${safeMinutes}분 동안 조용히 머물러 있습니다.`,
    `'${params.character.name}'의 말투로 부담스럽지 않은 짧은 인사나 다정한 안부 말 걸기를 1~2문장으로 먼저 건네 주세요.`,
    '타이머나 대기 시간 시스템을 직접 언급하지 말고 자연스러운 일상 대화처럼 말하세요.',
  ];
  if (params.memorySnippets && params.memorySnippets.length > 0) {
    lines.push(
      `참고할 기억 맥락: ${params.memorySnippets.join(' / ')}`
    );
  }
  if (params.showInnerThought) {
    lines.push('가능하면 속마음 한 문장도 함께 담아 주세요.');
  }
  return lines.join('\n');
}

export interface RunIdleOutreachTurnParams {
  character: CompanionCharacter;
  history: DialogueMessage[];
  idleMinutes: number;
  availableMoods: string[];
  showInnerThought: boolean;
  memorySnippets?: string[];
  runtime: CompanionLlmRuntime;
  temperature: number;
  maxTokens: number;
  signal?: AbortSignal;
}

export async function runIdleOutreachTurn(
  params: RunIdleOutreachTurnParams
): Promise<RunCompanionTurnResult> {
  if (typeof window === 'undefined' || !window.rona?.llm) {
    throw new Error('대화 엔진에 연결할 수 없는 환경입니다.');
  }

  const recentLoreText = buildRecentLorebookContextText(params.history);
  const activeLorebookEntries = selectActiveLorebookEntries(
    params.character.lorebook,
    recentLoreText
  );

  const system = buildCompanionSystemPrompt({
    character: params.character,
    availableMoods: params.availableMoods,
    showInnerThought: params.showInnerThought,
    memorySnippets: params.memorySnippets,
    activeLorebookEntries,
  });

  const recentHistory = params.history.slice(-8).map((msg) => ({
    role: msg.role,
    content: msg.text,
  }));

  const outreachInstruction = buildIdleOutreachPrompt({
    character: params.character,
    idleMinutes: params.idleMinutes,
    memorySnippets: params.memorySnippets,
    showInnerThought: params.showInnerThought,
  });

  const res = await window.rona.llm.chat({
    system,
    messages: [...recentHistory, { role: 'user', content: outreachInstruction }],
    runtime: params.runtime,
    temperature: params.temperature,
    maxTokens: Math.min(params.maxTokens, 260),
    signal: params.signal,
  });

  return {
    rawText: res.text,
    parsed: parseCompanionResponse(res.text, params.availableMoods),
    model: res.model || '',
    runtime: res.runtime || params.runtime,
  };
}
