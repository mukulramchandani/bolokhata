// src/client/adapters/media/webCameraBridge.ts
// Client photo compressor (<300 KB WebP/JPEG) + Shop UPI Standee QR Decoder (BarcodeDetector + jsQR)

import jsQR from 'jsqr';
import type { ICameraBridge, ScannedUpiStandee } from '../interfaces';

export async function compressShopPhotoUnder300KB(
  file: File | Blob
): Promise<{ blob: Blob; mimeType: string }> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 1440;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Canvas 2D unavailable');
  }

  // Slight contrast boost (+8%) sharpens faint blue ballpoint ink on lined kaccha paper
  ctx.filter = 'contrast(1.08)';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const tryEncode = (type: string, quality: number) =>
    new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), type, quality));

  for (const mimeType of ['image/webp', 'image/jpeg']) {
    for (const quality of [0.78, 0.66, 0.54]) {
      const encoded = await tryEncode(mimeType, quality);
      if (encoded && encoded.size > 0 && encoded.size <= 295_000) {
        return { blob: encoded, mimeType };
      }
    }
  }

  const fallback = await tryEncode('image/jpeg', 0.45);
  if (!fallback) throw new Error('Image compression failed');
  return { blob: fallback, mimeType: 'image/jpeg' };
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
