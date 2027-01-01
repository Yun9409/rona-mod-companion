import { BUILT_IN_MOODS, type BuiltInMoodKey } from '../types/companion.ts';

export interface ProcessedSpriteImage {
  bytes: Uint8Array;
  mimeType: string;
  width: number;
  height: number;
  dataUrl: string;
}

export interface SpriteVariantGenerationParams {
  basePrompt: string;
  moodKey: string;
  moodLabel: string;
  customMoodPrompt?: string;
  initImageDataUrl?: string;
  denoisingStrength?: number;
  seed?: number;
  removeSolidBackground?: boolean;
  bgTolerance?: number;
  signal?: AbortSignal;
  onProgress?: (percent: number, phase: string) => void;
}

export interface SpriteVariantGenerationResult extends ProcessedSpriteImage {
  seed: number;
  model: string;
  backend: string;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 불러오지 못했습니다.'));
    img.src = src;
  });
}

async function canvasToProcessedImage(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/webp' = 'image/png',
  quality = 0.92
): Promise<ProcessedSpriteImage> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (res) => {
        if (res) resolve(res);
        else reject(new Error('이미지 인코딩에 실패했습니다.'));
      },
      mimeType,
      quality
    );
  });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const dataUrl = canvas.toDataURL(mimeType, quality);
  return {
    bytes,
    mimeType,
    width: canvas.width,
    height: canvas.height,
    dataUrl,
  };
}

export async function resizeImageToSprite(
  source: Blob | string,
  opts?: { maxDimension?: number; preferredMime?: 'image/png' | 'image/webp' }
): Promise<ProcessedSpriteImage> {
  const maxDim = opts?.maxDimension ?? 1280;
  let objectUrl: string | null = null;
  let imgSrc: string;

  if (typeof source === 'string') {
    imgSrc = source;
  } else {
    objectUrl = URL.createObjectURL(source);
    imgSrc = objectUrl;
  }

  try {
    const img = await loadImageElement(imgSrc);
    const srcW = img.naturalWidth || img.width || 512;
    const srcH = img.naturalHeight || img.height || 512;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D 캔버스 컨텍스트를 열 수 없습니다.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, dstW, dstH);

    const mime = opts?.preferredMime ?? 'image/webp';
    return await canvasToProcessedImage(canvas, mime, 0.92);
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

/**
 * Corner flood-fill background removal for solid-background sprites.
 * Samples the 4 image corners, flood-fills connected pixels within the RGB tolerance,
 * and feathers the 1px boundary for cleaner edges.
 */
export async function removeSolidBackgroundFloodFill(
  imageSrc: string,
  options?: { tolerance?: number; feather?: number }
): Promise<ProcessedSpriteImage> {
  const tolerance = Math.max(8, Math.min(96, options?.tolerance ?? 34));
  const featherRange = Math.max(4, Math.min(48, options?.feather ?? 18));
  const img = await loadImageElement(imageSrc);
  const width = img.naturalWidth || img.width || 512;
  const height = img.naturalHeight || img.height || 512;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('배경 투명화용 2D 캔버스를 초기화할 수 없습니다.');
  }
  ctx.drawImage(img, 0, 0, width, height);

  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const totalPixels = width * height;

  const cornerCoords: Array<[number, number]> = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ];

  // Collect reference colors from opaque corners
  const refColors: Array<[number, number, number]> = [];
  for (const [cx, cy] of cornerCoords) {
    const off = (cy * width + cx) * 4;
    if (data[off + 3] > 20) {
      refColors.push([data[off], data[off + 1], data[off + 2]]);
    }
  }

  // If image corners are already transparent, return PNG as-is
  if (refColors.length === 0) {
    return await canvasToProcessedImage(canvas, 'image/png', 1);
  }

  const visited = new Uint8Array(totalPixels);
  const removed = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  const colorDistToAnyRef = (r: number, g: number, b: number): number => {
    let best = 9999;
    for (let i = 0; i < refColors.length; i++) {
      const dr = r - refColors[i][0];
      const dg = g - refColors[i][1];
      const db = b - refColors[i][2];
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist < best) best = dist;
    }
    return best;
  };

  const trySeed = (x: number, y: number) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    const off = idx * 4;
    if (data[off + 3] <= 20 || colorDistToAnyRef(data[off], data[off + 1], data[off + 2]) <= tolerance) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (const [cx, cy] of cornerCoords) {
    trySeed(cx, cy);
  }

  // BFS flood-fill from corners
  while (head < tail) {
    const idx = queue[head++];
    removed[idx] = 1;
    data[idx * 4 + 3] = 0;

    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0) trySeed(x - 1, y);
    if (x + 1 < width) trySeed(x + 1, y);
    if (y > 0) trySeed(x, y - 1);
    if (y + 1 < height) trySeed(x, y + 1);
  }

  // Soft feather pass on immediate boundary pixels
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (removed[idx]) continue;
      const touchesRemoved =
        (x > 0 && removed[idx - 1] === 1) ||
        (x + 1 < width && removed[idx + 1] === 1) ||
        (y > 0 && removed[idx - width] === 1) ||
        (y + 1 < height && removed[idx + width] === 1);
      if (!touchesRemoved) continue;
      const off = idx * 4;
      const dist = colorDistToAnyRef(data[off], data[off + 1], data[off + 2]);
      if (dist < tolerance + featherRange) {
        const ratio = Math.max(0, Math.min(1, (dist - tolerance * 0.65) / featherRange));
        data[off + 3] = Math.round(data[off + 3] * ratio);
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return await canvasToProcessedImage(canvas, 'image/png', 1);
}

