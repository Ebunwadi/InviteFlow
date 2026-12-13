/**
 * Invitation images are embedded in versioned design JSON. Accept normal
 * camera photos but resize/encode them before storing so guest pages are fast.
 * This deliberately avoids storing multi-megabyte EXIF/GPS camera originals.
 */
export const MAX_SOURCE_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_STORED_IMAGE_BYTES = 350_000;

const SUPPORTED = new Set(['image/jpeg', 'image/png', 'image/webp']);

async function asDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read compressed image'));
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.readAsDataURL(blob);
  });
}

async function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));
  if (!blob) throw new Error('Unable to compress this image');
  return blob;
}

export async function compressInvitationImage(file: File): Promise<string> {
  if (!SUPPORTED.has(file.type)) {
    throw new Error('Choose a PNG, JPEG or WebP image.');
  }
  if (!file.size || file.size > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error('Choose an image no larger than 10 MB.');
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This image could not be opened. Try a PNG or JPEG.');
  }

  try {
    if (!bitmap.width || !bitmap.height) throw new Error('Invalid image dimensions');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image compression is unavailable in this browser');
    const longEdge = Math.max(bitmap.width, bitmap.height);

    // WebP preserves transparent PNG backgrounds and compresses far more
    // efficiently than a giant base64 PNG. If WebP export is unsupported,
    // use JPEG; Safari/Chrome/Edge support WebP in current releases.
    for (const maxEdge of [1600, 1300, 1050, 850, 650, 480]) {
      const scale = Math.min(1, maxEdge / longEdge);
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.86, 0.74, 0.61, 0.48, 0.36]) {
        let blob = await encode(canvas, 'image/webp', quality);
        if (blob.type !== 'image/webp') {
          blob = await encode(canvas, 'image/jpeg', quality);
        }
        if (blob.size > 0 && blob.size <= MAX_STORED_IMAGE_BYTES &&
            SUPPORTED.has(blob.type)) {
          const dataUrl = await asDataUrl(blob);
          if (!/^data:image\/(webp|jpeg|png);base64,/.test(dataUrl)) {
            throw new Error('Unexpected encoded image format');
          }
          return dataUrl;
        }
      }
    }
    throw new Error('This photo could not be compressed enough; crop it or try another image.');
  } finally {
    bitmap.close();
  }
}
