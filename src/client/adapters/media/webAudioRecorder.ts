// src/client/adapters/media/webAudioRecorder.ts
// Cross-browser MediaRecorder + RMS dB ring + SNR estimator + 1.8s silence gate + TTS player

import type { TtsResponsePayload } from '@shared/contracts';
import type { IAudioRecorder, RecordedAudioClip } from '../interfaces';
import { getSharedAudioContext, unlockSharedAudioContextSync } from './earconsAndHaptics';

const PREFERRED_AUDIO_MIMES = [
  'audio/webm;codecs=opus',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

export function negotiateVoiceMimeType(): string {
  for (const mime of PREFERRED_AUDIO_MIMES) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export function computeRmsDecibels(timeDomainFloat32: Float32Array): number {
  if (timeDomainFloat32.length === 0) return -70;
  let sumSquares = 0;
  for (let i = 0; i < timeDomainFloat32.length; i++) {
    const v = timeDomainFloat32[i] ?? 0;
    sumSquares += v * v;
  }
  const rms = Math.sqrt(sumSquares / timeDomainFloat32.length);
  return Math.max(-70, 20 * Math.log10(Math.max(rms, 1e-4)));
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export class WebMediaRecorderAdapter implements IAudioRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private mediaStream: MediaStream | null = null;
  private chunks: BlobPart[] = [];
  private startedAtMs = 0;
  private rafId: number | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private noiseSamples: number[] = [];
  private allRmsSamples: number[] = [];
  private speechPeakDb = -70;
  private speechDetected = false;
  private silenceStartMs: number | null = null;
  private autoStopFired = false;
  private activeTtsSource: AudioBufferSourceNode | null = null;
  private activeTtsResolve: (() => void) | null = null;

  unlockAudioSync(): void {
    unlockSharedAudioContextSync();
  }

  async startRecording(callbacks: {
    onRmsTick: (rmsDb: number, speechDetected: boolean, silenceElapsedMs: number) => void;
    onAutoStop: () => void;
  }): Promise<void> {
    const audioCtx = unlockSharedAudioContextSync();

    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });

    const mimeType = negotiateVoiceMimeType();
    this.chunks = [];
    this.noiseSamples = [];
    this.allRmsSamples = [];
    this.speechPeakDb = -70;
    this.speechDetected = false;
    this.silenceStartMs = null;
    this.autoStopFired = false;
    this.startedAtMs = Date.now();

    const options: MediaRecorderOptions = { audioBitsPerSecond: 16_000 };
    if (mimeType) options.mimeType = mimeType;

    this.mediaRecorder = new MediaRecorder(this.mediaStream, options);
    this.mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };
    this.mediaRecorder.start(200);

    // Live RMS dB analyser + 1,800ms post-speech silence auto-stop
    this.sourceNode = audioCtx.createMediaStreamSource(this.mediaStream);
    this.analyserNode = audioCtx.createAnalyser();
    this.analyserNode.fftSize = 512;
    this.sourceNode.connect(this.analyserNode);

    const buf = new Float32Array(this.analyserNode.fftSize);
    const tick = () => {
      if (!this.analyserNode || !this.mediaRecorder || this.mediaRecorder.state !== 'recording') {
        return;
      }
      this.analyserNode.getFloatTimeDomainData(buf);
      const db = computeRmsDecibels(buf);
      const elapsed = Date.now() - this.startedAtMs;

      if (this.allRmsSamples.length < 300) {
        this.allRmsSamples.push(db);
      }
      if (elapsed <= 320) {
        this.noiseSamples.push(db);
      }

      const noiseFloor =
        this.noiseSamples.length > 0
          ? Math.min(...this.noiseSamples)
          : -52;
      const speechThresh = Math.min(-18, noiseFloor + 9);

      if (db > speechThresh) {
        this.speechDetected = true;
        this.speechPeakDb = Math.max(this.speechPeakDb, db);
        this.silenceStartMs = null;
      } else if (this.speechDetected) {
        if (this.silenceStartMs === null) {
          this.silenceStartMs = Date.now();
        }
      }

      const silenceElapsed = this.silenceStartMs ? Date.now() - this.silenceStartMs : 0;
      callbacks.onRmsTick(db, this.speechDetected, silenceElapsed);

      if (
        this.speechDetected &&
        silenceElapsed >= 1800 &&
        elapsed >= 900 &&
        !this.autoStopFired
      ) {
        this.autoStopFired = true;
        callbacks.onAutoStop();
        return;
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private cleanupStream(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    try {
      this.sourceNode?.disconnect();
      this.analyserNode?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    this.sourceNode = null;
    this.analyserNode = null;

    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }
  }

  async stopRecording(): Promise<RecordedAudioClip> {
    const durationMs = Math.max(0, Date.now() - this.startedAtMs);
    let noiseFloor = -50;
    if (this.allRmsSamples.length > 0) {
      // Use the 20th-percentile quietest frames so immediate speech at <320ms doesn't inflate noise floor
      const sorted = [...this.allRmsSamples].sort((a, b) => a - b);
      const p20Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.2));
      noiseFloor = sorted[p20Idx] ?? -50;
    } else if (this.noiseSamples.length > 0) {
      noiseFloor = this.noiseSamples.reduce((a, b) => a + b, 0) / this.noiseSamples.length;
    }
    const snrDb = Math.max(-10, Math.min(45, this.speechPeakDb - noiseFloor));

    const recorder = this.mediaRecorder;
    if (!recorder || recorder.state === 'inactive') {
      this.cleanupStream();
      return {
        blob: new Blob([], { type: 'audio/webm' }),
        mimeType: 'audio/webm',
        durationMs,
        snrDb,
        discardedAsShortTap: true,
      };
    }

    const blob = await new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        resolve(new Blob(this.chunks, { type: mime }));
      };
      recorder.stop();
    });

    this.cleanupStream();
    this.mediaRecorder = null;

    return {
      blob,
      mimeType: blob.type || 'audio/webm',
      durationMs,
      snrDb,
      discardedAsShortTap: durationMs < 400,
    };
  }

  async cancelRecording(): Promise<void> {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    }
    this.cleanupStream();
    this.mediaRecorder = null;
    this.chunks = [];
  }

  stopTtsPlayback(): void {
    if (this.activeTtsSource) {
      try {
        this.activeTtsSource.onended = null;
        this.activeTtsSource.stop();
        this.activeTtsSource.disconnect();
      } catch {
        // ignore stop errors on already-ended source
      }
      this.activeTtsSource = null;
    }
    if (this.activeTtsResolve) {
      const done = this.activeTtsResolve;
      this.activeTtsResolve = null;
      done();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore speechSynthesis cancel errors
      }
    }
  }

  async playTtsPayload(tts: TtsResponsePayload): Promise<'BUFFER' | 'WEBSPEECH' | 'SUPPRESSED'> {
    if (tts.mode === 'SUPPRESSED_OFFLINE_REPLAY') {
      return 'SUPPRESSED';
    }
    this.stopTtsPlayback();

    if (tts.mode === 'INLINE_AUDIO_B64' && tts.audioBase64) {
      try {
        const ctx = getSharedAudioContext() ?? unlockSharedAudioContextSync();
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        const arrayBuf = base64ToArrayBuffer(tts.audioBase64);
        const decoded = await ctx.decodeAudioData(arrayBuf);
        await new Promise<void>((resolve) => {
          const src = ctx.createBufferSource();
          this.activeTtsSource = src;
          this.activeTtsResolve = resolve;
          src.buffer = decoded;
          src.connect(ctx.destination);
          src.onended = () => {
            if (this.activeTtsSource === src) this.activeTtsSource = null;
            if (this.activeTtsResolve === resolve) this.activeTtsResolve = null;
            resolve();
          };
          src.start(0);
        });
        return 'BUFFER';
      } catch {
        this.activeTtsSource = null;
        this.activeTtsResolve = null;
        // Fallback to WebSpeech below if browser decode fails
      }
    }

    // Tier 3: Client speechSynthesis fallback
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        await new Promise<void>((resolve) => {
          this.activeTtsResolve = resolve;
          const finish = () => {
            if (this.activeTtsResolve === resolve) this.activeTtsResolve = null;
            resolve();
          };
          const utter = new SpeechSynthesisUtterance(tts.spokenText);
          utter.lang = tts.locale;
          utter.rate = 1.02;
          utter.onend = finish;
          utter.onerror = finish;
          window.speechSynthesis.speak(utter);
          setTimeout(finish, 4500);
        });
      } catch {
        this.activeTtsResolve = null;
        // Ignore TTS failure silently
      }
    }
    return 'WEBSPEECH';
  }
}
