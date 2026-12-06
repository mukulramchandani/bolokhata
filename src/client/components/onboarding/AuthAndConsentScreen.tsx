// src/client/components/onboarding/AuthAndConsentScreen.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Download,
  Languages,
  MessageSquare,
  Mic,
  Phone,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import {
  DPDP_LOCALIZED_NOTICES,
  DPDP_NOTICE_VERSION,
  getCanonicalDpdpNoticeString,
  type SupportedLocale,
} from '@shared/contracts';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap } from '../../state/appStore';
import { usePlatform } from '../../adapters/PlatformProvider';
import { BoloKhataLogo } from '../layout/BoloKhataLogo';
import { TurnstileWidget } from './TurnstileWidget';

const LANGUAGE_TILES: Array<{ locale: SupportedLocale; nativeName: string; subLabel: string }> = [
  { locale: 'hi-IN', nativeName: 'हिंदी / Hinglish', subLabel: 'Active • Auto-Mix' },
  { locale: 'en-IN', nativeName: 'English', subLabel: 'Indian Accent' },
  { locale: 'kn-IN', nativeName: 'ಕನ್ನಡ', subLabel: 'Kannada' },
  { locale: 'ta-IN', nativeName: 'தமிழ்', subLabel: 'Tamil' },
  { locale: 'mr-IN', nativeName: 'मराठी', subLabel: 'Marathi' },
  { locale: 'gu-IN', nativeName: 'ગુજરાતી', subLabel: 'Gujarati' },
];

