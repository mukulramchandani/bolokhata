// src/client/components/onboarding/TurnstileWidget.tsx
import React, { useEffect, useRef, useState } from 'react';
import { apiFetchJson } from '../../state/appStore';

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: 'light' | 'dark' | 'auto';
      size?: 'normal' | 'compact' | 'flexible';
      appearance?: 'always' | 'execute' | 'interaction-only';
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    }
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileScriptPromise: Promise<void> | null = null;
let cachedConfig: { turnstileSiteKey: string; appEnv: string } | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="challenges.cloudflare.com/turnstile/v0/api.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Turnstile load error')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Turnstile script failed to load'));
    document.head.appendChild(script);
  });
  return turnstileScriptPromise;
}

interface Props {
  onToken: (token: string | null) => void;
  resetSignal?: number;
}

export const TurnstileWidget: React.FC<Props> = ({ onToken, resetSignal = 0 }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [statusLabel, setStatusLabel] = useState<'LOADING' | 'READY' | 'ERROR'>('LOADING');

  useEffect(() => {
    let active = true;

    async function mountWidget() {
      try {
        if (!cachedConfig) {
          const res = await apiFetchJson<{ turnstileSiteKey: string; appEnv: string }>(
            '/api/auth/config'
          );
          cachedConfig = res.data;
        }
        const cfg = cachedConfig;
        const siteKey =
          (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_TURNSTILE_SITE_KEY ||
          cfg.turnstileSiteKey;

        await loadTurnstileScript();
        if (!active || !containerRef.current || !window.turnstile) return;

        if (widgetIdRef.current) {
          window.turnstile.remove(widgetIdRef.current);
          widgetIdRef.current = null;
        }

        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: 'light',
          size: 'flexible',
          appearance: 'interaction-only',
          callback: (token) => {
            if (active) {
              setStatusLabel('READY');
              onToken(token);
            }
          },
          'expired-callback': () => {
            if (active) onToken(null);
          },
          'error-callback': () => {
            if (active) {
              if (cfg.appEnv !== 'production') {
                onToken('dev-pass-turnstile-fallback');
              } else {
                setStatusLabel('ERROR');
                onToken(null);
              }
            }
          },
        });
        setStatusLabel('READY');
      } catch {
        if (!active) return;
        if (cachedConfig && cachedConfig.appEnv !== 'production') {
          onToken('dev-pass-offline-fallback');
        } else {
          setStatusLabel('ERROR');
        }
      }
    }

    void mountWidget();

    return () => {
      active = false;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = null;
      }
    };
  }, [onToken]);

  useEffect(() => {
    if (resetSignal > 0 && widgetIdRef.current && window.turnstile) {
      onToken(null);
      window.turnstile.reset(widgetIdRef.current);
    }
  }, [resetSignal, onToken]);

  return (
    <div className="space-y-1">
      <div ref={containerRef} className="min-h-[12px]" />
      {statusLabel === 'ERROR' && (
        <div className="text-[11px] font-semibold text-[#7F1D1D]">
          Security check load nahi hua — network check karein.
        </div>
      )}
    </div>
  );
};
