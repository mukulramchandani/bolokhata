// src/client/adapters/media/webCameraBridge.ts
// Client photo compressor (<300 KB WebP/JPEG) + Shop UPI Standee QR Decoder (BarcodeDetector + jsQR)

import jsQR from 'jsqr';
import type { ICameraBridge, ScannedUpiStandee } from '../interfaces';

function readFileAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read selected image data.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => {
      if ((el.naturalWidth || el.width) > 0 && (el.naturalHeight || el.height) > 0) {
        resolve(el);
      } else {
        reject(new Error('Decoded image has zero dimensions.'));
      }
    };
    el.onerror = () => reject(new Error('Could not decode selected image file.'));
    el.src = src;
  });
}

async function loadDrawableImage(
  file: File | Blob
): Promise<{ source: ImageBitmap | HTMLImageElement; width: number; height: number; cleanup: () => void }> {
  try {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => bitmap.close(),
    };
  } catch {
    const objUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(objUrl);
      return {
        source: img,
        width: img.naturalWidth || img.width || 1080,
        height: img.naturalHeight || img.height || 1440,
        cleanup: () => URL.revokeObjectURL(objUrl),
      };
    } catch {
      URL.revokeObjectURL(objUrl);
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const img = await loadImageElement(dataUrl);
        return {
          source: img,
          width: img.naturalWidth || img.width || 1080,
          height: img.naturalHeight || img.height || 1440,
          cleanup: () => undefined,
        };
      } catch {
        throw new Error(
          'Photo decode nahi ho paya (format issue). Camera se photo khichein ya JPEG/PNG photo chunein.'
        );
      }
    }
  }
}

export async function compressShopPhotoUnder300KB(
  file: File | Blob
): Promise<{ blob: Blob; mimeType: string }> {
  const loaded = await loadDrawableImage(file);
  const tryEncode = (canvas: HTMLCanvasElement, type: string, quality: number) =>
    new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), type, quality));

  try {
    let lastFallback: Blob | null = null;
    for (const maxDim of [1440, 1080, 820, 640]) {
      const scale = Math.min(1, maxDim / Math.max(loaded.width, loaded.height));
      const width = Math.max(1, Math.round(loaded.width * scale));
      const height = Math.max(1, Math.round(loaded.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D unavailable');

        // Slight contrast boost (+8%) sharpens faint blue ballpoint ink on lined kaccha paper
        try {
          ctx.filter = 'contrast(1.08)';
        } catch {
          // Older WebKit may ignore canvas filter
        }
        ctx.drawImage(loaded.source, 0, 0, width, height);

        for (const mimeType of ['image/webp', 'image/jpeg']) {
          for (const quality of [0.78, 0.62, 0.45]) {
            const encoded = await tryEncode(canvas, mimeType, quality);
            if (!encoded || encoded.size === 0) continue;
            // iOS WebKit silently returns image/png for unsupported image/webp canvas encoding; skip mismatched MIME
            if (encoded.type && encoded.type !== mimeType) continue;
            if (encoded.size <= 295_000) {
              return { blob: encoded, mimeType };
            }
            lastFallback = encoded;
          }
        }
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    }

    if (lastFallback && lastFallback.size <= 350_000) {
      return { blob: lastFallback, mimeType: lastFallback.type || 'image/jpeg' };
    }
    throw new Error('Photo compress nahi ho paya (<300KB). Koi aur photo chunein.');
  } finally {
    loaded.cleanup();
  }
}

export function parseUpiPayUri(rawText: string): ScannedUpiStandee | null {
  const trimmed = rawText.trim();
  if (!trimmed.toLowerCase().startsWith('upi://pay')) return null;
  try {
    const queryIndex = trimmed.indexOf('?');
    if (queryIndex === -1) return null;
    const params = new URLSearchParams(trimmed.slice(queryIndex + 1));
    const pa = params.get('pa')?.trim();
    if (!pa || !pa.includes('@')) return null;
    const pn = params.get('pn')?.trim() || 'Shop UPI';
    return {
      upiVpa: pa,
      payeeName: pn,
      rawUri: trimmed,
    };
  } catch {
    return null;
  }
}

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
  }
}

export class WebCameraCanvasAdapter implements ICameraBridge {
  async compressShopPhotoUnder300KB(file: File | Blob): Promise<{ blob: Blob; mimeType: string }> {
    return compressShopPhotoUnder300KB(file);
  }

  async scanUpiStandeeFromImage(file: File | Blob): Promise<ScannedUpiStandee | null> {
    const bitmap = await createImageBitmap(file);
    try {
      if (typeof window !== 'undefined' && window.BarcodeDetector) {
        try {
          const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
          const results = await detector.detect(bitmap);
          for (const r of results) {
            if (r.rawValue) {
              const parsed = parseUpiPayUri(r.rawValue);
              if (parsed) return parsed;
            }
          }
        } catch {
          // Fall back to jsQR below
        }
      }

      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const qr = jsQR(imgData.data, w, h);
      if (qr?.data) {
        return parseUpiPayUri(qr.data);
      }
      return null;
    } finally {
      bitmap.close();
    }
  }

  async scanUpiStandeeFromVideoElement(video: HTMLVideoElement): Promise<ScannedUpiStandee | null> {
    if (video.readyState < 2 || video.videoWidth === 0) return null;
    if (typeof window !== 'undefined' && window.BarcodeDetector) {
      try {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const results = await detector.detect(video);
        for (const r of results) {
          if (r.rawValue) {
            const parsed = parseUpiPayUri(r.rawValue);
            if (parsed) return parsed;
          }
        }
      } catch {
        // Fallback to jsQR
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const qr = jsQR(imgData.data, canvas.width, canvas.height);
    return qr?.data ? parseUpiPayUri(qr.data) : null;
  }
}
