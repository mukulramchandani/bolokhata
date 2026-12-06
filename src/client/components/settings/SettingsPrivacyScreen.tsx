// src/client/components/settings/SettingsPrivacyScreen.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  CloudOff,
  Download,
  Globe2,
  LogOut,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import type {
  AiUsageSummaryDto,
  ShopProfileDto,
  SupportedLocale,
  TradeCategory,
} from '@shared/contracts';
import { TRADE_VERTICAL_CONFIG } from '@shared/contracts';
import { buildUpiUri } from '@shared/whatsappTemplates';
import { usePlatform } from '../../adapters/PlatformProvider';
import {
  apiFetchJson,
  appStore,
  fetchAndHydrateBootstrap,
  useAppState,
} from '../../state/appStore';
import { TurnstileWidget } from '../onboarding/TurnstileWidget';

const LOCALE_OPTIONS: Array<{ id: SupportedLocale; label: string; native: string }> = [
  { id: 'hi-IN', label: 'Hinglish / Hindi', native: 'हिन्दी' },
  { id: 'en-IN', label: 'Indian English', native: 'English' },
  { id: 'mr-IN', label: 'Marathi', native: 'मराठी' },
  { id: 'kn-IN', label: 'Kannada', native: 'ಕನ್ನಡ' },
  { id: 'ta-IN', label: 'Tamil', native: 'தமிழ்' },
  { id: 'gu-IN', label: 'Gujarati', native: 'ગુજરાતી' },
];

