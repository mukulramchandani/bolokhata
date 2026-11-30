import { useCallback, useEffect, useRef, useState } from 'react';

export interface RecordedClip {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  peakDb: number;
  browserTranscript?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface UseVoiceRecorderOptions {
  onClipReady: (clip: RecordedClip) => void;
  onSilentOrShort: () => void;
  onError: (message: string) => void;
}

const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

const MAX_DURATION_MS = 18_000;
const MIN_DURATION_MS = 400;
const SILENCE_AUTO_STOP_MS = 1800;
const SPEECH_START_DB = -38;
const SPEECH_SILENCE_DB = -44;
const SILENT_PEAK_THRESHOLD_DB = -54;

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const candidate of MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return '';
}

export function useVoiceRecorder(options: UseVoiceRecorderOptions) {
  const { onClipReady, onSilentOrShort, onError } = options;

  const [isRecording, setIsRecording] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const maxTimerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number>(0);
  const speechStartedRef = useRef<boolean>(false);
  const silenceSinceRef = useRef<number | null>(null);
  const peakDbRef = useRef<number>(-60);
  const cancelledRef = useRef<boolean>(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const transcriptRef = useRef<string>('');

  const cleanupMedia = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore speech recognition stop errors
      }
      recognitionRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (maxTimerRef.current !== null) {
      window.clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    recorderRef.current = null;
    setAudioLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      cleanupMedia();
    };
  }, [cleanupMedia]);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupMedia();
        setIsRecording(false);
      }
      return;
    }
    cleanupMedia();
    setIsRecording(false);
  }, [cleanupMedia]);

  const stopRecording = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        window.setTimeout(() => {
          if (rec.state !== 'inactive') {
            try {
              rec.stop();
            } catch {
              cleanupMedia();
              setIsRecording(false);
            }
          }
        }, 120);
        return;
      }
      try {
        rec.stop();
      } catch {
        cleanupMedia();
        setIsRecording(false);
      }
    }
  }, [cleanupMedia]);

  const startRecording = useCallback(async () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      onError(
        'Microphone recording is unavailable in this browser context. Please use HTTPS or localhost.',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      streamRef.current = stream;
      cancelledRef.current = false;
      chunksRef.current = [];
      startedAtRef.current = performance.now();
      speechStartedRef.current = false;
      silenceSinceRef.current = null;
      peakDbRef.current = -60;
      transcriptRef.current = '';

      try {
        const win = window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        };
        const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
        if (SpeechRec) {
          const rec = new SpeechRec();
          rec.lang = 'en-IN';
          rec.continuous = true;
          rec.interimResults = true;
          rec.onresult = (ev) => {
            const chunks: string[] = [];
            for (let i = 0; i < ev.results.length; i++) {
              const alt = ev.results[i]?.[0];
              if (alt?.transcript) chunks.push(alt.transcript);
            }
            transcriptRef.current = chunks.join(' ').trim();
          };
          rec.onerror = () => {};
          rec.start();
          recognitionRef.current = rec;
        }
      } catch {
        recognitionRef.current = null;
      }

      const chosenMime = pickSupportedMimeType();
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const durationMs = Math.round(performance.now() - startedAtRef.current);
        const peakDb = peakDbRef.current;
        const capturedTranscript = transcriptRef.current.trim() || undefined;
        const finalMime = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });

        cleanupMedia();
        setIsRecording(false);

        if (cancelledRef.current) {
          return;
        }

        if (
          durationMs < MIN_DURATION_MS ||
          blob.size < 100 ||
          peakDb < SILENT_PEAK_THRESHOLD_DB
        ) {
          onSilentOrShort();
          return;
        }

        onClipReady({
          blob,
          mimeType: finalMime,
          durationMs,
          peakDb,
          browserTranscript: capturedTranscript,
        });
      };

      // Attach Web Audio AnalyserNode for RMS ring + silence auto-stop
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;

      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);

        const timeData = new Uint8Array(analyser.fftSize);

        const monitorLevel = () => {
          if (!recorderRef.current || recorderRef.current.state !== 'recording') {
            return;
          }
          analyser.getByteTimeDomainData(timeData);
          let sumSq = 0;
          for (let i = 0; i < timeData.length; i++) {
            const norm = (timeData[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / timeData.length);
          const db = rms > 0 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
          if (db > peakDbRef.current) {
            peakDbRef.current = db;
          }

          // Map [-52, -10] dB cleanly to 0..1 UI scale
          const level = Math.max(0, Math.min(1, (db + 52) / 42));
          setAudioLevel(level);

          const now = performance.now();
          if (db > SPEECH_START_DB) {
            speechStartedRef.current = true;
            silenceSinceRef.current = null;
          } else if (speechStartedRef.current && db < SPEECH_SILENCE_DB) {
            if (silenceSinceRef.current === null) {
              silenceSinceRef.current = now;
            } else if (now - silenceSinceRef.current >= SILENCE_AUTO_STOP_MS) {
              stopRecording();
              return;
            }
          } else if (db >= SPEECH_SILENCE_DB) {
            silenceSinceRef.current = null;
          }

          rafRef.current = requestAnimationFrame(monitorLevel);
        };

        rafRef.current = requestAnimationFrame(monitorLevel);
      }

      maxTimerRef.current = window.setTimeout(() => {
        stopRecording();
      }, MAX_DURATION_MS);

      recorder.start(200);
      setIsRecording(true);
    } catch (err) {
      cleanupMedia();
      setIsRecording(false);
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow mic access or use Judge Demo Presets below.'
          : 'Could not access microphone. Please check mic permissions.';
      onError(msg);
    }
  }, [cleanupMedia, onClipReady, onError, onSilentOrShort, stopRecording]);

  return {
    isRecording,
    audioLevel,
    startRecording,
    stopRecording,
    cancelRecording,
  };
}
