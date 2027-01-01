import type {
  BuiltInMoodKey,
  CompanionLlmRuntime,
  GimmickKeyTxtEntry,
  Live2dExpressionEntry,
  Live2dMoodBinding,
  Live2dQuickAction,
} from '../types/companion.ts';

/**
 * Curated offline dictionary for VTuber / Live2D expressions, gestures, outfits,
 * and toggle controls across Chinese (Simplified/Traditional), Japanese, and English.
 * Longest phrases are matched first during translation so compound names like
 * `正常手关闭` -> `기본 손 끄기` and `手势游戏机` -> `손짓 게임기` read naturally.
 */
export const OFFLINE_GIMMICK_DICTIONARY: ReadonlyArray<readonly [string, string]> = [
  // Multi-character Chinese phrases (longest first)
  ['正常手关闭', '기본 손 끄기'],
  ['正常手打开', '기본 손 켜기'],
  ['长发关闭', '긴 머리 끄기'],
  ['长发打开', '긴 머리 켜기'],
  ['短发关闭', '짧은 머리 끄기'],
  ['短发打开', '짧은 머리 켜기'],
  ['外套关闭', '겉옷 끄기'],
  ['外套打开', '겉옷 켜기'],
  ['水印关闭', '워터마크 끄기'],
  ['水印打开', '워터마크 켜기'],
  ['发饰关闭', '머리 장식 끄기'],
  ['发饰打开', '머리 장식 켜기'],
  ['发饰开关', '머리 장식 전환'],
  ['猫耳关闭', '고양이 귀 끄기'],
  ['猫耳打开', '고양이 귀 켜기'],
  ['猫耳开关', '고양이 귀 전환'],
  ['手势游戏机', '손짓 게임기'],
  ['手势拿电话', '손짓 전화 들기'],
  ['手势举手', '손짓 손 들기'],
  ['手势棉花棒', '손짓 면봉'],
  ['拿电话', '전화 들기'],
  ['打电话', '전화하기'],
  ['游戏机', '게임기'],
  ['棉花棒', '면봉'],
  ['剪刀手', '브이 손짓'],
  ['双马尾', '트윈테일'],
  ['星星眼', '별 눈'],
  ['爱心眼', '하트 눈'],
  ['蚊香眼', '빙글 눈'],
  ['死鱼眼', '동태 눈'],
  ['麦克风', '마이크'],
  ['蝴蝶结', '리본'],
  ['贝雷帽', '베레모'],
  ['白眼', '흰자'],
  ['猫耳开', '고양이 귀 켜기'],
  ['猫耳关', '고양이 귀 끄기'],
  ['兔耳开', '토끼 귀 켜기'],
  ['兔耳关', '토끼 귀 끄기'],
  ['关闭', '끄기'],
  ['打开', '켜기'],
  ['开关', '전환'],
  ['切换', '전환'],
  ['隐藏', '숨기기'],
  ['显示', '표시'],
  ['重置', '초기화'],
  ['恢复', '복귀'],
  ['默认', '기본'],
  ['正常', '기본'],
  ['普通', '기본'],
  ['原版', '기본'],
  ['水印', '워터마크'],
  ['外套', '겉옷'],
  ['大衣', '코트'],
  ['夹克', '재킷'],
  ['卫衣', '후드티'],
  ['毛衣', '스웨터'],
  ['衬衫', '셔츠'],
  ['衬衣', '셔츠'],
  ['裙子', '치마'],
  ['衣服', '의상'],
  ['服装', '의상'],
  ['换装', '의상 변경'],
  ['校服', '교복'],
  ['睡衣', '잠옷'],
  ['女仆', '메이드'],
  ['发饰', '머리 장식'],
  ['头饰', '머리 장식'],
  ['发卡', '머리핀'],
  ['发夹', '머리핀'],
  ['头纱', '베일'],
  ['围巾', '목도리'],
  ['领带', '넥타이'],
  ['丝带', '리본'],
  ['帽子', '모자'],
  ['眼镜', '안경'],
  ['墨镜', '선글라스'],
  ['口罩', '마스크'],
  ['眼罩', '안대'],
  ['耳环', '귀걸이'],
  ['项链', '목걸이'],
  ['项圈', '초커'],
  ['猫耳', '고양이 귀'],
  ['兔耳', '토끼 귀'],
  ['狐耳', '여우 귀'],
  ['狗耳', '강아지 귀'],
  ['兽耳', '동물 귀'],
  ['耳朵', '귀'],
  ['尾巴', '꼬리'],
  ['翅膀', '날개'],
  ['光环', '헤일로'],
  ['呆毛', '바보털'],
  ['长发', '긴 머리'],
  ['短发', '짧은 머리'],
  ['马尾', '포니테일'],
  ['刘海', '앞머리'],
  ['后发', '뒷머리'],
  ['头发', '머리'],
  ['发型', '헤어'],
  ['哭泣', '울기'],
  ['流泪', '눈물'],
  ['哭哭', '울기'],
  ['泪眼', '눈물 눈'],
  ['委屈', '서운함'],
  ['伤心', '슬픔'],
  ['难过', '슬픔'],
  ['生气', '화남'],
  ['愤怒', '분노'],
  ['鼓嘴', '볼 부풀리기'],
  ['嘟嘴', '입 삐죽'],
  ['脸红', '볼 붉히기'],
  ['害羞', '수줍음'],
  ['红晕', '홍조'],
  ['腮红', '볼터치'],
  ['开心', '기쁨'],
  ['高兴', '기쁨'],
  ['微笑', '미소'],
  ['笑脸', '웃는 얼굴'],
  ['大笑', '활짝 웃기'],
  ['惊讶', '놀람'],
  ['震惊', '깜짝 놀람'],
  ['吃惊', '놀람'],
  ['惊恐', '놀람'],
  ['无语', '할 말 없음'],
  ['流汗', '식은땀'],
  ['汗颜', '식은땀'],
  ['黑脸', '어두운 표정'],
  ['黑化', '어두운 표정'],
  ['阴影', '그림자'],
  ['眯眼', '실눈'],
  ['闭眼', '눈 감기'],
  ['眨眼', '윙크'],
  ['吐舌', '혀 내밀기'],
  ['张嘴', '입 벌리기'],
  ['睡觉', '잠자기'],
  ['发呆', '멍함'],
  ['手势', '손짓'],
  ['举手', '손 들기'],
  ['挥手', '손 흔들기'],
  ['招手', '손 흔들기'],
  ['比心', '손하트'],
  ['比耶', '브이'],
  ['双手', '양손'],
  ['左手', '왼손'],
  ['右手', '오른손'],
  ['电话', '전화'],
  ['手机', '휴대폰'],
  ['手柄', '게임패드'],
  ['话筒', '마이크'],
  ['咖啡', '커피'],
  ['奶茶', '밀크티'],
  ['杯子', '컵'],
  ['画笔', '붓'],
  ['抱枕', '쿠션'],
  ['玩偶', '인형'],
  ['雨伞', '우산'],
  ['背景', '배경'],
  ['发光', '발광'],
  ['特效', '효과'],
  ['滤镜', '필터'],
  // Traditional Chinese variants
  ['關閉', '끄기'],
  ['打開', '켜기'],
  ['開關', '전환'],
  ['切換', '전환'],
  ['隱藏', '숨기기'],
  ['顯示', '표시'],
  ['長髮', '긴 머리'],
  ['短髮', '짧은 머리'],
  ['髮飾', '머리 장식'],
  ['頭飾', '머리 장식'],
  ['臉紅', '볼 붉히기'],
  ['生氣', '화남'],
  ['驚訝', '놀람'],
  ['開心', '기쁨'],
  ['手勢', '손짓'],
  ['舉手', '손 들기'],
  ['遊戲機', '게임기'],
  ['電話', '전화'],
  ['眼鏡', '안경'],
  ['貓耳', '고양이 귀'],
  ['翅膀', '날개'],
  // Japanese terms
  ['ウインク', '윙크'],
  ['メガネ', '안경'],
  ['眼鏡', '안경'],
  ['リボン', '리본'],
  ['ジャケット', '재킷'],
  ['コート', '코트'],
  ['フード', '후드'],
  ['パーカー', '후드티'],
  ['マイク', '마이크'],
  ['スマホ', '휴대폰'],
  ['オフ', '끄기'],
  ['オン', '켜기'],
  ['切替', '전환'],
  ['非表示', '숨기기'],
  ['表示', '표시'],
  ['赤面', '볼 붉히기'],
  ['照れ', '수줍음'],
  ['笑顔', '미소'],
  ['怒り', '화남'],
  ['悲しみ', '슬픔'],
  ['驚き', '놀람'],
  ['長髪', '긴 머리'],
  ['短髪', '짧은 머리'],
  ['上着', '겉옷'],
  ['衣装', '의상'],
  ['尻尾', '꼬리'],
  ['通常', '기본'],
  ['青ざめ', '창백함'],
  ['涙目', '눈물 눈'],
  ['ハイライト', '눈 하이라이트'],
  ['星目', '별 눈'],
  ['ハート目', '하트 눈'],
  // Single CJK characters (matched after all multi-char phrases)
  ['手', '손'],
  ['笑', '웃음'],
  ['哭', '울기'],
  ['泪', '눈물'],
  ['涙', '눈물'],
  ['怒', '화남'],
  ['惊', '놀람'],
  ['汗', '땀'],
  ['困', '졸림'],
  ['睡', '잠자기'],
  ['呆', '멍함'],
  ['角', '뿔'],
  ['伞', '우산'],
  ['笔', '펜'],
  ['书', '책'],
  ['刀', '칼'],
  ['枪', '총'],
  ['翼', '날개'],
  ['羽', '날개'],
  ['髪', '머리'],
  ['开', '켜기'],
  ['关', '끄기'],
  ['開', '켜기'],
  ['關', '끄기'],
];

