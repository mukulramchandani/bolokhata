// src/shared/ulid.ts
// Monotonic Crockford Base32 ULID generator (zero external dependencies)

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ULID_REGEX = /^[0-9A-HJKMNP-TV-Z]{26}$/;

let lastTimeMs = -1;
const lastRandomBytes = new Uint8Array(10);

function encodeTime(timeMs: number): string {
  let t = Math.floor(timeMs);
  let out = '';
  for (let i = 9; i >= 0; i--) {
    const mod = t % 32;
    out = CROCKFORD[mod] + out;
    t = Math.floor(t / 32);
  }
  return out;
}

function encodeRandom80(bytes: Uint8Array): string {
  // 80 bits -> 16 base32 characters (5 bits each)
  let out = '';
  let bitBuffer = 0;
  let bitsInBuffer = 0;

  for (let i = 0; i < 10; i++) {
    bitBuffer = (bitBuffer << 8) | (bytes[i] ?? 0);
    bitsInBuffer += 8;
    while (bitsInBuffer >= 5) {
      bitsInBuffer -= 5;
      const idx = (bitBuffer >> bitsInBuffer) & 0x1f;
      out += CROCKFORD[idx] ?? '0';
    }
  }
  return out;
}

function incrementBytes80(bytes: Uint8Array): boolean {
  for (let i = 9; i >= 0; i--) {
    const curr = bytes[i] ?? 0;
    if (curr < 255) {
      bytes[i] = curr + 1;
      return true;
    }
    bytes[i] = 0;
  }
  return false;
}

export function generateUlid(nowMs: number = Date.now()): string {
  const time = Math.max(0, Math.floor(nowMs));
  if (time === lastTimeMs) {
    const ok = incrementBytes80(lastRandomBytes);
    if (!ok) {
      // Extremely unlikely 80-bit overflow inside 1ms; reseed
      crypto.getRandomValues(lastRandomBytes);
    }
  } else {
    lastTimeMs = time;
    crypto.getRandomValues(lastRandomBytes);
  }
  return encodeTime(time) + encodeRandom80(lastRandomBytes);
}

export function isValidUlid(value: string): boolean {
  return ULID_REGEX.test(value);
}
