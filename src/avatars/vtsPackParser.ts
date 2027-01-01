import type {
  AvatarViewerTransform,
  Cdi3PackMetadata,
  Cdi3ParameterEntry,
  Cdi3PartEntry,
  Live2dExpressionEntry,
  Live2dQuickAction,
  VtsHotkeyMetadata,
  VtsInitialTransform,
  VtsPackMetadata,
  VtsParameterMapping,
} from '../types/companion.ts';

interface RawVtubeHotkey {
  HotkeyID?: string;
  Name?: string;
  Action?: string;
  File?: string;
  Folder?: string;
  AutoReset?: boolean;
  IsActive?: boolean;
  FadeSecondsAmount?: number;
  Triggers?: {
    Trigger1?: string;
    Trigger2?: string;
    Trigger3?: string;
    ScreenButton?: number;
  };
}

interface RawVtubeParamSetting {
  Name?: string;
  Input?: string;
  OutputLive2D?: string;
  InputRangeLower?: number;
  InputRangeUpper?: number;
  OutputRangeLower?: number;
  OutputRangeUpper?: number;
  Smoothing?: number;
  UseBlinking?: boolean;
  UseBreathing?: boolean;
}

interface RawVtubeJson {
  Name?: string;
  FileReferences?: {
    Icon?: string;
    Model?: string;
    IdleAnimation?: string;
  };
  SavedModelPosition?: {
    Position?: { x?: number; y?: number; z?: number; X?: number; Y?: number; Z?: number };
    Rotation?: number;
    Size?: number;
  };
  ModelPosition?: {
    Position?: { x?: number; y?: number; z?: number; X?: number; Y?: number; Z?: number };
    Rotation?: number;
    Size?: number;
  };
  ModelBounds?: { Width?: number; Height?: number; width?: number; height?: number };
  Bounds?: { Width?: number; Height?: number; width?: number; height?: number };
  Hotkeys?: RawVtubeHotkey[];
  ParameterSettings?: RawVtubeParamSetting[];
}

interface RawCdi3Json {
  Version?: number;
  Parameters?: Array<{ Id?: string; GroupId?: string; Name?: string }>;
  ParameterGroups?: Array<{ Id?: string; GroupId?: string; Name?: string }>;
  Parts?: Array<{ Id?: string; Name?: string }>;
}

const STANDARD_TRACKING_PARAM_IDS = new Set([
  'paramanglex',
  'paramangley',
  'paramanglez',
  'parameyelopen',
  'parameyeropen',
  'parameyelballx',
  'parameyelbally',
  'parameyeballx',
  'parameyeBally'.toLowerCase(),
  'parameyelform',
  'parameyerform',
  'parambrowly',
  'parambrowry',
  'parambrowlx',
  'parambrowrx',
  'parambrowlangle',
  'parambrowrangle',
  'parambrowlform',
  'parambrowrform',
  'parammouthform',
  'parammouthopeny',
  'parambodyanglex',
  'parambodyangley',
  'parambodyanglez',
  'parambreath',
  'paramhairfront',
  'paramhairside',
  'paramhairback',
  'parambasex',
  'parambasey',
  'paramarmL'.toLowerCase(),
  'paramarmR'.toLowerCase(),
  'paramhandl',
  'paramhandr',
  'paramshoulder',
  'paramleg',
]);

const WATERMARK_RE = /(水印|watermark|워터마크)/i;
const EXPLICIT_SWITCH_RE =
  /(水印|watermark|워터마크|开关|切换|隐藏|显示|关闭|打开|끄기|켜기|토글|스위치|온오프|표시|숨김|전환|toggle|switch|on\/off|onoff|show|hide)/i;
const PHYSICS_OR_NOISE_RE =
  /(phys|sway|shake|bounce|jiggle|spring|pendulum|gravity|wind|chain|floating|float|loop|deform|base|offset|weight|damp|물리|흔들|揺れ|ゆれ|物理|链|飘|摆|晃|惯性|重力|风|悬浮|浮游|浮|底座|基座|修正|变形|收缩|循环)/i;