async function sha256HexBrowser(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const AuthAndConsentScreen: React.FC = () => {
  const { localStore, syncCoordinator } = usePlatform();
  const [selectedLocale, setSelectedLocale] = useState<SupportedLocale>('hi-IN');
  const [authMode, setAuthMode] = useState<'CHOICE' | 'OTP_PHONE' | 'OTP_CODE'>('CHOICE');
  const [showDpdpDetails, setShowDpdpDetails] = useState(false);
  const [phoneDigits, setPhoneDigits] = useState('');
  const [channel, setChannel] = useState<'WHATSAPP' | 'SMS_DLT'>('WHATSAPP');
  const [otpCode, setOtpCode] = useState('');
  const [devPreviewOtp, setDevPreviewOtp] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const notice = DPDP_LOCALIZED_NOTICES[selectedLocale];

  const handleTurnstileToken = useCallback((token: string | null) => {
    setTurnstileToken(token);
  }, []);

  const submitDpdpConsent = async (locale: SupportedLocale) => {
    const hash = await sha256HexBrowser(getCanonicalDpdpNoticeString(locale));
    await apiFetchJson('/api/onboarding/consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        noticeVersion: DPDP_NOTICE_VERSION,
        noticeLocale: locale,
        noticeTextSha256: hash,
        micEphemeralConsented: true,
        cameraOcrConsented: true,
        dataRightsAcknowledged: true,
      }),
    });
  };

  const handleGuestStart = async () => {
    if (!turnstileToken) {
      setErrorMsg('Security check complete hone ka intezaar karein...');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiFetchJson('/api/auth/guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          turnstileToken,
          preferredLocale: selectedLocale,
        }),
      });
      await submitDpdpConsent(selectedLocale);
      await syncCoordinator.requestPersistentStorageIfSupported();
      await fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d));
    } catch (err) {
      setTurnstileReset((n) => n + 1);
      setErrorMsg(err instanceof Error ? err.message : 'Shuru karne mein samasya aayi');
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async () => {
    const clean = phoneDigits.replace(/\D/g, '');
    if (clean.length !== 10 || !/^[6-9]\d{9}$/.test(clean)) {
      setErrorMsg('Sahi 10-digit Indian mobile number daalein');
      return;
    }
    if (!turnstileToken) {
      setErrorMsg('Security check complete hone ka intezaar karein...');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetchJson<{ devPreviewOtp?: string }>('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneE164: `+91${clean}`,
          channel,
          turnstileToken,
        }),
      });
      setDevPreviewOtp(res.data.devPreviewOtp ?? null);
      setAuthMode('OTP_CODE');
    } catch (err) {
      setTurnstileReset((n) => n + 1);
      setErrorMsg(err instanceof Error ? err.message : 'OTP bhejne mein samasya');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (codeOverride?: string) => {
    const cleanPhone = phoneDigits.replace(/\D/g, '');
    const code = (codeOverride ?? otpCode).replace(/\D/g, '').slice(0, 4);
    if (code.length !== 4) {
      setErrorMsg('4-digit OTP daalein');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiFetchJson('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneE164: `+91${cleanPhone}`,
          otpCode: code,
        }),
      });
      await submitDpdpConsent(selectedLocale);
      await syncCoordinator.requestPersistentStorageIfSupported();
      await fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d));
      appStore.showToast('EMERALD', 'Dukaan account surakshit jud gaya!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'OTP verify nahi ho paya');
    } finally {
      setBusy(false);
    }
  };

  // Android Chrome WebOTP auto-fill listener
  useEffect(() => {
    if (authMode !== 'OTP_CODE' || channel !== 'SMS_DLT') return;
    const credApi = navigator.credentials as unknown as {
      get?: (opts: {
        otp: { transport: string[] };
        signal: AbortSignal;
      }) => Promise<{ code?: string } | null>;
    };
    if (!credApi?.get || !('OTPCredential' in window)) return;
    const ac = new AbortController();
    credApi
      .get({ otp: { transport: ['sms'] }, signal: ac.signal })
      .then((cred) => {
        if (cred?.code && /^\d{4}$/.test(cred.code)) {
          setOtpCode(cred.code);
          void handleVerifyOtp(cred.code);
        }
      })
      .catch(() => undefined);
    return () => ac.abort();
  }, [authMode, channel]);

  return (
    <div className="min-h-[100dvh] w-full overflow-x-clip bg-[#F2F5FA] text-[#0F172A]">
      <div className="max-w-md w-full mx-auto min-h-[100dvh] overflow-x-clip ambient-mesh-emerald flex flex-col justify-between px-4 pt-[calc(env(safe-area-inset-top,0px)+14px)] pb-[max(env(safe-area-inset-bottom,0px),16px)] pl-[max(env(safe-area-inset-left,0px),16px)] pr-[max(env(safe-area-inset-right,0px),16px)] gap-4">
        {/* Top Floating Pill Header */}
        <header className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full obsidian-glass text-[#F8FAFC] border border-white/15">
            <BoloKhataLogo size={22} />
            <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#00F5A0]">
              Voice-AI Ready
            </span>
          </div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-[#DCE4F0] shadow-xs">
            <span className="w-2 h-2 rounded-full bg-[#10B981]" />
            <span className="font-mono-telemetry text-[11px] font-bold text-[#475569]">
              PWA v1.1
            </span>
          </div>
        </header>

        {/* Centerpiece Logo, Headline & Language Bento */}
        <main className="flex flex-col items-center gap-4 my-auto">
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="w-24 h-24 rounded-full bg-white border border-[#DCE4F0] flex items-center justify-center shadow-card"
          >
            <BoloKhataLogo size={76} />
          </motion.div>

          <div className="text-center space-y-1.5 px-1">
            <h1 className="font-display text-[30px] leading-[1.15] font-bold tracking-[-0.025em] text-[#0F172A]">
              Bolke Poori Dukaan Chalaayein
            </h1>
            <p className="text-[14px] font-medium text-[#475569] leading-[20px]">
              Zero forms. Zero typing. Speak naturally in Hinglish or your local language.
            </p>
          </div>

          {/* 2x3 Tactile Frosted Language Bento Grid */}
          <section className="w-full space-y-2">
            <div className="grid grid-cols-2 gap-2">
              {LANGUAGE_TILES.map((t) => {
                const active = selectedLocale === t.locale;
                return (
                  <button
                    key={t.locale}
                    type="button"
                    onClick={() => setSelectedLocale(t.locale)}
                    className={`frosted-alabaster rounded-[20px] px-3 py-2.5 flex items-center justify-between gap-2 text-left transition-all active:scale-[0.98] cursor-pointer ${
                      active
                        ? 'border-2 border-[#047857] shadow-md'
                        : 'border border-[#DCE4F0] hover:bg-[#E8EEF7]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-[#0F172A] truncate">
                        {t.nativeName}
                      </p>
                      <p
                        className={`font-mono-telemetry text-[11px] font-bold truncate ${
                          active ? 'text-[#047857]' : 'text-[#5C6B80]'
                        }`}
                      >
                        {active ? 'Active • Ready' : t.subLabel}
                      </p>
                    </div>
                    {active ? (
                      <div className="flex items-center gap-0.5 h-4 shrink-0">
                        <span className="w-1 h-2 bg-[#047857] rounded-full wave-bar" />
                        <span
                          className="w-1 h-4 bg-[#059669] rounded-full wave-bar"
                          style={{ animationDelay: '0.15s' }}
                        />
                        <span
                          className="w-1 h-3 bg-[#047857] rounded-full wave-bar"
                          style={{ animationDelay: '0.3s' }}
                        />
                      </div>
                    ) : (
                      <Languages className="w-4 h-4 text-[#5C6B80] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
            <p className="text-[12px] font-bold tracking-[0.04em] text-center text-[#475569]">
              Speak any language mix — AI auto-detects
            </p>
          </section>

          {/* Compact 3-pill Privacy & Tax-Comfort Shield */}
          <section className="w-full space-y-2">
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowDpdpDetails((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-[#DCE4F0] text-[11px] font-bold text-[#0F172A] cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5 text-[#047857]" />
                <span>Ephemeral Mic Only</span>
              </button>
              <button
                type="button"
                onClick={() => setShowDpdpDetails((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-[#DCE4F0] text-[11px] font-bold text-[#0F172A] cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#047857]" />
                <span>Zero GST/Bank Needed</span>
              </button>
              <button
                type="button"
                onClick={() => setShowDpdpDetails((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-[#DCE4F0] text-[11px] font-bold text-[#0F172A] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#047857]" />
                <span>1-Tap Data Control</span>
                <ChevronDown
                  className={`w-3 h-3 text-[#475569] transition-transform ${
                    showDpdpDetails ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            <AnimatePresence>
              {showDpdpDetails && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="frosted-alabaster rounded-[20px] p-3.5 border border-[#047857]/30 space-y-2 text-left">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#064E3B]">{notice.title}</span>
                      <button
                        type="button"
                        onClick={() => setShowDpdpDetails(false)}
                        className="p-0.5 text-[#475569]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <ul className="space-y-1.5 text-xs text-[#475569]">
                      {notice.bullets.map((b, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#047857] shrink-0 mt-0.5" />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </section>

          {errorMsg && (
            <div className="w-full p-3 rounded-[16px] bg-[#FFE4E6] text-[#881337] text-xs font-bold border border-[#F43F5E]/40">
              {errorMsg}
            </div>
          )}

          <TurnstileWidget onToken={handleTurnstileToken} resetSignal={turnstileReset} />
        </main>

        {/* Bottom Thumb Stack */}
        <footer className="flex flex-col gap-2.5 pb-1">
          {authMode === 'CHOICE' && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => setAuthMode('OTP_PHONE')}
                className="w-full min-h-[56px] px-5 rounded-full bg-[#047857] text-white border border-[#059669] flex items-center justify-center gap-2 shadow-lg active:scale-[0.97] transition-transform disabled:opacity-60 cursor-pointer"
              >
                <Zap className="w-4 h-4 text-[#00F5A0]" />
                <span className="text-[14px] font-semibold">
                  Phone OTP Se 10 Sec Mein Shuru
                </span>
                <ArrowRight className="w-4 h-4 text-[#00F5A0]" />
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGuestStart()}
                className="w-full min-h-[52px] px-5 rounded-full frosted-alabaster text-[#0F172A] border border-[#DCE4F0] flex items-center justify-center gap-2 active:scale-[0.97] transition-transform disabled:opacity-60 cursor-pointer"
              >
                <Mic className="w-4 h-4 text-[#047857]" />
                <span className="text-[14px] font-semibold">
                  {busy ? 'Dukaan taiyaar ho rahi hai...' : 'Bina Login Bolke Demo Try Karein'}
                </span>
              </button>
            </>
          )}

          {authMode === 'OTP_PHONE' && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="obsidian-glass rounded-[24px] p-4 border border-white/15 text-[#F8FAFC] space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#00E5FF]">
                  10-Digit Mobile Number
                </span>
                <button
                  type="button"
                  onClick={() => setAuthMode('CHOICE')}
                  className="text-xs font-semibold text-[#94A3B8]"
                >
                  Cancel
                </button>
              </div>
              <div className="flex items-center rounded-full bg-[#111827] border border-[#CBD5E1]/30 overflow-hidden px-4">
                <span className="font-display font-bold text-base text-[#94A3B8] pr-3 border-r border-white/15">
                  +91
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  autoFocus
                  maxLength={10}
                  value={phoneDigits}
                  onChange={(e) => setPhoneDigits(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="9876543210"
                  className="w-full px-3 py-3 text-lg font-display font-bold tabular-inr bg-transparent text-[#F8FAFC] outline-none placeholder:text-[#5C6B80]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setChannel('WHATSAPP')}
                  className={`min-h-[44px] rounded-full text-xs font-bold border flex items-center justify-center gap-1.5 ${
                    channel === 'WHATSAPP'
                      ? 'bg-[#047857] border-[#00F5A0] text-white'
                      : 'bg-[#111827] border-white/15 text-[#94A3B8]'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>WhatsApp OTP</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChannel('SMS_DLT')}
                  className={`min-h-[44px] rounded-full text-xs font-bold border flex items-center justify-center gap-1.5 ${
                    channel === 'SMS_DLT'
                      ? 'bg-[#047857] border-[#00F5A0] text-white'
                      : 'bg-[#111827] border-white/15 text-[#94A3B8]'
                  }`}
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>SMS Auto-Read</span>
                </button>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSendOtp()}
                className="w-full min-h-[52px] rounded-full bg-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <span>{busy ? 'OTP bhej rahe hain...' : 'OTP Bhejein →'}</span>
              </button>
            </motion.div>
          )}

          {authMode === 'OTP_CODE' && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="obsidian-glass rounded-[24px] p-4 border border-[#00F5A0]/50 text-[#F8FAFC] space-y-3"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#00F5A0]">+91 {phoneDigits} OTP Verify</span>
                <button
                  type="button"
                  onClick={() => setAuthMode('OTP_PHONE')}
                  className="text-[#94A3B8] font-semibold"
                >
                  Number Badlein
                </button>
              </div>

              {devPreviewOtp && (
                <div className="px-3 py-2 rounded-full bg-[#FEF3C7] text-[#78350F] text-xs font-bold text-center">
                  Dev OTP Preview: <span className="tabular-inr">{devPreviewOtp}</span>
                </div>
              )}

              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={4}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="• • • •"
                className="w-full text-center tracking-[0.6em] py-3 text-2xl font-display font-bold tabular-inr bg-[#111827] border border-white/20 rounded-full text-[#F8FAFC] outline-none"
              />

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleVerifyOtp()}
                className="w-full min-h-[52px] rounded-full bg-[#047857] text-white font-bold text-sm disabled:opacity-60"
              >
                {busy ? 'Verify ho raha hai...' : notice.acceptButton}
              </button>
            </motion.div>
          )}
        </footer>
      </div>
    </div>
  );
};