export const SettingsPrivacyScreen: React.FC = () => {
  const { localStore, printBridge, syncCoordinator } = usePlatform();
  const { shop, quota, outboundQueue, isOnline } = useAppState();

  const [shopName, setShopName] = useState(shop?.shopName ?? '');
  const [ownerName, setOwnerName] = useState(shop?.ownerName ?? '');
  const [cityLocality, setCityLocality] = useState(shop?.cityLocality ?? '');
  const [tradeCategory, setTradeCategory] = useState<TradeCategory>(
    shop?.tradeCategory ?? 'KIRANA_GROCERY',
  );
  const [locale, setLocale] = useState<SupportedLocale>(shop?.preferredLocale ?? 'hi-IN');
  const [upiVpa, setUpiVpa] = useState(shop?.upiVpa ?? '');
  const [gstEnabled, setGstEnabled] = useState(Boolean(shop?.gstEnabled));
  const [gstin, setGstin] = useState(shop?.gstin ?? '');
  const [enableJobCards, setEnableJobCards] = useState(Boolean(shop?.enableJobCards));
  const [enableInventory, setEnableInventory] = useState(Boolean(shop?.enableInventory));

  const [upiQrSvg, setUpiQrSvg] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [syncingQueue, setSyncingQueue] = useState(false);

  // Guest phone upgrade OTP flow
  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [devPreviewOtp, setDevPreviewOtp] = useState<string | null>(null);
  const [otpBusy, setOtpBusy] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  // AI usage & quota telemetry
  const [aiUsage, setAiUsage] = useState<AiUsageSummaryDto | null>(null);
  const [loadingUsage, setLoadingUsage] = useState(false);

  const loadAiUsage = useCallback(async () => {
    setLoadingUsage(true);
    try {
      const res = await apiFetchJson<AiUsageSummaryDto>('/api/privacy/ai-usage', {
        cache: 'no-store',
      });
      setAiUsage(res.data);
      if (res.data.quota) {
        appStore.setState({ quota: res.data.quota });
      }
    } catch {
      // Fall back cleanly to cached bootstrap quota
    } finally {
      setLoadingUsage(false);
    }
  }, []);

  useEffect(() => {
    void loadAiUsage();
  }, [loadAiUsage]);

  // DPDP erase confirmation modal
  const [showEraseModal, setShowEraseModal] = useState(false);
  const [eraseConfirmText, setEraseConfirmText] = useState('');
  const [erasing, setErasing] = useState(false);

  const handleTurnstileToken = useCallback((token: string | null) => {
    setTurnstileToken(token);
  }, []);

  useEffect(() => {
    if (!upiVpa.trim() || !upiVpa.includes('@')) {
      setUpiQrSvg('');
      return;
    }
    const uri = buildUpiUri({
      upiVpa: upiVpa.trim(),
      payeeName: shopName.trim() || 'BoloKhata Shop',
      amountPaise: 0,
      note: 'BoloKhata Dukaan Payment',
    });
    void printBridge.generateUpiQrSvg(uri).then(setUpiQrSvg).catch(() => setUpiQrSvg(''));
  }, [upiVpa, shopName, printBridge]);

  const handleSaveShop = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopName.trim() || saving) return;

    setSaving(true);
    const activityId = `settings:save:${Date.now()}`;
    appStore.beginLiveActivity(activityId, 'Dukaan settings save ho rahi hain...');

    const cfg = TRADE_VERTICAL_CONFIG[tradeCategory];
    const cleanVpa = upiVpa.trim() || null;
    const cleanGstin = gstEnabled && gstin.trim() ? gstin.trim().toUpperCase() : null;

    void apiFetchJson<ShopProfileDto>('/api/onboarding/shop-profile', {
      method: 'PATCH',
      body: JSON.stringify({
        shopName: shopName.trim(),
        ownerName: ownerName.trim() || null,
        cityLocality: cityLocality.trim() || null,
        tradeCategory,
        preferredLocale: locale,
        upiVpa: cleanVpa,
        upiPayeeName: shopName.trim(),
        gstEnabled,
        gstin: cleanGstin,
        enableJobCards,
        enableInventory,
      }),
    })
      .then(async (res) => {
        await localStore.upsertShopProfile(res.data);
        appStore.setState({ shop: res.data });
        appStore.finishLiveActivity(
          activityId,
          'EMERALD',
          `${cfg.primaryVerticalMode === 'SERVICE_JOB_CARDS' ? 'Service' : 'Retail'} settings updated!`,
        );
        void fetchAndHydrateBootstrap(localStore.hydrateFromBootstrap);
      })
      .catch((err) => {
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Save failed',
        );
      })
      .finally(() => setSaving(false));
  };

  const handleSyncOfflineQueue = async () => {
    if (!shop || syncingQueue) return;
    setSyncingQueue(true);
    try {
      await syncCoordinator.flushQueue(shop.id);
      await fetchAndHydrateBootstrap(localStore.hydrateFromBootstrap);
      appStore.showToast('EMERALD', 'Offline queue sync check complete!');
    } finally {
      setSyncingQueue(false);
    }
  };

  const handleSendOtp = async () => {
    const clean = phoneInput.replace(/\D/g, '');
    if (clean.length !== 10 || otpBusy) return;
    setOtpBusy(true);
    try {
      const res = await apiFetchJson<{ devPreviewOtp?: string }>('/api/auth/send-otp', {
        method: 'POST',
        body: JSON.stringify({ phone10: clean, turnstileToken }),
      });
      setOtpSent(true);
      setDevPreviewOtp(res.data?.devPreviewOtp ?? null);
      appStore.showToast('EMERALD', `+91${clean} par OTP bheja gaya!`);
    } catch (err) {
      appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'OTP failed');
      setTurnstileReset((n) => n + 1);
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    const clean = phoneInput.replace(/\D/g, '');
    if (clean.length !== 10 || otpInput.trim().length < 4 || otpBusy) return;
    setOtpBusy(true);
    try {
      await apiFetchJson('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ phone10: clean, otp: otpInput.trim() }),
      });
      setOtpSent(false);
      setOtpInput('');
      await fetchAndHydrateBootstrap(localStore.hydrateFromBootstrap);
      appStore.showToast('EMERALD', 'Phone number verify ho gaya — cloud backup active!');
    } catch (err) {
      appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Verify failed');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleExportData = async () => {
    if (!shop) return;
    const activityId = `dpdp:export:${Date.now()}`;
    appStore.beginLiveActivity(activityId, 'DPDP JSON export taiyaar ho raha hai...');
    try {
      const res = await apiFetchJson<Record<string, unknown>>('/api/privacy/export');
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bolokhata_dpdp_export_${shop.id.slice(0, 8)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      appStore.finishLiveActivity(activityId, 'EMERALD', 'DPDP archive download shuru!');
    } catch (err) {
      appStore.finishLiveActivity(
        activityId,
        'CRIMSON',
        err instanceof Error ? err.message : 'Export failed',
      );
    }
  };

  const handleEraseAccount = async () => {
    if (eraseConfirmText.trim().toUpperCase() !== 'DELETE' || erasing) return;
    setErasing(true);
    try {
      await apiFetchJson('/api/privacy/erase', {
        method: 'POST',
        body: JSON.stringify({ confirmText: 'DELETE' }),
      });
      await localStore.clearAllShopData();
      setShowEraseModal(false);
      appStore.resetUnauthenticated();
    } catch (err) {
      setErasing(false);
      appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Erase failed');
    }
  };

  const handleLogout = async () => {
    await apiFetchJson('/api/auth/logout', { method: 'POST', body: '{}' }).catch(() => undefined);
    appStore.resetUnauthenticated();
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Spatial Control Center Top Header */}
      <header className="flex items-center justify-between gap-2 pt-2">
        <button
          type="button"
          onClick={() => appStore.setState({ activeTab: 'HOME' })}
          className="frosted-alabaster px-3.5 py-2 rounded-full text-xs font-bold text-[#0F172A] flex items-center gap-1.5 shadow-sm active:scale-95 transition-transform"
        >
          <ArrowLeft className="w-4 h-4" /> Home
        </button>

        <h1 className="font-display text-base font-bold text-[#0F172A]">
          Settings &amp; Control
        </h1>

        <span className="px-3 py-1.5 rounded-full bg-[#D1FAE5] text-[#064E3B] border border-[#10B981]/30 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5" /> DPDP Safe
        </span>
      </header>

      {/* Verified Shop Pass Obsidian Card */}
      <div className="obsidian-glass rounded-[28px] p-4 text-white shadow-xl space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                  shop?.isGuest
                    ? 'bg-[#FF9900]/20 text-[#FF9900] border border-[#FF9900]/40'
                    : 'bg-[#00F5A0]/15 text-[#00F5A0] border border-[#00F5A0]/35'
                }`}
              >
                {shop?.isGuest ? 'Guest Session' : 'Verified Shop Pass'}
              </span>
              {shop?.phoneE164 && (
                <span className="font-mono text-[10px] text-slate-300">{shop.phoneE164}</span>
              )}
            </div>

            <h2 className="font-display text-xl font-bold mt-2 truncate">
              {shop?.shopName ?? 'BoloKhata Dukaan'}
            </h2>
            <p className="text-xs text-slate-300 mt-0.5 truncate">
              {TRADE_VERTICAL_CONFIG[tradeCategory].label}
              {shop?.cityLocality ? ` • ${shop.cityLocality}` : ''}
            </p>
          </div>

          {/* Live Dynamic UPI QR Preview */}
          <div className="w-20 h-20 rounded-2xl bg-white p-1.5 flex items-center justify-center shrink-0 shadow-inner">
            {upiQrSvg ? (
              <div
                className="w-full h-full [&>svg]:w-full [&>svg]:h-full"
                dangerouslySetInnerHTML={{ __html: upiQrSvg }}
              />
            ) : (
              <div className="text-center text-[#5C6B80]">
                <QrCode className="w-7 h-7 mx-auto opacity-50" />
                <span className="text-[9px] font-bold block mt-0.5">No UPI</span>
              </div>
            )}
          </div>
        </div>

        {/* Guest OTP Cloud Upgrade Box */}
        {shop?.isGuest && (
          <div className="rounded-2xl bg-white/10 border border-white/15 p-3.5 space-y-2.5">
            <div className="text-xs font-bold text-[#FF9900] flex items-center gap-1.5">
              <Smartphone className="w-4 h-4" /> Phone Verify Karein (Cloud Backup Lock)
            </div>
            {!otpSent ? (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="10 digit mobile number"
                    className="flex-1 px-3.5 py-2 rounded-2xl bg-black/40 border border-white/15 text-sm font-bold tabular-nums text-white placeholder:text-slate-400"
                  />
                  <button
                    type="button"
                    disabled={otpBusy || phoneInput.length !== 10}
                    onClick={() => void handleSendOtp()}
                    className="px-4 py-2 rounded-2xl bg-[#00F5A0] text-[#080C14] font-bold text-xs disabled:opacity-50"
                  >
                    Send OTP
                  </button>
                </div>
                <TurnstileWidget onToken={handleTurnstileToken} resetSignal={turnstileReset} />
              </div>
            ) : (
              <div className="space-y-2">
                {devPreviewOtp && (
                  <div className="text-[11px] font-mono text-[#00F5A0]">
                    Dev OTP Preview: {devPreviewOtp}
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="OTP darj karein"
                    className="flex-1 px-3.5 py-2 rounded-2xl bg-black/40 border border-white/15 text-sm font-bold tabular-nums text-white"
                  />
                  <button
                    type="button"
                    disabled={otpBusy}
                    onClick={() => void handleVerifyOtp()}
                    className="px-4 py-2 rounded-2xl bg-[#00F5A0] text-[#080C14] font-bold text-xs"
                  >
                    Verify
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Monthly Voice, Parchi OCR & Gemini AI Usage Meter */}
      {(aiUsage?.quota ?? quota) && (() => {
        const activeQuota = aiUsage?.quota ?? quota!;
        const voicePct = Math.min(
          100,
          Math.round((activeQuota.voiceTurnsUsed / Math.max(1, activeQuota.voiceTurnsLimit)) * 100),
        );
        const snapPct = Math.min(
          100,
          Math.round((activeQuota.snapScansUsed / Math.max(1, activeQuota.snapScansLimit)) * 100),
        );
        const ttsChars = activeQuota.ttsCharsUsed ?? 0;

        return (
          <section
            data-testid="settings-ai-usage-card"
            className="frosted-alabaster rounded-3xl p-4 space-y-3 border border-[#DCE4F0]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Sparkles className="w-4 h-4 text-[#047857] shrink-0" />
                <span className="text-xs font-bold uppercase tracking-wider text-[#5C6B80] truncate">
                  AI Usage &amp; Monthly Quota
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="px-2.5 py-0.5 rounded-full bg-[#080C14] text-[#00F5A0] font-mono text-[10px] font-bold">
                  {activeQuota.tierCode === 'GUEST_TRIAL' ? 'Guest Trial' : 'Free Plan'} •{' '}
                  {activeQuota.yearMonth}
                </span>
                <button
                  type="button"
                  onClick={() => void loadAiUsage()}
                  disabled={loadingUsage}
                  aria-label="Refresh AI usage"
                  className="w-7 h-7 rounded-full bg-white border border-[#DCE4F0] flex items-center justify-center text-[#475569] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingUsage ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Progress Bars */}
            <div className="space-y-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-bold text-[#0F172A] tabular-nums">
                  <span>Voice Turns (Mic + Analyst)</span>
                  <span>
                    {activeQuota.voiceTurnsUsed} / {activeQuota.voiceTurnsLimit}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#E8EEF7] overflow-hidden">
                  <div
                    style={{ width: `${Math.max(activeQuota.voiceTurnsUsed > 0 ? 4 : 0, voicePct)}%` }}
                    className={`h-full rounded-full transition-all ${
                      voicePct >= 85
                        ? 'bg-[#FF512F]'
                        : 'bg-gradient-to-r from-[#059669] to-[#00F5A0]'
                    }`}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-bold text-[#0F172A] tabular-nums">
                  <span>Parchi Scans (Vision OCR)</span>
                  <span>
                    {activeQuota.snapScansUsed} / {activeQuota.snapScansLimit}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#E8EEF7] overflow-hidden">
                  <div
                    style={{ width: `${Math.max(activeQuota.snapScansUsed > 0 ? 4 : 0, snapPct)}%` }}
                    className={`h-full rounded-full transition-all ${
                      snapPct >= 85
                        ? 'bg-[#FF512F]'
                        : 'bg-gradient-to-r from-[#3B82F6] to-[#00E5FF]'
                    }`}
                  />
                </div>
              </div>
            </div>

            {/* Model & Telemetry Strip */}
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#DCE4F0] text-center">
              <div className="rounded-2xl bg-white/80 px-2 py-2 border border-[#DCE4F0]">
                <div className="text-[9px] font-bold uppercase text-[#5C6B80]">AI Engine</div>
                <div className="font-mono text-[10px] font-bold text-[#047857] truncate mt-0.5">
                  {aiUsage?.lastPrimaryModel || 'gemini-4-hydrogen'}
                </div>
              </div>
              <div className="rounded-2xl bg-white/80 px-2 py-2 border border-[#DCE4F0]">
                <div className="text-[9px] font-bold uppercase text-[#5C6B80]">Avg Speed</div>
                <div className="font-mono text-[11px] font-bold text-[#0F172A] tabular-nums mt-0.5">
                  {aiUsage?.avgAiLatencyMs ? `${aiUsage.avgAiLatencyMs} ms` : '—'}
                </div>
              </div>
              <div className="rounded-2xl bg-white/80 px-2 py-2 border border-[#DCE4F0]">
                <div className="text-[9px] font-bold uppercase text-[#5C6B80]">TTS Chars</div>
                <div className="font-mono text-[11px] font-bold text-[#0F172A] tabular-nums mt-0.5">
                  {ttsChars.toLocaleString('en-IN')}
                </div>
              </div>
            </div>
          </section>
        );
      })()}

      {/* Live Obsidian-Amber Offline Queue Shield */}
      <div
        className={`rounded-3xl p-4 flex items-center justify-between gap-3 ${
          outboundQueue.length > 0 || !isOnline
            ? 'bg-[#080C14] text-white border border-[#FF9900]/45 shadow-lg'
            : 'frosted-alabaster text-[#0F172A]'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
              outboundQueue.length > 0 || !isOnline
                ? 'bg-[#FF9900]/20 text-[#FF9900]'
                : 'bg-[#D1FAE5] text-[#064E3B]'
            }`}
          >
            {isOnline ? <Wifi className="w-5 h-5" /> : <CloudOff className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="font-display text-sm font-bold truncate">
              {outboundQueue.length > 0
                ? `${outboundQueue.length} Offline Items Sync Pending`
                : isOnline
                  ? 'Offline Vault Shield: All Synced'
                  : 'Offline Mode Active'}
            </div>
            <div
              className={`text-[11px] truncate ${
                outboundQueue.length > 0 || !isOnline ? 'text-slate-300' : 'text-[#5C6B80]'
              }`}
            >
              Har voice entry &amp; parchi pehle phone mein surakshit save hoti hai
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={syncingQueue}
          onClick={() => void handleSyncOfflineQueue()}
          className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1 shrink-0 ${
            outboundQueue.length > 0
              ? 'bg-[#FF9900] text-[#080C14]'
              : 'bg-white border border-[#DCE4F0] text-[#0F172A]'
          }`}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncingQueue ? 'animate-spin' : ''}`} />
          <span>Sync</span>
        </button>
      </div>

      {/* Shop Profile, Tax-Comfort & Language Form */}
      <form onSubmit={handleSaveShop} className="space-y-3.5">
        {/* Tax-Comfort Mode Toggle Pill */}
        <div className="frosted-alabaster rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#5C6B80] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#047857]" /> Tax &amp; Billing Comfort Mode
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 bg-[#E8EEF7] p-1 rounded-full">
            <button
              type="button"
              onClick={() => setGstEnabled(false)}
              className={`py-2.5 rounded-full text-xs font-bold transition-all ${
                !gstEnabled ? 'bg-[#080C14] text-[#00F5A0] shadow-sm' : 'text-[#475569]'
              }`}
            >
              Kaccha / Non-GST
            </button>
            <button
              type="button"
              onClick={() => setGstEnabled(true)}
              className={`py-2.5 rounded-full text-xs font-bold transition-all ${
                gstEnabled ? 'bg-[#080C14] text-[#00F5A0] shadow-sm' : 'text-[#475569]'
              }`}
            >
              GST (CGST/SGST)
            </button>
          </div>

          {gstEnabled && (
            <input
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              placeholder="15-digit GSTIN (e.g. 27ABCDE1234F1Z5)"
              maxLength={15}
              className="w-full px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white font-mono text-xs font-bold text-[#0F172A]"
            />
          )}
        </div>

        {/* Shop Identity, UPI & Language */}
        <div className="frosted-alabaster rounded-3xl p-4 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-[#5C6B80] flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5 text-[#047857]" /> Dukaan Profile &amp; UPI Standee
          </div>

          <div className="space-y-2.5">
            <input
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder="Dukaan ka naam *"
              required
              className="w-full px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-bold text-[#0F172A]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Maalik ka naam"
                className="px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-medium text-[#0F172A]"
              />
              <input
                value={cityLocality}
                onChange={(e) => setCityLocality(e.target.value)}
                placeholder="City / Market"
                className="px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-medium text-[#0F172A]"
              />
            </div>

            <input
              value={upiVpa}
              onChange={(e) => setUpiVpa(e.target.value)}
              placeholder="Shop UPI ID (e.g. ramesh@okaxis)"
              className="w-full px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-semibold text-[#0F172A]"
            />

            <select
              value={tradeCategory}
              onChange={(e) => setTradeCategory(e.target.value as TradeCategory)}
              className="w-full px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-semibold text-[#0F172A]"
            >
              {Object.entries(TRADE_VERTICAL_CONFIG).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          {/* Language Selector Chips */}
          <div className="pt-1 space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80] flex items-center gap-1">
              <Globe2 className="w-3.5 h-3.5 text-[#047857]" /> Voice AI Language
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {LOCALE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLocale(opt.id)}
                  className={`px-3 py-2 rounded-2xl text-left border transition-all ${
                    locale === opt.id
                      ? 'bg-[#080C14] text-white border-[#080C14]'
                      : 'bg-white border-[#DCE4F0] text-[#0F172A]'
                  }`}
                >
                  <div className="text-xs font-bold leading-tight">{opt.native}</div>
                  <div
                    className={`text-[10px] ${
                      locale === opt.id ? 'text-[#00F5A0]' : 'text-[#5C6B80]'
                    }`}
                  >
                    {opt.label}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Module Toggles */}
          <div className="pt-2 border-t border-[#DCE4F0] space-y-2">
            <label className="flex items-center justify-between text-xs font-semibold text-[#0F172A] py-1 cursor-pointer">
              <span>Service &amp; Repair Job Cards (Kaam)</span>
              <input
                type="checkbox"
                checked={enableJobCards}
                onChange={(e) => setEnableJobCards(e.target.checked)}
                className="w-5 h-5 accent-[#047857]"
              />
            </label>
            <label className="flex items-center justify-between text-xs font-semibold text-[#0F172A] py-1 cursor-pointer">
              <span>Inventory &amp; Stock Alerts (Maal)</span>
              <input
                type="checkbox"
                checked={enableInventory}
                onChange={(e) => setEnableInventory(e.target.checked)}
                className="w-5 h-5 accent-[#047857]"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3.5 rounded-full bg-gradient-to-r from-[#059669] to-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            {saving ? (
              'Saving...'
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4 text-[#00F5A0]" />
                <span>Settings Save Karein</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* DPDP Sovereign Data Vault */}
      <div className="frosted-alabaster rounded-3xl p-4 space-y-2.5">
        <div className="text-xs font-bold uppercase tracking-wider text-[#5C6B80] flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#047857]" /> DPDP Sovereign Data Vault
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void handleExportData()}
            className="py-3 px-3 rounded-full bg-white border border-[#DCE4F0] text-xs font-bold text-[#0F172A] flex items-center justify-center gap-1.5 active:scale-95 transition-transform"
          >
            <Download className="w-3.5 h-3.5 text-[#047857]" /> JSON Export
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="py-3 px-3 rounded-full bg-white border border-[#DCE4F0] text-xs font-bold text-[#0F172A] flex items-center justify-center gap-1.5 active:scale-95 transition-transform"
          >
            <LogOut className="w-3.5 h-3.5 text-[#5C6B80]" /> Logout
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowEraseModal(true)}
          className="w-full py-3 rounded-full bg-[#FFE4E6]/80 border border-[#F43F5E]/30 text-[#881337] text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <Trash2 className="w-3.5 h-3.5" /> Permanently Delete Shop &amp; Data
        </button>
      </div>

      {/* Required v1.1 Footer */}
      <footer className="text-center pt-1 pb-4">
        <p className="font-mono text-[11px] font-bold tracking-wide text-[#5C6B80]">
          BoloKhata • v1.1 • Built for Bharat
        </p>
      </footer>

      {/* DPDP Permanent Erase Confirmation Modal */}
      {showEraseModal && (
        <div
          className="fixed inset-0 z-50 bg-[#080C14]/80 backdrop-blur-md flex items-end sm:items-center justify-center p-3 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-[max(env(safe-area-inset-bottom,0px),14px)]"
          onClick={(e) => e.target === e.currentTarget && setShowEraseModal(false)}
        >
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            className="w-full max-w-md obsidian-glass rounded-[28px] p-5 text-white border border-[#F43F5E]/40 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#F43F5E]">
                Permanent Account Deletion
              </span>
              <button
                type="button"
                onClick={() => setShowEraseModal(false)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Yeh step aapki dukaan ke saare bills, khata, stock aur voice recordings hamesha ke
              liye hata dega. Confirm karne ke liye neeche <strong className="text-white">DELETE</strong>{' '}
              likhein:
            </p>
            <input
              value={eraseConfirmText}
              onChange={(e) => setEraseConfirmText(e.target.value)}
              placeholder="Type DELETE"
              className="w-full px-4 py-2.5 rounded-2xl bg-black/50 border border-white/20 font-mono text-sm font-bold text-white"
            />
            <button
              type="button"
              disabled={eraseConfirmText.trim().toUpperCase() !== 'DELETE' || erasing}
              onClick={() => void handleEraseAccount()}
              className="w-full py-3 rounded-full bg-[#F43F5E] text-white font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <Check className="w-4 h-4" /> Confirm Permanent Erase
            </button>
          </motion.div>
        </div>
      )}
    </div>
  );
};