const OUTFIT_RE =
  /(의상|옷|복장|코트|자켓|재킷|후드|치마|모자|헤어|머리|가발|교복|드레스|outfit|cloth|costume|coat|jacket|hood|hat|hair|dress|uniform|hoodie|scarf|ribbon|衣装|服|帽子|髪|制服|パーカー|外套|衣服|裙子|长发|短发|发型|发色|头饰|发饰)/i;
const PROP_RE =
  /(안경|소품|악세|장식|귀|꼬리|날개|마이크|무기|가방|마스크|리본|목걸이|초커|베일|우산|컵|책|핸드폰|헤일로|glasses|prop|item|acc|ear|tail|wing|mic|weapon|bag|mask|choker|horn|halo|pet|toy|眼鏡|メガネ|小物|耳|尻尾|翼|マイク|装飾|アクセ|眼镜|饰品|猫耳|兔耳|尾巴|翅膀|光环|皇冠|面具|口罩|耳机|玩偶|手持)/i;
const EXPRESSION_RE =
  /(표정|홍조|볼|눈물|하트|별|땀|화남|웃|웃음|기쁨|슬픔|놀람|수줍|부끄|윙크|윙|blush|cheek|tear|cry|heart|star|sweat|shock|angry|happy|sad|shy|wink|sparkle|shadow|gloom|dark|赤面|涙|ハート|星|汗|笑顔|怒|悲|驚|照れ|ウインク|脸红|腮红|爱心|星星|眼泪|黑脸|生气|哭|开心|惊讶|害羞|表情)/i;
const SLIDER_RE =
  /(강도|정도|크기|길이|밝기|색상|색조|투명|불투명|비율|각도|위치|블러쉬|홍조|볼|slider|intensity|amount|scale|size|length|color|hue|alpha|opacity|blend|bright|cheek|blush|zoom|depth|強さ|大きさ|長さ|色|透明|赤面|頬)/i;
