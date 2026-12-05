// src/client/components/onboarding/AuthAndConsentScreen.tsx
import React, { useEffect, useState } from 'react';
import { ShieldCheck, Phone, Sparkles, MessageSquare, CheckCircle2 } from 'lucide-react';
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
  { locale: 'hi-IN', nativeName: 'हिन्दी', subLabel: 'Hindi / Hinglish' },
  { locale: 'en-IN', nativeName: 'English', subLabel: 'Indian English' },
  { locale: 'kn-IN', nativeName: 'ಕನ್ನಡ', subLabel: 'Kannada / Kanglish' },
  { locale: 'ta-IN', nativeName: 'தமிழ்', subLabel: 'Tamil / Tanglish' },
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
  const [phoneDigits, setPhoneDigits] = useState('');
  const [channel, setChannel] = useState<'WHATSAPP' | 'SMS_DLT'>('WHATSAPP');
  const [otpCode, setOtpCode] = useState('');
  const [devPreviewOtp, setDevPreviewOtp] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const notice = DPDP_LOCALIZED_NOTICES[selectedLocale];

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
      get?: (opts: { otp: { transport: string[] }; signal: AbortSignal }) => Promise<{ code?: string } | null>;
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
    <div className="min-h-screen bg-[#F6F4EE] text-[#111618] px-4 py-6 max-w-md mx-auto lg:max-w-5xl lg:px-8 lg:py-12 flex flex-col justify-between lg:justify-center gap-5">
      <div className="space-y-5 lg:grid lg:grid-cols-12 lg:gap-8 lg:items-center lg:space-y-0">
        <div className="space-y-5 lg:col-span-6">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-bold tracking-wider uppercase text-[#C2410C]">
              BoloKhata V1.0
            </div>
            <h1 className="text-2xl lg:text-3xl font-extrabold text-[#111618]">
              Boliye, Hisaab Likhiye
            </h1>
          </div>
          <BoloKhataLogo size={46} className="shadow-sm rounded-xl" />
        </div>

        <div className="hidden lg:grid lg:grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 rounded-2xl bg-white border border-[#D5D0C5] shadow-card">
            <div className="font-extrabold text-[#044B2D]">Voice Billing</div>
            <div className="text-[#3D474D] mt-0.5">Hinglish, English &amp; 4 Indic bhashayein</div>
          </div>
          <div className="p-3 rounded-2xl bg-white border border-[#D5D0C5] shadow-card">
            <div className="font-extrabold text-[#C2410C]">100% Offline Ready</div>
            <div className="text-[#3D474D] mt-0.5">Bina net ke bhi save &amp; auto-sync</div>
          </div>
          <div className="p-3 rounded-2xl bg-white border border-[#D5D0C5] shadow-card">
            <div className="font-extrabold text-[#111618]">CA + WhatsApp</div>
            <div className="text-[#3D474D] mt-0.5">Instant bill QR, Munafa &amp; Excel</div>
          </div>
        </div>

        {/* 3-Bullet Regional DPDP Notice */}
        <section className="bg-white rounded-[14px] p-4 shadow-card space-y-2.5 border-l-4 border-l-[#066E43]">
          <div className="flex items-center gap-2 text-[#044B2D] font-bold text-base">
            <ShieldCheck className="w-5 h-5 shrink-0" />
            <span>{notice.title}</span>
          </div>
          <ul className="space-y-2 text-[15px] text-[#3D474D]">
            {notice.bullets.map((b, i) => (
              <li key={i} className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#066E43] shrink-0 mt-1" />
                <span>{b}</span>
              </li>
            ))}
          </ul>
        </section>
        </div>

        <div className="space-y-5 lg:col-span-6 lg:bg-white lg:rounded-3xl lg:p-6 lg:shadow-xl lg:border lg:border-[#D5D0C5]">
        {/* Visual Language Tile Grid */}
        <section className="space-y-2">
          <div className="text-sm font-bold text-[#3D474D]">
            Apni Bhasha Chunein / Select Language
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2.5">
            {LANGUAGE_TILES.map((t) => {
              const active = selectedLocale === t.locale;
              return (
                <button
                  key={t.locale}
                  type="button"
                  onClick={() => setSelectedLocale(t.locale)}
                  className={`min-h-[56px] px-3 py-2 rounded-[14px] text-left border transition-all cursor-pointer ${
                    active
                      ? 'bg-[#E3F7ED] border-[#066E43] text-[#044B2D] shadow-sm'
                      : 'bg-white border-[#C9C4B8] text-[#111618]'
                  }`}
                >
                  <div className="text-lg font-bold leading-snug">{t.nativeName}</div>
                  <div className="text-xs text-[#3D474D]">{t.subLabel}</div>
                </button>
              );
            })}
          </div>
        </section>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[#FEECEC] text-[#7F1D1D] text-sm font-semibold border border-[#B91C1C]/30">
            {errorMsg}
          </div>
        )}

        <TurnstileWidget onToken={setTurnstileToken} resetSignal={turnstileReset} />

        {authMode === 'CHOICE' && (
          <div className="space-y-3 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={handleGuestStart}
              className="w-full min-h-[56px] rounded-xl bg-[#0A5C36] text-white font-bold text-lg flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] disabled:opacity-60"
            >
              <Sparkles className="w-5 h-5" />
              <span>{busy ? 'Taiyaar ho raha hai...' : `Bina Login Try Karein`}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setAuthMode('OTP_PHONE')}
              className="w-full min-h-[52px] rounded-xl bg-white border-2 border-[#0A5C36] text-[#0A5C36] font-bold text-base flex items-center justify-center gap-2"
            >
              <Phone className="w-5 h-5" />
              <span>Phone OTP Login (200 Free Bills/Mo)</span>
            </button>
            <p className="text-center text-xs text-[#3D474D]">
              Aage badhkar aap upar likhe DPDP niyam swikaar karte hain ({notice.acceptButton}).
            </p>
          </div>
        )}

        {authMode === 'OTP_PHONE' && (
          <div className="bg-white rounded-[14px] p-4 shadow-card space-y-3">
            <label className="block text-sm font-bold text-[#111618]">
              10-Digit Mobile Number
            </label>
            <div className="flex items-center border border-[#C9C4B8] rounded-xl overflow-hidden bg-[#F6F4EE]">
              <span className="px-3 py-3 font-bold text-[#3D474D] border-r border-[#C9C4B8]">
                +91
              </span>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={phoneDigits}
                onChange={(e) => setPhoneDigits(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="9876543210"
                className="w-full px-3 py-3 text-lg font-bold tabular-inr bg-white outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setChannel('WHATSAPP')}
                className={`min-h-[48px] rounded-xl text-sm font-bold border flex items-center justify-center gap-1.5 ${
                  channel === 'WHATSAPP'
                    ? 'bg-[#E3F7ED] border-[#066E43] text-[#044B2D]'
                    : 'bg-white border-[#C9C4B8] text-[#3D474D]'
                }`}
              >
                <MessageSquare className="w-4 h-4" />
                <span>WhatsApp OTP</span>
              </button>
              <button
                type="button"
                onClick={() => setChannel('SMS_DLT')}
                className={`min-h-[48px] rounded-xl text-sm font-bold border flex items-center justify-center gap-1.5 ${
                  channel === 'SMS_DLT'
                    ? 'bg-[#E3F7ED] border-[#066E43] text-[#044B2D]'
                    : 'bg-white border-[#C9C4B8] text-[#3D474D]'
                }`}
              >
                <Phone className="w-4 h-4" />
                <span>SMS Auto-Read</span>
              </button>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAuthMode('CHOICE')}
                className="px-4 min-h-[50px] rounded-xl border border-[#C9C4B8] font-semibold text-sm"
              >
                Wapas
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSendOtp}
                className="flex-1 min-h-[50px] rounded-xl bg-[#0A5C36] text-white font-bold text-base disabled:opacity-60"
              >
                {busy ? 'Bhej rahe hain...' : 'OTP Bhejein'}
              </button>
            </div>
          </div>
        )}

        {authMode === 'OTP_CODE' && (
          <div className="bg-white rounded-[14px] p-4 shadow-card space-y-3">
            <div className="text-sm font-bold">
              +91 {phoneDigits} par 4-digit OTP bheja gaya hai
            </div>
            {devPreviewOtp && (
              <div className="p-2.5 rounded-lg bg-[#FFF2E0] text-[#7A3700] text-sm font-bold">
                Local Dev OTP Preview: <span className="tabular-inr">{devPreviewOtp}</span>
              </div>
            )}
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={4}
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="1234"
              className="w-full text-center tracking-[0.6em] py-3 text-2xl font-bold tabular-inr border border-[#C9C4B8] rounded-xl"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAuthMode('OTP_PHONE')}
                className="px-4 min-h-[50px] rounded-xl border border-[#C9C4B8] font-semibold text-sm"
              >
                Number Badlein
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleVerifyOtp()}
                className="flex-1 min-h-[50px] rounded-xl bg-[#0A5C36] text-white font-bold text-base disabled:opacity-60"
              >
                {busy ? 'Check ho raha hai...' : notice.acceptButton}
              </button>
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
};
