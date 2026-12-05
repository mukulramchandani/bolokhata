// src/client/adapters/media/earconsAndHaptics.ts
// Web Audio oscillator chimes & navigator.vibrate choreography (Section 8.3)

let sharedAudioCtx: AudioContext | null = null;

export function unlockSharedAudioContextSync(): AudioContext {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume();
  }
  // 1-frame silent buffer permanently unlocks WebKit/Safari audio output inside pointerdown
  const silentBuf = sharedAudioCtx.createBuffer(1, 1, 22050);
  const src = sharedAudioCtx.createBufferSource();
  src.buffer = silentBuf;
  src.connect(sharedAudioCtx.destination);
  src.start(0);
  return sharedAudioCtx;
}

export function getSharedAudioContext(): AudioContext | null {
  return sharedAudioCtx;
}

function playTone(
  freqStart: number,
  freqEnd: number | null,
  durationMs: number,
  gainPeak: number = 0.08,
  delayMs: number = 0
): void {
  try {
    const ctx = sharedAudioCtx ?? unlockSharedAudioContextSync();
    const startAt = ctx.currentTime + delayMs / 1000;
    const stopAt = startAt + durationMs / 1000;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqStart, startAt);
    if (freqEnd !== null) {
      osc.frequency.linearRampToValueAtTime(freqEnd, stopAt);
    }

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(gainPeak, startAt + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startAt);
    osc.stop(stopAt + 0.01);
  } catch {
    // Silent no-op if audio blocked
  }
}

function pulseVibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Safe fallback on iOS Safari
  }
}

export const Earcons = {
  listening(): void {
    playTone(440, 587, 55, 0.09);
    pulseVibrate(25);
  },
  thinking(): void {
    playTone(320, null, 25, 0.05);
    pulseVibrate(15);
  },
  committed(): void {
    playTone(523.25, null, 90, 0.07, 0);
    playTone(659.25, null, 90, 0.07, 25);
    pulseVibrate([30, 40, 50]);
  },
  clarification(): void {
    playTone(493.88, null, 70, 0.08, 0);
    playTone(554.37, null, 85, 0.08, 85);
    pulseVibrate([40, 60, 40]);
  },
  undoTapped(): void {
    playTone(520, 310, 90, 0.07);
    pulseVibrate(60);
  },
  verifyStaging(): void {
    playTone(660, null, 80, 0.08, 0);
    playTone(520, null, 100, 0.08, 110);
    pulseVibrate([60, 50, 80]);
  },
  offlineQueued(): void {
    playTone(280, 240, 60, 0.08);
    pulseVibrate([25, 35, 25]);
  },
};
