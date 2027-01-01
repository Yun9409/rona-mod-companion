import type {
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

const PHYSICS_OR_NOISE_RE = /(phys|sway|shake|bounce|jiggle|spring|pendulum|gravity|wind|물리|흔들|揺れ|ゆれ)/i;
const OUTFIT_RE = /(의상|옷|복장|코트|자켓|재킷|후드|치마|모자|헤어|머리|가발|교복|드레스|outfit|cloth|costume|coat|jacket|hood|hat|hair|dress|uniform|hoodie|scarf|ribbon|衣装|服|帽子|髪|制服|パーカー)/i;
const PROP_RE = /(안경|소품|악세|장식|귀|꼬리|날개|마이크|무기|가방|마스크|리본|목걸이|초커|베일|우산|컵|책|핸드폰|glasses|prop|item|acc|ear|tail|wing|mic|weapon|bag|mask|choker|glasses|horn|halo|pet|toy|眼鏡|メガネ|小物|耳|尻尾|翼|マイク|装飾|アクセ)/i;
const EXPRESSION_RE = /(표정|홍조|볼|눈물|하트|별|땀|화남|웃|웃음|기쁨|슬픔|놀람|수줍|부끄|윙크|윙|blush|cheek|tear|cry|heart|star|sweat|shock|angry|happy|sad|shy|wink|sparkle|shadow|gloom|dark|赤面|涙|ハート|星|汗|笑顔|怒|悲|驚|照れ|ウインク)/i;
const SLIDER_RE = /(강도|정도|크기|길이|밝기|색상|색조|투명|불투명|비율|각도|위치|블러쉬|홍조|볼|slider|intensity|amount|scale|size|length|color|hue|alpha|opacity|blend|bright|cheek|blush|zoom|depth|強さ|大きさ|長さ|色|透明|赤面|頬)/i;
const TOGGLE_RE = /(토글|스위치|켜기|끄기|온오프|착용|해제|전환|변경|표시|숨김|toggle|switch|on\/off|onoff|show|hide|wear|equip|mode|切替|オンオフ|着脱|表示|非表示)/i;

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
          if (typeof t === 'string' && t.trim()) triggers.push(t.trim());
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

function isGimmickParameter(param: Cdi3ParameterEntry): boolean {
  const lowerId = param.id.toLowerCase();
  if (STANDARD_TRACKING_PARAM_IDS.has(lowerId)) return false;
  const combined = `${param.id} ${param.name} ${param.groupName ?? ''}`;
  if (PHYSICS_OR_NOISE_RE.test(combined)) return false;

  // Custom numeric parameter IDs like Param123 with human-readable CDI3 names
  if (/^param\d+$/i.test(param.id) && param.name.trim() !== param.id) {
    return true;
  }

  return (
    OUTFIT_RE.test(combined) ||
    PROP_RE.test(combined) ||
    EXPRESSION_RE.test(combined) ||
    TOGGLE_RE.test(combined) ||
    SLIDER_RE.test(combined)
  );
}

function inferParamControlType(param: Cdi3ParameterEntry): 'toggle' | 'slider' {
  const combined = `${param.id} ${param.name} ${param.groupName ?? ''}`;
  if (SLIDER_RE.test(combined) && !TOGGLE_RE.test(combined)) {
    return 'slider';
  }
  return 'toggle';
}

export function buildAutoLive2dQuickActions(input: {
  vtsMeta?: VtsPackMetadata;
  cdi3Meta?: Cdi3PackMetadata;
  expressions: Live2dExpressionEntry[];
  motionGroups: Record<string, string[]>;
  maxActions?: number;
}): Live2dQuickAction[] {
  const limit = Math.max(4, Math.min(96, input.maxActions ?? 64));
  const actions: Live2dQuickAction[] = [];
  const seenExpressions = new Set<string>();
  const seenMotions = new Set<string>();
  const seenParams = new Set<string>();
  const seenLabels = new Set<string>();

  const pushUnique = (action: Live2dQuickAction) => {
    if (actions.length >= limit) return;
    const labelKey = action.label.trim().toLowerCase();
    if (!labelKey) return;
    if (seenLabels.has(labelKey) && !action.parameterId) return;
    seenLabels.add(labelKey);
    actions.push(action);
  };

  // 1) VTube Studio Hotkeys first (highest author intent)
  if (input.vtsMeta?.hotkeys) {
    for (const hk of input.vtsMeta.hotkeys) {
      if (hk.isActive === false) continue;
      const lowerAction = hk.action.toLowerCase();
      const hotkeyHint = hk.triggers.length > 0 ? hk.triggers.join('+') : undefined;

      if (lowerAction.includes('expression') && !lowerAction.includes('removeall')) {
        const matchedExpr = input.expressions.find(
          (expr) =>
            (hk.resolvedPath && expr.file.toLowerCase() === hk.resolvedPath.toLowerCase()) ||
            (hk.file && expr.file.toLowerCase().endsWith(hk.file.toLowerCase())) ||
            expr.name.toLowerCase() === hk.name.toLowerCase()
        );
        const exprName = matchedExpr?.name || (hk.file ? cleanLabel(hk.file) : hk.name);
        seenExpressions.add(exprName.toLowerCase());
        pushUnique({
          id: `vts-exp-${hk.id}`,
          label: hk.name || exprName,
          category: inferQuickActionCategory(`${hk.name} ${exprName}`) === 'parameter'
            ? 'expression'
            : inferQuickActionCategory(`${hk.name} ${exprName}`),
          controlType: 'toggle',
          source: 'vtube',
          expressionName: exprName,
          ...(hotkeyHint ? { hotkeyHint } : {}),
        });
      } else if (lowerAction.includes('animation') || lowerAction.includes('motion')) {
        const targetMotion = hk.resolvedPath || hk.file;
        if (targetMotion) {
          seenMotions.add(targetMotion.toLowerCase());
          pushUnique({
            id: `vts-mot-${hk.id}`,
            label: hk.name || cleanLabel(targetMotion),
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

  // 2) CDI3 gimmick parameters (props, outfits, expressions, sliders, Param123 -> readable name)
  if (input.cdi3Meta?.parameters) {
    for (const param of input.cdi3Meta.parameters) {
      if (!isGimmickParameter(param)) continue;
      if (seenParams.has(param.id.toLowerCase())) continue;
      seenParams.add(param.id.toLowerCase());

      const controlType = inferParamControlType(param);
      const category = inferQuickActionCategory(`${param.id} ${param.name} ${param.groupName ?? ''}`);
      pushUnique({
        id: `cdi-param-${param.id}`,
        label: param.name,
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

  // 3) Remaining .exp3.json expressions as quick toggles (naturally sorted)
  const sortedExpressions = [...input.expressions].sort((a, b) => compareNatural(a.name, b.name));
  for (const expr of sortedExpressions) {
    if (seenExpressions.has(expr.name.toLowerCase())) continue;
    seenExpressions.add(expr.name.toLowerCase());
    const cat = inferQuickActionCategory(`${expr.name} ${expr.file}`);
    pushUnique({
      id: `exp-${expr.name}`,
      label: cleanLabel(expr.name) || expr.name,
      category: cat === 'parameter' ? 'expression' : cat,
      controlType: 'toggle',
      source: 'expression',
      expressionName: expr.name,
    });
  }

  // 4) Non-idle motion groups as triggers if room remains (naturally sorted)
  const sortedGroups = Object.entries(input.motionGroups).sort(([a], [b]) => compareNatural(a, b));
  for (const [groupName, paths] of sortedGroups) {
    if (/idle|default|normal/i.test(groupName)) continue;
    const firstPath = paths[0];
    if (!firstPath || seenMotions.has(firstPath.toLowerCase())) continue;
    seenMotions.add(firstPath.toLowerCase());
    pushUnique({
      id: `mot-${groupName}`,
      label: cleanLabel(groupName) || groupName,
      category: 'motion',
      controlType: 'trigger',
      source: 'expression',
      motionGroup: groupName,
      motionFile: firstPath,
    });
  }

  return actions;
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