const ENGLISH_GIMMICK_DICTIONARY: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bwatermark\b/gi, '워터마크'],
  [/\blong\s+hair\b/gi, '긴 머리'],
  [/\bshort\s+hair\b/gi, '짧은 머리'],
  [/\bcat\s+ears?\b/gi, '고양이 귀'],
  [/\bstar\s+eyes?\b/gi, '별 눈'],
  [/\bheart\s+eyes?\b/gi, '하트 눈'],
  [/\bhand\s+gesture\b/gi, '손짓'],
  [/\bnormal\s+hand\b/gi, '기본 손'],
  [/\bnormal\s+arm\b/gi, '기본 팔'],
  [/\bturn\s+off\b/gi, '끄기'],
  [/\bturn\s+on\b/gi, '켜기'],
  [/\bgamepad\b/gi, '게임기'],
  [/\bphone\b/gi, '전화'],
  [/\bglasses\b/gi, '안경'],
  [/\bcoat\b/gi, '겉옷'],
  [/\bjacket\b/gi, '재킷'],
  [/\bhoodie\b/gi, '후드티'],
  [/\bhat\b/gi, '모자'],
  [/\bribbon\b/gi, '리본'],
  [/\bwings?\b/gi, '날개'],
  [/\btail\b/gi, '꼬리'],
  [/\bhalo\b/gi, '헤일로'],
  [/\boutfit\b/gi, '의상'],
  [/\baccessory\b/gi, '장식'],
  [/\bmic(?:rophone)?\b/gi, '마이크'],
  [/\bblush\b/gi, '볼 붉히기'],
  [/\bshy\b/gi, '수줍음'],
  [/\bhappy\b/gi, '기쁨'],
  [/\bsmile\b/gi, '미소'],
  [/\bsad\b/gi, '슬픔'],
  [/\bcry(?:ing)?\b/gi, '울기'],
  [/\btears?\b/gi, '눈물'],
  [/\bangry\b/gi, '화남'],
  [/\bmad\b/gi, '화남'],
  [/\bpout\b/gi, '삐짐'],
  [/\bsurprised?\b/gi, '놀람'],
  [/\bshock(?:ed)?\b/gi, '깜짝 놀람'],
  [/\bwink\b/gi, '윙크'],
  [/\bsweat\b/gi, '땀'],
  [/\bsleep(?:ing|y)?\b/gi, '잠자기'],
  [/\bshadow\b/gi, '그림자'],
  [/\bdark\b/gi, '어두움'],
  [/\bneutral\b/gi, '기본'],
  [/\bdefault\b/gi, '기본'],
  [/\bnormal\b/gi, '기본'],
  [/\btoggle\b/gi, '전환'],
  [/\bswitch\b/gi, '전환'],
  [/\bhide\b/gi, '숨기기'],
  [/\bshow\b/gi, '표시'],
  [/\bclose\b/gi, '끄기'],
  [/\bopen\b/gi, '켜기'],
  [/\boff\b/gi, '끄기'],
  [/\bon\b/gi, '켜기'],
  [/\bhand(?:s)?\b/gi, '손'],
  [/\bhair\b/gi, '머리'],
  [/\bwave\b/gi, '손 흔들기'],
];

