export interface DownscaledImage {
  blob: Blob;
  width: number;
  height: number;
  previewUrl: string;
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
