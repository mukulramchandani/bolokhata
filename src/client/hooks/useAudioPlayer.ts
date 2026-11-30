import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupportedLocale } from '../../shared/types';

const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export interface PlayReplyParams {
  audioBase64: string | null;
  mimeType: 'audio/mp3' | 'audio/wav' | null;
  fallbackText: string;
  locale: SupportedLocale;
}

export function useAudioPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(() => {
    if (typeof Audio !== 'undefined' && !audioRef.current) {
      audioRef.current = new Audio();
    }
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stopPlayback = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, []);

  const unlockAudio = useCallback(() => {
    try {
      if (!audioRef.current && typeof Audio !== 'undefined') {
        audioRef.current = new Audio();
      }
      if (audioRef.current) {
        audioRef.current.src = SILENT_WAV_DATA_URI;
        const p = audioRef.current.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {});
        }
      }
    } catch {
      // Ignore unlock errors on unsupported environments
    }
  }, []);

  const speakWithWebSpeech = useCallback(
    (text: string, locale: SupportedLocale): Promise<void> => {
      return new Promise((resolve) => {
        if (
          typeof window === 'undefined' ||
          !('speechSynthesis' in window) ||
          !text.trim()
        ) {
          setIsSpeaking(false);
          resolve();
          return;
        }

        try {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = locale;
          utterance.rate = 1.02;

          const voices = window.speechSynthesis.getVoices();
          const langPrefix = locale.split('-')[0].toLowerCase();
          const matchedVoice =
            voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ||
            voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix)) ||
            voices.find((v) => v.lang.toLowerCase().includes('in'));

          if (matchedVoice) {
            utterance.voice = matchedVoice;
          }

          setIsSpeaking(true);
          let hasStarted = false;
          const startWatchdog = window.setTimeout(() => {
            if (!hasStarted) {
              window.speechSynthesis.cancel();
              setIsSpeaking(false);
              resolve();
            }
          }, 1200);

          const safetyTimer = window.setTimeout(() => {
            window.clearTimeout(startWatchdog);
            setIsSpeaking(false);
            resolve();
          }, 8000);

          utterance.onstart = () => {
            hasStarted = true;
            window.clearTimeout(startWatchdog);
          };
          utterance.onend = () => {
            window.clearTimeout(startWatchdog);
            window.clearTimeout(safetyTimer);
            setIsSpeaking(false);
            resolve();
          };
          utterance.onerror = () => {
            window.clearTimeout(startWatchdog);
            window.clearTimeout(safetyTimer);
            setIsSpeaking(false);
            resolve();
          };

          window.speechSynthesis.speak(utterance);
        } catch {
          setIsSpeaking(false);
          resolve();
        }
      });
    },
    [],
  );

  const playReply = useCallback(
    async ({
      audioBase64,
      mimeType,
      fallbackText,
      locale,
    }: PlayReplyParams): Promise<void> => {
      stopPlayback();

      if (audioBase64 && mimeType && audioRef.current) {
        try {
          const el = audioRef.current;
          el.src = `data:${mimeType};base64,${audioBase64}`;
          setIsSpeaking(true);

          await new Promise<void>((resolve, reject) => {
            const onEnded = () => {
              cleanup();
              resolve();
            };
            const onError = () => {
              cleanup();
              reject(new Error('Audio element playback failed'));
            };
            const cleanup = () => {
              el.removeEventListener('ended', onEnded);
              el.removeEventListener('error', onError);
              setIsSpeaking(false);
            };
            el.addEventListener('ended', onEnded, { once: true });
            el.addEventListener('error', onError, { once: true });
            el.play().catch((err) => {
              cleanup();
              reject(err);
            });
          });
          return;
        } catch {
          // Seamless browser TTS fallback
        }
      }

      await speakWithWebSpeech(fallbackText, locale);
    },
    [speakWithWebSpeech, stopPlayback],
  );

  return {
    isSpeaking,
    unlockAudio,
    playReply,
    stopPlayback,
  };
}