const SORTED_CJK_DICT = [...OFFLINE_GIMMICK_DICTIONARY].sort((a, b) => b[0].length - a[0].length);

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Removes unnecessary parentheses and forbidden technical terms from UI display labels.
 */
export function sanitizeGimmickDisplayLabel(raw: string): string {
  const cleaned = raw
    .replace(/[()（）[\]【】]/g, ' ')
    .replace(/\b(OTA|카트리지|슬롯|백엔드|프론트엔드|본체|내장|분리\s*모듈)\b/gi, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

/**
 * Translates a Live2D expression/parameter label to concise Korean using the built-in
 * offline dictionary (zero network or LLM dependency).
 */
export function translateGimmickLabelOffline(rawLabel: string): string {
  const trimmed = rawLabel
    .replace(/\.(exp3|motion3)\.json$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!trimmed) return '';

  // Keep pure short key codes like F1..F12, N0..N9, A..Z, LT, RT untouched
  if (/^(?:[A-Z]{1,2}|F\d{1,2}|N\d|\d{1,2})$/i.test(trimmed)) {
    return trimmed;
  }

  let working = trimmed;

  // Apply CJK phrase replacements with spacing boundaries so compound Korean words stay readable
  for (const [src, dst] of SORTED_CJK_DICT) {
    if (working.includes(src)) {
      working = working.split(src).join(` ${dst} `);
    }
  }

  // Apply English word-boundary replacements
  for (const [re, dst] of ENGLISH_GIMMICK_DICTIONARY) {
    working = working.replace(re, ` ${dst} `);
  }

  const normalized = sanitizeGimmickDisplayLabel(working);
  return normalized || trimmed;
}

/**
 * Normalizes keyboard shortcut strings from key.txt and VTube Studio `.vtube.json`
 * (e.g. `LeftControl+F1`, `Ctrl + F1`, `Alt+Numpad1`) into a canonical comparison key.
 */
export function normalizeHotkeySpec(raw: string): string {
  if (!raw) return '';
  const halfWidth = raw
    .replace(/＋/g, '+')
    .replace(/\s+/g, '')
    .trim();
  if (!halfWidth) return '';

  const parts = halfWidth.split('+').filter(Boolean);
  const modifiers: string[] = [];
  const keys: string[] = [];

  for (const part of parts) {
    const low = part.toLowerCase();
    if (low === 'ctrl' || low === 'control' || low === 'leftcontrol' || low === 'rightcontrol' || low === 'lctrl' || low === 'rctrl') {
      if (!modifiers.includes('ctrl')) modifiers.push('ctrl');
    } else if (low === 'alt' || low === 'leftalt' || low === 'rightalt' || low === 'lalt' || low === 'ralt') {
      if (!modifiers.includes('alt')) modifiers.push('alt');
    } else if (low === 'shift' || low === 'leftshift' || low === 'rightshift' || low === 'lshift' || low === 'rshift') {
      if (!modifiers.includes('shift')) modifiers.push('shift');
    } else if (/^numpad(\d)$/.test(low)) {
      keys.push(`n${low.slice(6)}`);
    } else if (/^keypad(\d)$/.test(low)) {
      keys.push(`n${low.slice(6)}`);
    } else if (/^alpha(\d)$/.test(low)) {
      keys.push(low.slice(5));
    } else if (/^num(\d)$/.test(low)) {
      keys.push(`n${low.slice(3)}`);
    } else {
      keys.push(low);
    }
  }

  modifiers.sort();
  return [...modifiers, ...keys].join('+');
}

export function formatHotkeyDisplay(normalized: string): string {
  if (!normalized) return '';
  return normalized
    .split('+')
    .map((tok) => {
      if (tok === 'ctrl') return 'Ctrl';
      if (tok === 'alt') return 'Alt';
      if (tok === 'shift') return 'Shift';
      return tok.toUpperCase();
    })
    .join('+');
}

function extractBaseKeyToken(normalizedHotkey: string): string {
  const parts = normalizedHotkey.split('+').filter(Boolean);
  const nonMod = parts.filter((p) => p !== 'ctrl' && p !== 'alt' && p !== 'shift');
  return (nonMod[nonMod.length - 1] ?? parts[parts.length - 1] ?? '').toUpperCase();
}

/**
 * Decodes external or in-zip `key.txt` bytes safely across UTF-8 (with BOM),
 * GB18030/GBK, EUC-KR, and Shift-JIS.
 */
export function decodeKeyTxtBytes(bytes: Uint8Array): string {
  if (!bytes || bytes.byteLength === 0) return '';
  // UTF-8 BOM or valid UTF-8
  try {
    const utf8 = stripBom(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return utf8;
  } catch {
    // Try legacy CJK encodings
  }

  let bestText = '';
  let bestScore = -Infinity;
  for (const enc of ['gb18030', 'euc-kr', 'shift-jis'] as const) {
    try {
      const decoded = stripBom(new TextDecoder(enc, { fatal: true }).decode(bytes));
      let score = 0;
      for (let i = 0; i < decoded.length; i++) {
        const c = decoded.charCodeAt(i);
        if (c === 0xfffd) {
          score -= 100;
        } else if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0x3040 && c <= 0x30ff)) {
          score += 3;
        } else if (c >= 0x20 && c <= 0x7e) {
          score += 1;
        } else if (c >= 0xff61 && c <= 0xff9f) {
          score -= 6;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestText = decoded;
      }
    } catch {
      // Encoding rejected
    }
  }
  return bestText || stripBom(new TextDecoder('utf-8').decode(bytes));
}

const MODIFIER_COMBO_RE =
  /^((?:(?:ctrl|control|alt|shift)\s*\+\s*)+(?:f1[0-2]|f[1-9]|numpad\d|keypad\d|num\d|n\d|[a-z0-9]))(?:\s*[:=：\-—·]?\s*|\s+)(.+)$/i;

const SINGLE_KEY_LINE_RE =
  /^(f1[0-2]|f[1-9]|numpad\d|keypad\d|num\d|n\d|lt|rt|[a-z]|[0-9])(?:\s*[:=：\-—·]\s*|\s+)(.+)$/i;

const REVERSED_KEY_LINE_RE =
  /^(.+?)\s*(?:[:=：\-—·]\s*|\s+)((?:(?:ctrl|control|alt|shift)\s*\+\s*)+(?:f1[0-2]|f[1-9]|numpad\d|keypad\d|num\d|n\d|[a-z0-9])|f1[0-2]|f[1-9]|numpad\d|n\d)$/i;

/**
 * Parses shortcut explanation files like `key.txt`:
 * - `Ctrl+F1脸红`
 * - `Ctrl+F1 脸红`
 * - `Alt+1: 外套关闭`
 * - `F10 - 眼镜`
 * - `N1 害羞`
 * - `脸红: Ctrl+F1`
 */
export function parseGimmickKeyTxt(rawText: string, sourceFile?: string): GimmickKeyTxtEntry[] {
  if (!rawText) return [];
  const lines = stripBom(rawText).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const entries: GimmickKeyTxtEntry[] = [];
  const seen = new Set<string>();

  for (const rawLine of lines) {
    const line = rawLine
      .replace(/＋/g, '+')
      .replace(/　/g, ' ')
      .replace(/^[•·*]\s*/, '')
      .trim();
    if (!line || line.length < 2) continue;
    if (/^(?:\/\/|#|===|---|\[)/.test(line)) continue;

    let rawHotkey = '';
    let rawDesc = '';

    const modMatch = line.match(MODIFIER_COMBO_RE);
    if (modMatch) {
      rawHotkey = modMatch[1].trim();
      rawDesc = modMatch[2].trim();
    } else {
      const singleMatch = line.match(SINGLE_KEY_LINE_RE);
      if (singleMatch) {
        rawHotkey = singleMatch[1].trim();
        rawDesc = singleMatch[2].trim();
      } else {
        const revMatch = line.match(REVERSED_KEY_LINE_RE);
        if (revMatch) {
          rawDesc = revMatch[1].trim();
          rawHotkey = revMatch[2].trim();
        }
      }
    }

    if (!rawHotkey || !rawDesc) continue;
    // Strip leading punctuation left from tight concatenations like `Ctrl+F1:脸红`
    rawDesc = rawDesc.replace(/^[:=：\-—·\s]+/, '').trim();
    if (!rawDesc || /^[\d\s+\-=:]+$/.test(rawDesc)) continue;

    const normalizedHotkey = normalizeHotkeySpec(rawHotkey);
    if (!normalizedHotkey) continue;

    const dedupKey = `${normalizedHotkey}|${rawDesc.toLowerCase()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const hotkey = formatHotkeyDisplay(normalizedHotkey);
    const rawKeyToken = extractBaseKeyToken(normalizedHotkey);
    const koreanLabel = translateGimmickLabelOffline(rawDesc) || rawDesc;

    entries.push({
      hotkey,
      normalizedHotkey,
      rawKeyToken,
      rawDescription: rawDesc,
      koreanLabel,
      ...(sourceFile ? { sourceFile } : {}),
    });
  }

  return entries;
}

/**
 * Auto-discovers shortcut description `*.txt` files bundled inside a Live2D ZIP archive.
 */
export function extractKeyTxtEntriesFromZipFiles(
  files: Map<string, Uint8Array>,
  baseDir: string,
  allowArchiveWide = true
): { detectedFiles: string[]; entries: GimmickKeyTxtEntry[] } {
  const folderPrefix = baseDir ? `${baseDir.toLowerCase()}/` : '';
  const txtPaths = Array.from(files.keys()).filter((p) => {
    const lower = p.toLowerCase();
    if (!lower.endsWith('.txt')) return false;
    if (lower.includes('license') || lower.includes('copying') || lower.includes('changelog')) {
      return false;
    }
    if (!allowArchiveWide && folderPrefix && !lower.startsWith(folderPrefix)) {
      return false;
    }
    const data = files.get(p);
    return Boolean(data && data.byteLength > 0 && data.byteLength <= 256 * 1024);
  });

  // Prioritize files whose name suggests hotkey/key documentation
  const scoreTxtPath = (p: string): number => {
    const base = (p.split('/').pop() || p).toLowerCase();
    let score = 0;
    if (folderPrefix && p.toLowerCase().startsWith(folderPrefix)) score += 20;
    if (/(key|hotkey|shortcut|按键|快捷键|说明|단축키|표정|기믹)/i.test(base)) score += 50;
    if (/readme/i.test(base)) score += 10;
    return score;
  };
  txtPaths.sort((a, b) => scoreTxtPath(b) - scoreTxtPath(a) || a.localeCompare(b));

  const detectedFiles: string[] = [];
  const entries: GimmickKeyTxtEntry[] = [];
  const seenKey = new Set<string>();

  for (const txtPath of txtPaths) {
    const bytes = files.get(txtPath);
    if (!bytes) continue;
    const text = decodeKeyTxtBytes(bytes);
    const parsed = parseGimmickKeyTxt(text, txtPath);
    if (parsed.length === 0) continue;
    detectedFiles.push(txtPath);
    for (const entry of parsed) {
      const k = `${entry.normalizedHotkey}|${entry.rawDescription.toLowerCase()}`;
      if (seenKey.has(k)) continue;
      seenKey.add(k);
      entries.push(entry);
    }
  }

  return { detectedFiles, entries };
}

function normalizeMatchToken(raw: string): string {
  return raw
    .replace(/\.(exp3|motion3)\.json$/i, '')
    .normalize('NFC')
    .replace(/[\s_\-·:]+/g, '')
    .toLowerCase();
}

export interface KeyTxtApplicationResult {
  quickActions: Live2dQuickAction[];
  displayLabels: Record<string, string>;
  matchedCount: number;
}

/**
 * Matches parsed `key.txt` entries onto existing quick actions and expressions,
 * updating display labels & hotkey hints without mutating internal IDs/filenames.
 */
export function applyKeyTxtEntriesToQuickActions(params: {
  quickActions: Live2dQuickAction[];
  expressions?: Live2dExpressionEntry[];
  entries: GimmickKeyTxtEntry[];
  existingLabels?: Record<string, string>;
}): KeyTxtApplicationResult {
  const displayLabels: Record<string, string> = { ...params.existingLabels };
  if (params.entries.length === 0) {
    return {
      quickActions: params.quickActions,
      displayLabels,
      matchedCount: 0,
    };
  }

  const byNormHotkey = new Map<string, GimmickKeyTxtEntry>();
  const byKeyToken = new Map<string, GimmickKeyTxtEntry>();
  const byNormDesc = new Map<string, GimmickKeyTxtEntry>();

  for (const entry of params.entries) {
    if (!byNormHotkey.has(entry.normalizedHotkey)) {
      byNormHotkey.set(entry.normalizedHotkey, entry);
    }
    if (entry.rawKeyToken && !byKeyToken.has(entry.rawKeyToken.toLowerCase())) {
      byKeyToken.set(entry.rawKeyToken.toLowerCase(), entry);
    }
    const descKey = normalizeMatchToken(entry.rawDescription);
    if (descKey && !byNormDesc.has(descKey)) {
      byNormDesc.set(descKey, entry);
    }
  }

  let matchedCount = 0;

  const updatedActions = params.quickActions.map((action) => {
    const rawLabel = action.originalLabel ?? action.label;
    const normHint = action.hotkeyHint ? normalizeHotkeySpec(action.hotkeyHint) : '';
    const hintToken = normHint ? extractBaseKeyToken(normHint).toLowerCase() : '';
    const normExpr = action.expressionName ? normalizeMatchToken(action.expressionName) : '';
    const normLabel = normalizeMatchToken(rawLabel);

    const matched =
      (normHint ? byNormHotkey.get(normHint) : undefined) ??
      (normExpr ? byNormDesc.get(normExpr) : undefined) ??
      (normLabel ? byNormDesc.get(normLabel) : undefined) ??
      (normExpr ? byKeyToken.get(normExpr) : undefined) ??
      (normLabel ? byKeyToken.get(normLabel) : undefined) ??
      (hintToken ? byKeyToken.get(hintToken) : undefined);

    if (!matched) return action;

    matchedCount += 1;
    displayLabels[action.id] = matched.koreanLabel;
    if (action.expressionName) {
      displayLabels[`expr:${action.expressionName}`] = matched.koreanLabel;
    }

    return {
      ...action,
      originalLabel: action.originalLabel ?? action.label,
      hotkeyHint: action.hotkeyHint || matched.hotkey,
    };
  });

  // Also map expressions that may not have a quickAction yet
  for (const expr of params.expressions ?? []) {
    const normExpr = normalizeMatchToken(expr.name);
    const matched = byNormDesc.get(normExpr) ?? byKeyToken.get(normExpr);
    if (matched && !displayLabels[`expr:${expr.name}`]) {
      displayLabels[`expr:${expr.name}`] = matched.koreanLabel;
    }
  }

  return {
    quickActions: updatedActions,
    displayLabels,
    matchedCount,
  };
}

const DIALOGUE_MOOD_PATTERNS: ReadonlyArray<{
  moodKey: BuiltInMoodKey;
  positive: RegExp[];
  negative?: RegExp[];
}> = [
  {
    moodKey: 'happy',
    positive: [
      /기쁨|미소|웃|행복|즐거|활짝|별\s*눈|하트\s*눈/,
      /开心|微笑|笑脸|大笑|高兴|快乐|星星眼|爱心眼|笑/,
      /笑顔|嬉し|楽し|星目|ハート目/,
      /\b(happy|smile|joy|laugh|cheer|fun)\b/i,
    ],
    negative: [/끄기|关闭|關閉|オフ|\boff\b|어두/i],
  },
  {
    moodKey: 'shy',
    positive: [
      /볼\s*붉|수줍|부끄|홍조|볼터치/,
      /脸红|臉紅|害羞|红晕|腮红/,
      /赤面|照れ/,
      /\b(shy|blush|embarrass|bashful)\b/i,
    ],
    negative: [/끄기|关闭|關閉|オフ|\boff\b/i],
  },
  {
    moodKey: 'sad',
    positive: [
      /슬픔|울기|울음|눈물|서운|우울/,
      /哭泣|流泪|哭哭|泪眼|委屈|伤心|难过|哭/,
      /悲し|涙/,
      /\b(sad|cry|crying|tear|tears|depress|sorry)\b/i,
    ],
    negative: [/끄기|关闭|關閉|オフ|\boff\b/i],
  },
  {
    moodKey: 'angry',
    positive: [
      /화남|분노|짜증|삐짐|볼\s*부풀|입\s*삐죽/,
      /生气|生氣|愤怒|鼓嘴|嘟嘴|怒/,
      /怒り/,
      /\b(angry|mad|furious|pout|annoy)\b/i,
    ],
    negative: [/끄기|关闭|關閉|オフ|\boff\b/i],
  },
  {
    moodKey: 'surprised',
    positive: [
      /놀람|깜짝|충격|경악/,
      /惊讶|驚訝|震惊|吃惊|惊恐|惊/,
      /驚き|驚/,
      /\b(surpris|shock|astonish|wow)\b/i,
    ],
    negative: [/끄기|关闭|關閉|オフ|\boff\b/i],
  },
  {
    moodKey: 'neutral',
    positive: [
      /^(기본|평온|보통|초기화|복귀)$/,
      /^(默认|普通|通常|正常)$/,
      /\b(neutral|normal|default)\b/i,
    ],
    negative: [/손|팔|머리|겉옷|옷|귀|꼬리|날개|끄기|关闭|關閉|手|发|髮|衣|耳/i],
  },
];

/**
 * Infers dialogue emotion bindings (`neutral`, `happy`, `sad`, `angry`, `shy`, `surprised`)
 * from original expression names, translated Korean labels, and parsed `key.txt` descriptions.
 */
export function inferLive2dMoodBindingsFromLabels(params: {
  expressions: Live2dExpressionEntry[];
  motionGroups?: Record<string, string[]>;
  quickActions?: Live2dQuickAction[];
  displayLabels?: Record<string, string>;
  keyTxtEntries?: GimmickKeyTxtEntry[];
  existingBindings?: Record<string, Live2dMoodBinding>;
  overwriteExisting?: boolean;
}): Record<string, Live2dMoodBinding> {
  const nextBindings: Record<string, Live2dMoodBinding> = {
    ...params.existingBindings,
  };

  // Build rich searchable corpus for each expression
  const exprCorpus = params.expressions.map((expr) => {
    const tokens: string[] = [expr.name, expr.file];
    const directLabel = params.displayLabels?.[`expr:${expr.name}`];
    if (directLabel) tokens.push(directLabel);

    const normExpr = normalizeMatchToken(expr.name);
    for (const action of params.quickActions ?? []) {
      if (
        action.expressionName &&
        action.expressionName.toLowerCase() === expr.name.toLowerCase()
      ) {
        tokens.push(action.label);
        if (action.originalLabel) tokens.push(action.originalLabel);
        const mapped = params.displayLabels?.[action.id];
        if (mapped) tokens.push(mapped);
      }
    }

    for (const entry of params.keyTxtEntries ?? []) {
      const matchByToken =
        entry.rawKeyToken && entry.rawKeyToken.toLowerCase() === normExpr;
      const matchByDesc = normalizeMatchToken(entry.rawDescription) === normExpr;
      if (matchByToken || matchByDesc) {
        tokens.push(entry.rawDescription, entry.koreanLabel);
      }
    }

    // Also include offline translation of expression name
    const offline = translateGimmickLabelOffline(expr.name);
    if (offline) tokens.push(offline);

    return {
      expr,
      searchParts: tokens.map((t) => t.trim()).filter(Boolean),
    };
  });

  const groupNames = Object.keys(params.motionGroups ?? {});

  for (const rule of DIALOGUE_MOOD_PATTERNS) {
    const existing = nextBindings[rule.moodKey];
    const existingExprValid =
      existing?.expressionName &&
      params.expressions.some((e) => e.name === existing.expressionName);

    let bestExpr: Live2dExpressionEntry | undefined;
    let bestScore = 0;

    for (const candidate of exprCorpus) {
      const joined = candidate.searchParts.join(' ');
      if (rule.negative?.some((neg) => neg.test(joined))) continue;

      let score = 0;
      for (const part of candidate.searchParts) {
        if (rule.positive.some((pos) => pos.test(part))) {
          // Exact concise match gets higher priority than incidental substring match
          score += part.length <= 8 ? 4 : 2;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestExpr = candidate.expr;
      }
    }

    const matchedGroup = groupNames.find((g) => {
      if (rule.negative?.some((neg) => neg.test(g))) return false;
      return rule.positive.some((pos) => pos.test(g));
    });

    if (bestExpr || matchedGroup) {
      const shouldSetExpr = Boolean(bestExpr && (params.overwriteExisting || !existingExprValid));
      nextBindings[rule.moodKey] = {
        ...existing,
        ...(shouldSetExpr && bestExpr ? { expressionName: bestExpr.name } : {}),
        ...(matchedGroup && !existing?.motionGroup ? { motionGroup: matchedGroup, motionIndex: 0 } : {}),
      };
    }
  }

  // Ensure Idle motion group is bound to neutral when present (never binding an arbitrary non-neutral expression)
  const idleGroup = groupNames.find((g) => /^(idle|default|normal)$/i.test(g) || /idle/i.test(g));
  if (idleGroup && !nextBindings.neutral?.motionGroup) {
    nextBindings.neutral = {
      ...nextBindings.neutral,
      motionGroup: idleGroup,
      motionIndex: 0,
    };
  }

  return nextBindings;
}

export function resolveGimmickDisplayLabel(
  action: Live2dQuickAction,
  displayLabels?: Record<string, string> | null
): string {
  const fromId = displayLabels?.[action.id]?.trim();
  if (fromId) return fromId;
  if (action.expressionName) {
    const fromExpr = displayLabels?.[`expr:${action.expressionName}`]?.trim();
    if (fromExpr) return fromExpr;
  }
  return action.label;
}

export function resolveExpressionDisplayLabel(
  expressionName: string,
  quickActions?: Live2dQuickAction[] | null,
  displayLabels?: Record<string, string> | null
): string {
  const direct = displayLabels?.[`expr:${expressionName}`]?.trim();
  if (direct) return direct;
  const linkedAction = (quickActions ?? []).find(
    (a) => a.expressionName && a.expressionName.toLowerCase() === expressionName.toLowerCase()
  );
  if (linkedAction) {
    const fromAction = displayLabels?.[linkedAction.id]?.trim();
    if (fromAction) return fromAction;
  }
  return expressionName;
}

function tryParseJsonMap(text: string): Record<string, string> | null {
  const trimmed = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates: string[] = [];
  if (fenced?.[1]) candidates.push(fenced[1].trim());
  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first !== -1 && last > first) {
    candidates.push(trimmed.slice(first, last + 1));
  }

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof v === 'string' && v.trim()) {
            out[k] = sanitizeGimmickDisplayLabel(v);
          }
        }
        return out;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export interface TranslatePackGimmicksResult {
  displayLabels: Record<string, string>;
  moodBindings: Record<string, Live2dMoodBinding>;
  translatedCount: number;
  usedLlm: boolean;
  llmTranslatedCount: number;
  offlineFallbackCount: number;
}

/**
 * Batch-translates Live2D quick action & expression display labels to Korean via
 * `window.rona.llm.chat` (using existing `llm` permission only) with automatic
 * offline lightweight dictionary fallback, and updates 6-emotion mood bindings.
 */
export async function translatePackGimmickLabels(params: {
  quickActions: Live2dQuickAction[];
  expressions: Live2dExpressionEntry[];
  motionGroups?: Record<string, string[]>;
  existingLabels?: Record<string, string>;
  existingBindings?: Record<string, Live2dMoodBinding>;
  keyTxtEntries?: GimmickKeyTxtEntry[];
  runtime?: CompanionLlmRuntime;
  llmChatFn?: (req: {
    system: string;
    messages: Array<{ role: 'user'; content: string }>;
    runtime?: CompanionLlmRuntime;
    temperature?: number;
    maxTokens?: number;
  }) => Promise<{ text: string }>;
}): Promise<TranslatePackGimmicksResult> {
  const nextLabels: Record<string, string> = { ...params.existingLabels };

  // Collect translatable source items without modifying internal IDs
  const sourceItems: Array<{ key: string; rawText: string; expressionName?: string }> = [];
  for (const action of params.quickActions) {
    const raw = (action.originalLabel ?? action.label).trim();
    if (!raw) continue;
    sourceItems.push({
      key: action.id,
      rawText: raw,
      expressionName: action.expressionName,
    });
  }
  for (const expr of params.expressions) {
    const alreadyCovered = sourceItems.some(
      (item) => item.expressionName && item.expressionName.toLowerCase() === expr.name.toLowerCase()
    );
    if (!alreadyCovered) {
      sourceItems.push({
        key: `expr:${expr.name}`,
        rawText: expr.name,
        expressionName: expr.name,
      });
    }
  }

  const chatFn =
    params.llmChatFn ??
    (typeof window !== 'undefined' && typeof window.rona?.llm?.chat === 'function'
      ? (req: {
          system: string;
          messages: Array<{ role: 'user'; content: string }>;
          runtime?: CompanionLlmRuntime;
          temperature?: number;
          maxTokens?: number;
        }) => window.rona!.llm.chat(req)
      : null);

  let usedLlm = false;
  let llmTranslatedCount = 0;
  let offlineFallbackCount = 0;
  const llmResults: Record<string, string> = {};

  // Try batch translation with rona.llm.chat in chunks of up to 36 items
  if (chatFn && sourceItems.length > 0) {
    const translatableForLlm = sourceItems.filter(
      (item) => !/^(?:[A-Z]{1,2}|F\d{1,2}|N\d|\d{1,2})$/i.test(item.rawText)
    );
    const chunkSize = 36;
    for (let i = 0; i < translatableForLlm.length; i += chunkSize) {
      const chunk = translatableForLlm.slice(i, i + chunkSize);
      const payload: Record<string, string> = {};
      for (const item of chunk) {
        payload[item.key] = item.rawText;
      }
      try {
        const res = await chatFn({
          system:
            '당신은 Live2D 아바타 표정·의상·소품 이름 번역기입니다. 입력 JSON의 각 키를 유지하고 값만 자연스럽고 간결한 한국어 버튼 표시명으로 번역해 순수 JSON 객체로만 답하세요. 괄호나 설명 문장은 절대 넣지 마세요.',
          messages: [{ role: 'user', content: JSON.stringify(payload) }],
          runtime: params.runtime ?? 'auto',
          temperature: 0.2,
          maxTokens: 900,
        });
        const parsed = tryParseJsonMap(res.text);
        if (parsed && Object.keys(parsed).length > 0) {
          usedLlm = true;
          for (const [k, v] of Object.entries(parsed)) {
            if (v) llmResults[k] = v;
          }
        }
      } catch {
        // Gracefully fall back to offline dictionary below
      }
    }
  }

  let translatedCount = 0;
  for (const item of sourceItems) {
    const fromLlm = llmResults[item.key]?.trim();
    if (fromLlm) {
      nextLabels[item.key] = fromLlm;
      if (item.expressionName) {
        nextLabels[`expr:${item.expressionName}`] = fromLlm;
      }
      llmTranslatedCount += 1;
      translatedCount += 1;
    } else {
      const fromOffline = translateGimmickLabelOffline(item.rawText);
      if (fromOffline) {
        nextLabels[item.key] = fromOffline;
        if (item.expressionName) {
          nextLabels[`expr:${item.expressionName}`] = fromOffline;
        }
        offlineFallbackCount += 1;
        if (fromOffline !== item.rawText) {
          translatedCount += 1;
        }
      }
    }
  }

  const moodBindings = inferLive2dMoodBindingsFromLabels({
    expressions: params.expressions,
    motionGroups: params.motionGroups,
    quickActions: params.quickActions,
    displayLabels: nextLabels,
    keyTxtEntries: params.keyTxtEntries,
    existingBindings: params.existingBindings,
    overwriteExisting: false,
  });

  return {
    displayLabels: nextLabels,
    moodBindings,
    translatedCount,
    usedLlm,
    llmTranslatedCount,
    offlineFallbackCount,
  };
}
