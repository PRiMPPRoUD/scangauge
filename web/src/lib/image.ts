import type { Box } from '../types';

export interface DownscaledImage {
  blob: Blob;
  width: number;
  height: number;
  previewUrl: string;
}

export interface EnhancedCrop {
  blob: Blob;
  width: number;
  height: number;
  /** The area of the original photo this crop came from, in 0..1 coords. */
  region: Box;
}

/** Scale dimensions so the long edge is at most `maxEdge`. */
export function scaledSize(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}

/** Decode a photo, downscale it for OCR, and return a JPEG blob + preview URL. */
export async function downscaleImage(file: File, maxEdge = 1600): Promise<DownscaledImage> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Not an image');
  }

  const { width, height } = scaledSize(bitmap.width, bitmap.height, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not read image');
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', 0.9);
  });
  if (!blob) throw new Error('Could not encode image');

  return { blob, width, height, previewUrl: URL.createObjectURL(blob) };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Cut the gauge display out of the photo, enlarge it, and turn it into a
 * high-contrast black-and-white image. The display is only a fraction of a
 * phone photo, so a second OCR pass on this crop sees much larger glyphs than
 * the whole-image pass and stops losing decimal points.
 *
 * The display is mostly dark with bright digits, so thresholding near the 88th
 * percentile keeps the thin strokes of digits such as "5" intact. A threshold
 * picked by Otsu sits too low on these photos: it fattens the glyphs and they
 * merge into each other. `thresholdPercentile` is exposed so the scan can run
 * a second, slightly stricter pass.
 */
export async function enhanceGaugeCrop(
  blob: Blob,
  region: Box,
  thresholdPercentile = 0.88,
): Promise<EnhancedCrop | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null;
  }

  const clamped: Box = {
    x0: clamp01(region.x0),
    y0: clamp01(region.y0),
    x1: clamp01(region.x1),
    y1: clamp01(region.y1),
  };
  const sx = Math.floor(clamped.x0 * bitmap.width);
  const sy = Math.floor(clamped.y0 * bitmap.height);
  const sw = Math.max(1, Math.ceil((clamped.x1 - clamped.x0) * bitmap.width));
  const sh = Math.max(1, Math.ceil((clamped.y1 - clamped.y0) * bitmap.height));

  // Aim for a crop about 2200 px wide; the enlarged glyphs are what makes the
  // decimal point readable again.
  const scale = Math.max(1, Math.min(4, 2200 / sw));
  const width = Math.round(sw * scale);
  const height = Math.round(sh * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close?.();
    return null;
  }

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);
  bitmap.close?.();

  const source = context.getImageData(0, 0, width, height);
  const gray = new Float32Array(width * height);
  const histogram = new Array<number>(256).fill(0);
  for (let index = 0; index < gray.length; index += 1) {
    const offset = index * 4;
    const luminance =
      0.299 * source.data[offset] +
      0.587 * source.data[offset + 1] +
      0.114 * source.data[offset + 2];
    gray[index] = luminance;
    histogram[Math.round(luminance)] += 1;
  }

  const percentile = (fraction: number): number => {
    const target = gray.length * fraction;
    let seen = 0;
    for (let level = 0; level < 256; level += 1) {
      seen += histogram[level];
      if (seen >= target) return level;
    }
    return 255;
  };

  const threshold = percentile(thresholdPercentile);
  const output = context.createImageData(width, height);
  for (let index = 0; index < gray.length; index += 1) {
    const value = gray[index] >= threshold ? 255 : 0;
    const offset = index * 4;
    output.data[offset] = value;
    output.data[offset + 1] = value;
    output.data[offset + 2] = value;
    output.data[offset + 3] = 255;
  }
  context.putImageData(output, 0, 0);

  const enhanced = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/png');
  });
  if (!enhanced) return null;

  return { blob: enhanced, width, height, region: clamped };
}

/**
 * Cut one gauge cell out at high magnification and binarize it after a
 * contrast stretch. A faint decimal point or minus sign can vanish at the
 * 88th-percentile threshold used for the whole display, but survives here
 * because the stretch is computed inside the cell only. `fraction` is the
 * cut applied to the stretched 0..1 range (0.65 reads a thin "-9.4", 0.75
 * reads the same value when the stroke is bolder).
 */
export async function enhanceCellCrop(
  blob: Blob,
  region: Box,
  fraction = 0.65,
): Promise<EnhancedCrop | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null;
  }

  const clamped: Box = {
    x0: clamp01(region.x0),
    y0: clamp01(region.y0),
    x1: clamp01(region.x1),
    y1: clamp01(region.y1),
  };
  const sx = Math.floor(clamped.x0 * bitmap.width);
  const sy = Math.floor(clamped.y0 * bitmap.height);
  const sw = Math.max(1, Math.ceil((clamped.x1 - clamped.x0) * bitmap.width));
  const sh = Math.max(1, Math.ceil((clamped.y1 - clamped.y0) * bitmap.height));

  const scale = Math.max(1, Math.min(6, 900 / sw));
  const width = Math.round(sw * scale);
  const height = Math.round(sh * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close?.();
    return null;
  }

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);
  bitmap.close?.();

  const source = context.getImageData(0, 0, width, height);
  const gray = new Float32Array(width * height);
  const histogram = new Array<number>(256).fill(0);
  for (let index = 0; index < gray.length; index += 1) {
    const offset = index * 4;
    const luminance =
      0.299 * source.data[offset] +
      0.587 * source.data[offset + 1] +
      0.114 * source.data[offset + 2];
    gray[index] = luminance;
    histogram[Math.round(luminance)] += 1;
  }

  const percentile = (frac: number): number => {
    const target = gray.length * frac;
    let seen = 0;
    for (let level = 0; level < 256; level += 1) {
      seen += histogram[level];
      if (seen >= target) return level;
    }
    return 255;
  };

  const lo = percentile(0.03);
  const hi = Math.max(lo + 1, percentile(0.995));
  const output = context.createImageData(width, height);
  for (let index = 0; index < gray.length; index += 1) {
    const stretched = (gray[index] - lo) / (hi - lo);
    const value = stretched >= fraction ? 255 : 0;
    const offset = index * 4;
    output.data[offset] = value;
    output.data[offset + 1] = value;
    output.data[offset + 2] = value;
    output.data[offset + 3] = 255;
  }
  context.putImageData(output, 0, 0);

  const enhanced = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/png');
  });
  if (!enhanced) return null;

  return { blob: enhanced, width, height, region: clamped };
}
