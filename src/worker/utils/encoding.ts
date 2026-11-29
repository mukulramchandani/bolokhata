const CHUNK_SIZE = 8192;

/**
 * Converts binary data into base64 safely in Cloudflare Workers without
 * spreading large buffers into Function.prototype.apply / String.fromCharCode.
 */
export function arrayBufferToBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    const chunk = bytes.subarray(offset, Math.min(offset + CHUNK_SIZE, bytes.length));
    binary += String.fromCharCode.apply(null, Array.from(chunk));
  }
  return btoa(binary);
}

/**
 * Strips codec parameters (e.g. "audio/webm;codecs=opus" -> "audio/webm")
 * required by Gemini inline_data.mime_type.
 */
export function sanitizeAudioMimeType(rawMime: string): string {
  const base = (rawMime || '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (!base) return 'audio/webm';
  if (base === 'audio/x-m4a') return 'audio/mp4';
  return base;
}

/**
 * Wraps raw signed 16-bit little-endian PCM (returned by Gemini TTS)
 * with a 44-byte RIFF/WAVE header so HTML5 <audio> can play it across browsers.
 */
export function pcm16ToWavBase64(
  pcmBase64: string,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16,
): string {
  const decoded = atob(pcmBase64);
  const pcmBytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) {
    pcmBytes[i] = decoded.charCodeAt(i);
  }

  const dataLength = pcmBytes.length;
  const wavBuffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(wavBuffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataLength, true);

  new Uint8Array(wavBuffer, 44).set(pcmBytes);
  return arrayBufferToBase64(wavBuffer);
}