function resolveMoodPromptHint(moodKey: string, moodLabel: string, customMoodPrompt?: string): string {
  if (customMoodPrompt && customMoodPrompt.trim()) {
    return customMoodPrompt.trim();
  }
  const builtIn = BUILT_IN_MOODS.find((m) => m.key === (moodKey.toLowerCase() as BuiltInMoodKey));
  if (builtIn) {
    return builtIn.promptHint;
  }
  return `${moodLabel || moodKey} facial expression`;
}

export async function generateExpressionVariant(
  params: SpriteVariantGenerationParams
): Promise<SpriteVariantGenerationResult> {
  if (typeof window === 'undefined' || !window.rona?.images?.generate) {
    throw new Error('이미지 생성 기능을 사용할 수 없는 환경입니다.');
  }

  const moodHint = resolveMoodPromptHint(params.moodKey, params.moodLabel, params.customMoodPrompt);
  const promptParts = [
    params.basePrompt.trim() || '1girl, anime visual novel character sprite, upper body, facing viewer',
    moodHint,
    'clean simple solid background, consistent character design, sharp lineart',
  ];
  const prompt = promptParts.filter(Boolean).join(', ');
  const fixedSeed =
    typeof params.seed === 'number' && Number.isFinite(params.seed)
      ? Math.floor(params.seed)
      : Math.floor(100000 + Math.random() * 899999);

  const response = await window.rona.images.generate({
    prompt,
    negativePrompt: 'multiple characters, cropped face, blurry, text, watermark, signature, low quality',
    seed: fixedSeed,
    width: 768,
    height: 1024,
    ...(params.initImageDataUrl
      ? {
          initImageDataUrl: params.initImageDataUrl,
          denoisingStrength:
            typeof params.denoisingStrength === 'number'
              ? Math.max(0.15, Math.min(0.85, params.denoisingStrength))
              : 0.42,
        }
      : {}),
    saveToGallery: false,
    signal: params.signal,
    onProgress: (progress) => {
      const pct = typeof progress.percent === 'number' ? progress.percent : 0;
      params.onProgress?.(pct, progress.stage || progress.phase || '생성 중');
    },
  });

  if (!response?.dataUrl) {
    throw new Error('생성된 이미지 결과를 받지 못했습니다.');
  }

  const processed = params.removeSolidBackground
    ? await removeSolidBackgroundFloodFill(response.dataUrl, { tolerance: params.bgTolerance ?? 34 })
    : await resizeImageToSprite(response.dataUrl, { maxDimension: 1280, preferredMime: 'image/webp' });

  return {
    ...processed,
    seed: typeof response.seed === 'number' ? response.seed : fixedSeed,
    model: response.model || '',
    backend: response.backend || '',
  };
}