const TOGGLE_RE =
  /(토글|스위치|켜기|끄기|온오프|착용|해제|전환|변경|표시|숨김|워터마크|toggle|switch|on\/off|onoff|show|hide|wear|equip|mode|watermark|切替|オンオフ|着脱|表示|非表示|水印|开关|切换|隐藏|显示|关闭|打开)/i;

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function cleanLabel(raw: string): string {
  return raw
    .replace(/\.(exp3|motion3)\.json$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseVtsScale(sizeValue: unknown): number {
  if (typeof sizeValue !== 'number' || !Number.isFinite(sizeValue)) return 1;
  // VTube Studio Size is typically in [-100, +100] where 0 is baseline scale (~1.0)
  if (sizeValue >= -100 && sizeValue <= 100) {
    return Number(clamp(1 + sizeValue * 0.008, 0.55, 2.2).toFixed(3));
  }
  return Number(clamp(sizeValue, 0.55, 2.2).toFixed(3));
}

/**
 * Safely normalizes `.vtube.json` SavedModelPosition / ModelPosition into a bounded
 * viewer transform that can never push the model outside NDC [-1, 1] or shrink it out of sight.
 */
export function normalizeVtsInitialViewerTransform(
  init?: VtsInitialTransform | null
): AvatarViewerTransform {
  if (!init) {
    return { scale: 1, offsetX: 0, offsetY: 0 };
  }
  const rawScale = typeof init.scale === 'number' && Number.isFinite(init.scale) ? init.scale : 1;
  const rawX = typeof init.x === 'number' && Number.isFinite(init.x) ? init.x : 0;
  const rawY = typeof init.y === 'number' && Number.isFinite(init.y) ? init.y : 0;

  return {
    scale: Number(clamp(rawScale, 0.82, 1.45).toFixed(3)),
    offsetX: Number(clamp(rawX * 0.35, -0.22, 0.22).toFixed(4)),
    offsetY: Number(clamp(-rawY * 0.22, -0.16, 0.16).toFixed(4)),
  };
}

function stripUtf8Bom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function compareNatural(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function parseVtubeJsonText(
  rawText: string,
  opts?: {
    vtubeJsonPath?: string;
    itemsPinnedPath?: string;
    pinnedItemsCount?: number;
    resolveFilePath?: (relFile: string) => string | null;
  }
): VtsPackMetadata {
  let parsed: RawVtubeJson;
  try {
    parsed = JSON.parse(stripUtf8Bom(rawText)) as RawVtubeJson;
  } catch {
    return {
      ...(opts?.vtubeJsonPath ? { vtubeJsonPath: opts.vtubeJsonPath } : {}),
      ...(opts?.itemsPinnedPath ? { itemsPinnedPath: opts.itemsPinnedPath } : {}),
      ...(typeof opts?.pinnedItemsCount === 'number' ? { pinnedItemsCount: opts.pinnedItemsCount } : {}),
      hotkeys: [],
      parameterMappings: [],
    };
  }

  const posBlock = parsed.SavedModelPosition ?? parsed.ModelPosition;
  const boundsBlock = parsed.ModelBounds ?? parsed.Bounds;
  let initialTransform: VtsInitialTransform | undefined;
  if (posBlock || boundsBlock) {
    const rawX = posBlock?.Position?.x ?? posBlock?.Position?.X ?? 0;
    const rawY = posBlock?.Position?.y ?? posBlock?.Position?.Y ?? 0;
    const scale = parseVtsScale(posBlock?.Size);
    const rotation = typeof posBlock?.Rotation === 'number' && Number.isFinite(posBlock.Rotation)
      ? posBlock.Rotation
      : 0;
    const bw = boundsBlock?.Width ?? boundsBlock?.width;
    const bh = boundsBlock?.Height ?? boundsBlock?.height;
    initialTransform = {
      x: Number(clamp(typeof rawX === 'number' ? rawX : 0, -0.8, 0.8).toFixed(3)),
      y: Number(clamp(typeof rawY === 'number' ? rawY : 0, -0.8, 0.8).toFixed(3)),
      scale,
      ...(rotation !== 0 ? { rotation } : {}),
      ...(typeof bw === 'number' && typeof bh === 'number' && bw > 0 && bh > 0
        ? { bounds: { width: bw, height: bh } }
        : {}),
    };
  }

  const hotkeys: VtsHotkeyMetadata[] = [];
  if (Array.isArray(parsed.Hotkeys)) {
    parsed.Hotkeys.forEach((hk, index) => {
      if (!hk || typeof hk !== 'object') return;
      const action = typeof hk.Action === 'string' && hk.Action.trim() ? hk.Action.trim() : 'ToggleExpression';
      const file = typeof hk.File === 'string' && hk.File.trim() ? hk.File.trim() : undefined;
      const name =
        (typeof hk.Name === 'string' && hk.Name.trim()) ||
        (file ? cleanLabel(file) : `단축키 ${index + 1}`);
      const triggers: string[] = [];
      if (hk.Triggers && typeof hk.Triggers === 'object') {
        for (const t of [hk.Triggers.Trigger1, hk.Triggers.Trigger2, hk.Triggers.Trigger3]) {
          if (typeof t === 'string') {
            const cleanTrigger = t.trim();
            if (cleanTrigger && cleanTrigger.toLowerCase() !== 'none') {
              triggers.push(cleanTrigger);
            }
          }
        }
        if (typeof hk.Triggers.ScreenButton === 'number' && hk.Triggers.ScreenButton > 0) {
          triggers.push(`B${hk.Triggers.ScreenButton}`);
        }
      }
      const relFile = file && hk.Folder && typeof hk.Folder === 'string' && hk.Folder.trim()
        ? `${hk.Folder.trim()}/${file}`
        : file;
      const resolvedPath = relFile && opts?.resolveFilePath ? (opts.resolveFilePath(relFile) ?? opts.resolveFilePath(file!) ?? undefined) : undefined;

      hotkeys.push({
        id: (typeof hk.HotkeyID === 'string' && hk.HotkeyID.trim()) || `vts-hk-${index + 1}`,
        name,
        action,
        ...(file ? { file } : {}),
        ...(resolvedPath ? { resolvedPath } : {}),
        triggers,
        ...(typeof hk.FadeSecondsAmount === 'number' && Number.isFinite(hk.FadeSecondsAmount)
          ? { fadeSeconds: clamp(hk.FadeSecondsAmount, 0, 5) }
          : {}),
        ...(typeof hk.AutoReset === 'boolean' ? { autoReset: hk.AutoReset } : {}),
        ...(typeof hk.IsActive === 'boolean' ? { isActive: hk.IsActive } : {}),
      });
    });
  }

  const parameterMappings: VtsParameterMapping[] = [];
  if (Array.isArray(parsed.ParameterSettings)) {
    for (const ps of parsed.ParameterSettings) {
      if (!ps || typeof ps !== 'object') continue;
      const outputLive2D = typeof ps.OutputLive2D === 'string' ? ps.OutputLive2D.trim() : '';
      const input = typeof ps.Input === 'string' ? ps.Input.trim() : '';
      if (!outputLive2D) continue;
      parameterMappings.push({
        name: (typeof ps.Name === 'string' && ps.Name.trim()) || outputLive2D,
        input: input || outputLive2D,
        outputLive2D,
        ...(typeof ps.InputRangeLower === 'number' ? { inputMin: ps.InputRangeLower } : {}),
        ...(typeof ps.InputRangeUpper === 'number' ? { inputMax: ps.InputRangeUpper } : {}),
        ...(typeof ps.OutputRangeLower === 'number' ? { outputMin: ps.OutputRangeLower } : {}),
        ...(typeof ps.OutputRangeUpper === 'number' ? { outputMax: ps.OutputRangeUpper } : {}),
        ...(typeof ps.Smoothing === 'number' ? { smoothing: ps.Smoothing } : {}),
        ...(typeof ps.UseBlinking === 'boolean' ? { useBlinking: ps.UseBlinking } : {}),
        ...(typeof ps.UseBreathing === 'boolean' ? { useBreathing: ps.UseBreathing } : {}),
      });
    }
  }

  const rawIcon = parsed.FileReferences?.Icon;
  const resolvedIcon =
    typeof rawIcon === 'string' && rawIcon.trim() && opts?.resolveFilePath
      ? (opts.resolveFilePath(rawIcon.trim()) ?? undefined)
      : undefined;

  const rawIdle = parsed.FileReferences?.IdleAnimation;
  const resolvedIdle =
    typeof rawIdle === 'string' && rawIdle.trim()
      ? (opts?.resolveFilePath?.(rawIdle.trim()) ?? rawIdle.trim())
      : undefined;

  return {
    ...(opts?.vtubeJsonPath ? { vtubeJsonPath: opts.vtubeJsonPath } : {}),
    ...(typeof parsed.Name === 'string' && parsed.Name.trim() ? { modelName: parsed.Name.trim() } : {}),
    ...(resolvedIcon ? { iconPath: resolvedIcon } : {}),
    ...(resolvedIdle ? { idleAnimationFile: resolvedIdle } : {}),
    ...(initialTransform ? { initialTransform } : {}),
    hotkeys,
    parameterMappings,
    ...(opts?.itemsPinnedPath ? { itemsPinnedPath: opts.itemsPinnedPath } : {}),
    ...(typeof opts?.pinnedItemsCount === 'number' ? { pinnedItemsCount: opts.pinnedItemsCount } : {}),
  };
}

export function parseCdi3JsonText(rawText: string, cdi3Path?: string): Cdi3PackMetadata {
  let parsed: RawCdi3Json;
  try {
    parsed = JSON.parse(stripUtf8Bom(rawText)) as RawCdi3Json;
  } catch {
    return {
      ...(cdi3Path ? { cdi3Path } : {}),
      parameters: [],
      parameterGroups: [],
      parts: [],
      parameterDisplayNames: {},
    };
  }

  const parameterGroups: Array<{ id: string; name: string }> = [];
  const groupNameMap = new Map<string, string>();
  if (Array.isArray(parsed.ParameterGroups)) {
    for (const grp of parsed.ParameterGroups) {
      if (!grp || typeof grp.Id !== 'string' || !grp.Id.trim()) continue;
      const id = grp.Id.trim();
      const name = (typeof grp.Name === 'string' && grp.Name.trim()) || id;
      parameterGroups.push({ id, name });
      groupNameMap.set(id, name);
    }
  }

  const parameters: Cdi3ParameterEntry[] = [];
  const parameterDisplayNames: Record<string, string> = {};
  if (Array.isArray(parsed.Parameters)) {
    for (const p of parsed.Parameters) {
      if (!p || typeof p.Id !== 'string' || !p.Id.trim()) continue;
      const id = p.Id.trim();
      const name = (typeof p.Name === 'string' && p.Name.trim()) || id;
      const groupId = typeof p.GroupId === 'string' && p.GroupId.trim() ? p.GroupId.trim() : undefined;
      const groupName = groupId ? groupNameMap.get(groupId) : undefined;
      parameters.push({
        id,
        name,
        ...(groupId ? { groupId } : {}),
        ...(groupName ? { groupName } : {}),
      });
      parameterDisplayNames[id] = name;
    }
  }

  const parts: Cdi3PartEntry[] = [];
  if (Array.isArray(parsed.Parts)) {
    for (const part of parsed.Parts) {
      if (!part || typeof part.Id !== 'string' || !part.Id.trim()) continue;
      parts.push({
        id: part.Id.trim(),
        name: (typeof part.Name === 'string' && part.Name.trim()) || part.Id.trim(),
      });
    }
  }

  return {
    ...(cdi3Path ? { cdi3Path } : {}),
    parameters,
    parameterGroups,
    parts,
    parameterDisplayNames,
  };
}

export function resolveCdi3ParameterLabel(
  paramId: string,
  cdi3Meta?: Cdi3PackMetadata | null
): string {
  if (!paramId) return '';
  const mapped = cdi3Meta?.parameterDisplayNames?.[paramId];
  return mapped && mapped.trim() ? mapped.trim() : paramId;
}

function inferQuickActionCategory(text: string): Live2dQuickAction['category'] {
  if (OUTFIT_RE.test(text)) return 'outfit';
  if (PROP_RE.test(text)) return 'prop';
  if (EXPRESSION_RE.test(text)) return 'expression';
  return 'parameter';
}

function isWatermarkText(text: string): boolean {
  return WATERMARK_RE.test(text);
}

function isWatermarkAction(action: Live2dQuickAction): boolean {
  return isWatermarkText(
    `${action.label} ${action.originalLabel ?? ''} ${action.expressionName ?? ''} ${action.parameterId ?? ''}`
  );
}

function isGimmickParameter(
  param: Cdi3ParameterEntry,
  opts?: {
    physicsOutputParamIds?: ReadonlySet<string>;
    allowNumericFallback?: boolean;
  }
): boolean {
  const lowerId = param.id.trim().toLowerCase();
  if (!lowerId || STANDARD_TRACKING_PARAM_IDS.has(lowerId)) return false;

  // 1) Parameters driven by .physics3.json outputs are overwritten every frame -> unconditionally exclude
  if (opts?.physicsOutputParamIds?.has(lowerId)) return false;

  const combined = `${param.id} ${param.name} ${param.groupName ?? ''}`;
  const isExplicitSwitch = WATERMARK_RE.test(combined) || EXPLICIT_SWITCH_RE.test(combined);

  // 2) Filter physics/chain/float/base/deform/loop noise BEFORE Param123 pass-through,
  //    protecting explicit watermark/switch parameters from false positives.
  if (!isExplicitSwitch && PHYSICS_OR_NOISE_RE.test(combined)) {
    return false;
  }

  // 3) Explicit switch/toggle/watermark or clear outfit/prop/expression parameters
  if (
    isExplicitSwitch ||
    OUTFIT_RE.test(combined) ||
    PROP_RE.test(combined) ||
    EXPRESSION_RE.test(combined) ||
    TOGGLE_RE.test(combined)
  ) {
    return true;
  }

  // 4) When model already has formal .vtube.json hotkeys or .exp3.json expressions,
  //    do not dump arbitrary raw Param123 or generic numeric parameters.
  if (opts?.allowNumericFallback === false) {
    return false;
  }

  // Fallback for models without .vtube.json hotkeys and without .exp3.json expressions:
  if (/^param\d+$/i.test(param.id) && param.name.trim() !== param.id) {
    return true;
  }

  return SLIDER_RE.test(combined);
}

function inferParamControlType(param: Cdi3ParameterEntry): 'toggle' | 'slider' {
  const combined = `${param.id} ${param.name} ${param.groupName ?? ''}`;
  if (SLIDER_RE.test(combined) && !TOGGLE_RE.test(combined)) {
    return 'slider';
  }
  return 'toggle';
}

function normalizeActionLabelKey(raw: string): string {
  const cleaned = cleanLabel(raw)
    .normalize('NFC')
    .replace(/[\s_-]+/g, '')
    .toLowerCase();
  return cleaned || raw.trim().normalize('NFC').toLowerCase();
}

function normalizeMotionTargetKey(raw: string): string {
  const norm = raw.normalize('NFC').replace(/\\/g, '/').trim().toLowerCase();
  return norm.split('/').pop() || norm;
}

function getActionPriorityRank(action: Live2dQuickAction): number {
  if (action.source === 'vtube') return 0;
  if (action.source === 'expression') {
    return action.motionFile || action.motionGroup ? 2 : 1;
  }
  if (action.source === 'cdi3') return 3;
  return 4;
}

export function buildAutoLive2dQuickActions(input: {
  vtsMeta?: VtsPackMetadata;
  cdi3Meta?: Cdi3PackMetadata;
  expressions: Live2dExpressionEntry[];
  motionGroups: Record<string, string[]>;
  physicsOutputParamIds?: ReadonlySet<string>;
  maxActions?: number;
}): Live2dQuickAction[] {
  const limit = Math.max(4, Math.min(1024, input.maxActions ?? 256));
  const normalizedPhysicsOutputs = new Set<string>();
  if (input.physicsOutputParamIds) {
    for (const rawId of input.physicsOutputParamIds) {
      if (typeof rawId === 'string' && rawId.trim()) {
        normalizedPhysicsOutputs.add(rawId.trim().toLowerCase());
      }
    }
  }

  const actions: Live2dQuickAction[] = [];
  const seenExpressions = new Set<string>();
  const seenMotions = new Set<string>();
  const seenMotionBasenames = new Set<string>();
  const seenParams = new Set<string>();
  const seenLabels = new Set<string>();

  const pushUnique = (action: Live2dQuickAction) => {
    const labelKey = normalizeActionLabelKey(action.label);
    if (!labelKey) return;

    const exprKey = action.expressionName ? normalizeActionLabelKey(action.expressionName) : '';
    const exprRawLower = action.expressionName ? action.expressionName.trim().toLowerCase() : '';
    const paramKey = action.parameterId ? action.parameterId.trim().toLowerCase() : '';
    const motionKey = action.motionFile ? action.motionFile.trim().replace(/\\/g, '/').toLowerCase() : '';
    const motionBaseKey = action.motionFile ? normalizeMotionTargetKey(action.motionFile) : '';

    // Strict priority deduplication (vtube > exp3 > motion > cdi3) across target IDs and normalized labels
    if (seenLabels.has(labelKey)) return;
    if (action.source === 'cdi3' && seenExpressions.has(labelKey)) return;
    if (exprRawLower && (seenExpressions.has(exprRawLower) || seenExpressions.has(exprKey))) return;
    if (paramKey && seenParams.has(paramKey)) return;
    if (motionKey && (seenMotions.has(motionKey) || (motionBaseKey && seenMotionBasenames.has(motionBaseKey)))) {
      return;
    }

    seenLabels.add(labelKey);
    if (exprRawLower) {
      seenExpressions.add(exprRawLower);
      if (exprKey) seenExpressions.add(exprKey);
    }
    if (paramKey) seenParams.add(paramKey);
    if (motionKey) {
      seenMotions.add(motionKey);
      if (motionBaseKey) seenMotionBasenames.add(motionBaseKey);
    }

    actions.push({
      ...action,
      originalLabel: action.originalLabel ?? action.label,
    });
  };

  // 1) VTube Studio Hotkeys first (priority 1)
  let hasActiveVtsHotkeys = false;
  if (input.vtsMeta?.hotkeys) {
    for (const hk of input.vtsMeta.hotkeys) {
      if (hk.isActive === false) continue;
      const lowerAction = hk.action.toLowerCase();
      const keyboardTriggers = hk.triggers.filter(
        (t) => t.trim() && t.trim().toLowerCase() !== 'none' && !/^B\d+$/i.test(t.trim())
      );
      const hotkeyHint = keyboardTriggers.length > 0 ? keyboardTriggers.join('+') : undefined;

      if (lowerAction.includes('expression') && !lowerAction.includes('removeall')) {
        hasActiveVtsHotkeys = true;
        const cleanedHkFile = hk.file ? cleanLabel(hk.file).toLowerCase() : '';
        const matchedExpr = input.expressions.find(
          (expr) =>
            (hk.resolvedPath && expr.file.toLowerCase() === hk.resolvedPath.toLowerCase()) ||
            (hk.file && expr.file.toLowerCase().endsWith(hk.file.toLowerCase())) ||
            (cleanedHkFile && cleanLabel(expr.name).toLowerCase() === cleanedHkFile) ||
            expr.name.toLowerCase() === hk.name.toLowerCase()
        );
        const exprName = matchedExpr?.name || (hk.file ? cleanLabel(hk.file) : hk.name);
        const label = hk.name.trim() || exprName;
        const cat = inferQuickActionCategory(`${label} ${exprName}`);
        pushUnique({
          id: `vts-exp-${hk.id}`,
          label,
          originalLabel: label,
          category: cat === 'parameter' ? 'expression' : cat,
          controlType: 'toggle',
          source: 'vtube',
          expressionName: exprName,
          ...(hotkeyHint ? { hotkeyHint } : {}),
        });
      } else if (lowerAction.includes('animation') || lowerAction.includes('motion')) {
        const targetMotion = hk.resolvedPath || hk.file;
        if (targetMotion) {
          hasActiveVtsHotkeys = true;
          const label = hk.name.trim() || cleanLabel(targetMotion);
          pushUnique({
            id: `vts-mot-${hk.id}`,
            label,
            originalLabel: label,
            category: 'motion',
            controlType: 'trigger',
            source: 'vtube',
            motionFile: targetMotion,
            ...(hotkeyHint ? { hotkeyHint } : {}),
          });
        }
      }
    }
  }

  // 2) Formal .exp3.json expressions as quick toggles (priority 2: wins over single cdi3 params)
  const sortedExpressions = [...input.expressions].sort((a, b) => compareNatural(a.name, b.name));
  for (const expr of sortedExpressions) {
    const label = cleanLabel(expr.name) || expr.name;
    const cat = inferQuickActionCategory(`${expr.name} ${expr.file}`);
    pushUnique({
      id: `exp-${expr.name}`,
      label,
      originalLabel: label,
      category: cat === 'parameter' ? 'expression' : cat,
      controlType: 'toggle',
      source: 'expression',
      expressionName: expr.name,
    });
  }

  // 3) Non-idle .motion3.json motion groups as triggers (priority 3)
  const sortedGroups = Object.entries(input.motionGroups).sort(([a], [b]) => compareNatural(a, b));
  for (const [groupName, paths] of sortedGroups) {
    if (/idle|default|normal/i.test(groupName)) continue;
    const firstPath = paths[0];
    if (!firstPath) continue;
    const label = cleanLabel(groupName) || groupName;
    pushUnique({
      id: `mot-${groupName}`,
      label,
      originalLabel: label,
      category: 'motion',
      controlType: 'trigger',
      source: 'expression',
      motionGroup: groupName,
      motionFile: firstPath,
    });
  }

  // 4) CDI3 single parameters (priority 4: deduplicated against priorities 1~3,
  //    refined when model already has formal vtube hotkeys or .exp3.json expressions)
  const hasFormalExpressionsOrHotkeys = hasActiveVtsHotkeys || input.expressions.length > 0;
  if (input.cdi3Meta?.parameters) {
    for (const param of input.cdi3Meta.parameters) {
      if (
        !isGimmickParameter(param, {
          physicsOutputParamIds: normalizedPhysicsOutputs,
          allowNumericFallback: !hasFormalExpressionsOrHotkeys,
        })
      ) {
        continue;
      }

      const controlType = inferParamControlType(param);
      const category = inferQuickActionCategory(`${param.id} ${param.name} ${param.groupName ?? ''}`);
      pushUnique({
        id: `cdi-param-${param.id}`,
        label: param.name,
        originalLabel: param.name,
        category,
        controlType,
        source: 'cdi3',
        parameterId: param.id,
        minValue: 0,
        maxValue: 1,
        defaultValue: 0,
        activeValue: 1,
      });
    }
  }

  // When exceeding the safety cap (default 256), keep watermark switches and priorities 1~3 first,
  // then fill remaining slots with refined cdi3 parameters.
  let selected = actions;
  if (actions.length > limit) {
    selected = [...actions]
      .sort(
        (a, b) =>
          (isWatermarkAction(a) ? 0 : 1) - (isWatermarkAction(b) ? 0 : 1) ||
          getActionPriorityRank(a) - getActionPriorityRank(b) ||
          compareNatural(a.label, b.label) ||
          compareNatural(a.id, b.id)
      )
      .slice(0, limit);
  }

  // Keep watermark switches easily discoverable at the top, followed by strict numeric: true natural sort
  selected.sort(
    (a, b) =>
      (isWatermarkAction(a) ? 0 : 1) - (isWatermarkAction(b) ? 0 : 1) ||
      compareNatural(a.label, b.label) ||
      getActionPriorityRank(a) - getActionPriorityRank(b) ||
      compareNatural(a.id, b.id)
  );

  return selected;
}

export function parsePinnedItemsCount(rawText: string): number {
  try {
    const parsed = JSON.parse(stripUtf8Bom(rawText)) as unknown;
    if (Array.isArray(parsed)) return parsed.length;
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      for (const key of ['PinnedItems', 'Items', 'items', 'SceneItems']) {
        if (Array.isArray(obj[key])) {
          return (obj[key] as unknown[]).length;
        }
      }
    }
    return 0;
  } catch {
    return 0;
  }
}
