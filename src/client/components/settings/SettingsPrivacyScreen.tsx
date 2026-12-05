// src/client/components/settings/SettingsPrivacyScreen.tsx
import React, { useEffect, useState } from 'react';
import { Download, Trash2, Shield, LogOut, QrCode, Phone, Save } from 'lucide-react';
import {
  TRADE_VERTICAL_CONFIG,
  type ShopProfileDto,
  type SupportedLocale,
  type TradeCategory,
} from '@shared/contracts';
import { buildUpiUri } from '@shared/whatsappTemplates';
import { usePlatform } from '../../adapters/PlatformProvider';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';
import { TurnstileWidget } from '../onboarding/TurnstileWidget';
import { DeferredPwaInstallBanner } from '../onboarding/DeferredPwaInstallBanner';

export const SettingsPrivacyScreen: React.FC = () => {
  const { localStore, printBridge } = usePlatform();
  const { shop, quota } = useAppState();
  const [shopName, setShopName] = useState(shop?.shopName ?? '');
  const [tradeCategory, setTradeCategory] = useState<TradeCategory>(shop?.tradeCategory ?? 'GENERAL_RETAIL');
  const [locale, setLocale] = useState<SupportedLocale>(shop?.preferredLocale ?? 'hi-IN');
  const [upiVpa, setUpiVpa] = useState(shop?.upiVpa ?? '');
  const [gstEnabled, setGstEnabled] = useState(Boolean(shop?.gstEnabled));
  const [gstin, setGstin] = useState(shop?.gstin ?? '');
  const [defaultRateBps, setDefaultRateBps] = useState<0 | 500 | 1200 | 1800 | 2800>(
    shop?.defaultGstRateBps ?? 0
  );
  const [enableJobCards, setEnableJobCards] = useState(Boolean(shop?.enableJobCards));
  const [enableInventory, setEnableInventory] = useState(Boolean(shop?.enableInventory));
  const [qrSvg, setQrSvg] = useState<string>('');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [showDeleteBox, setShowDeleteBox] = useState(false);

  // Guest upgrade OTP flow
  const [upgradePhone, setUpgradePhone] = useState('');
  const [upgradeOtp, setUpgradeOtp] = useState('');
  const [devPreviewOtp, setDevPreviewOtp] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!upiVpa.includes('@')) {
      setQrSvg('');
      return;
    }
    const uri = buildUpiUri({ upiVpa, payeeName: shopName || 'Shop', amountPaise: 0 });
    void printBridge.generateUpiQrSvg(uri).then(setQrSvg).catch(() => setQrSvg(''));
  }, [upiVpa, shopName, printBridge]);

  if (!shop) return null;

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const prevShop = shop;
    const cfg = TRADE_VERTICAL_CONFIG[tradeCategory];
    const cleanGstin = gstEnabled && gstin.trim() ? gstin.trim().toUpperCase() : null;
    const optimisticShop: ShopProfileDto = {
      ...prevShop,
      shopName: shopName.trim() || prevShop.shopName,
      tradeCategory,
      primaryVerticalMode: cfg.primaryVerticalMode,
      preferredLocale: locale,
      upiVpa: upiVpa.trim() || null,
      gstEnabled,
      gstin: cleanGstin,
      defaultGstRateBps: defaultRateBps,
      enableJobCards,
      enableInventory,
    };

    const activityId = `settings:${prevShop.id}`;
    appStore.setState({ shop: optimisticShop });
    appStore.beginLiveActivity(activityId, 'Settings save ho rahi hain...');

    void apiFetchJson<ShopProfileDto>('/api/onboarding/shop-profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shopName: optimisticShop.shopName,
        tradeCategory,
        preferredLocale: locale,
        upiVpa: optimisticShop.upiVpa,
        gstEnabled,
        gstin: cleanGstin,
        defaultGstRateBps: defaultRateBps,
        enableJobCards,
        enableInventory,
      }),
    })
      .then(async (res) => {
        await localStore.upsertShopProfile(res.data);
        appStore.setState({ shop: res.data });
        appStore.finishLiveActivity(activityId, 'EMERALD', 'Settings save ho gayi!');
      })
      .catch((err) => {
        appStore.setState({ shop: prevShop });
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Save error'
        );
      });
  };

  const handleDpdpExport = async () => {
    setBusy(true);
    try {
      const res = await apiFetchJson<Record<string, unknown>>('/api/privacy/export');
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bolokhata_dpdp_export_${shop.id.slice(0, 8)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      appStore.showToast('EMERALD', 'Sara DPDP data download ho gaya!');
    } catch (err) {
      appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Export error');
    } finally {
      setBusy(false);
    }
  };

  const handleDpdpErase = async () => {
    if (deleteConfirm.trim() !== 'DELETE') {
      appStore.showToast('AMBER', 'Confirm karne ke liye DELETE likhein');
      return;
    }
    setBusy(true);
    try {
      await apiFetchJson('/api/privacy/erase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmText: 'DELETE' }),
      });
      await localStore.clearAllShopData();
      appStore.resetUnauthenticated();
    } catch (err) {
      appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Delete error');
    } finally {
      setBusy(false);
    }
  };

  const handleUpgradeSendOtp = async () => {
    const clean = upgradePhone.replace(/\D/g, '');
    if (clean.length !== 10) return;
    if (!turnstileToken) {
      appStore.showToast('AMBER', 'Security check load ho raha hai, 1 second rukiye.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetchJson<{ devPreviewOtp?: string }>('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneE164: `+91${clean}`,
          channel: 'WHATSAPP',
          turnstileToken,
        }),
      });
      setDevPreviewOtp(res.data.devPreviewOtp ?? null);
      setOtpSent(true);
    } catch (err) {
      setTurnstileReset((n) => n + 1);
      appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'OTP failed');
    } finally {
      setBusy(false);
    }
  };

  const handleUpgradeVerifyOtp = async () => {
    const clean = upgradePhone.replace(/\D/g, '');
    setBusy(true);
    try {
      await apiFetchJson('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneE164: `+91${clean}`, otpCode: upgradeOtp }),
      });
      await fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d));
      appStore.showToast('EMERALD', 'Account verified! 200 monthly bills unlock ho gaye.');
    } catch (err) {
      appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Verify failed');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await apiFetchJson('/api/auth/logout', { method: 'POST', body: '{}' }).catch(() => undefined);
    await localStore.clearAllShopData();
    appStore.resetUnauthenticated();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
      {/* Shop, Modules, GST & UPI Form (Left Column on Desktop) */}
      <form onSubmit={handleSaveSettings} className="bg-white rounded-[14px] p-4 lg:p-6 shadow-card space-y-3 lg:col-span-7">
        <h2 className="font-bold text-base">Dukaan &amp; Billing Settings</h2>
        <input
          type="text"
          value={shopName}
          onChange={(e) => setShopName(e.target.value)}
          placeholder="Shop Name"
          className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm font-semibold"
        />
        <select
          value={tradeCategory}
          onChange={(e) => setTradeCategory(e.target.value as TradeCategory)}
          className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] bg-white text-sm"
        >
          {Object.entries(TRADE_VERTICAL_CONFIG).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
        <select
          value={locale}
          onChange={(e) => setLocale(e.target.value as SupportedLocale)}
          className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] bg-white text-sm"
        >
          <option value="hi-IN">Hindi / Hinglish</option>
          <option value="en-IN">Indian English</option>
          <option value="kn-IN">Kannada</option>
          <option value="ta-IN">Tamil</option>
          <option value="mr-IN">Marathi</option>
          <option value="gu-IN">Gujarati</option>
        </select>

        <div>
          <label className="block text-xs font-bold text-[#3D474D] mb-1">Shop UPI ID</label>
          <input
            type="text"
            value={upiVpa}
            onChange={(e) => setUpiVpa(e.target.value)}
            placeholder="dukaan@okaxis"
            className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm font-semibold"
          />
          {qrSvg && (
            <div className="mt-2 p-3 rounded-xl bg-[#F6F4EE] flex items-center gap-3">
              <div className="w-16 h-16 shrink-0" dangerouslySetInnerHTML={{ __html: qrSvg }} />
              <div className="text-xs font-bold text-[#3D474D]">
                <QrCode className="w-4 h-4 inline mr-1" />
                Live Shop UPI QR Ready
              </div>
            </div>
          )}
        </div>

        <div className="space-y-2 pt-1 border-t border-[#EFECE4]">
          <label className="flex items-center justify-between text-sm font-semibold">
            <span>Service Job Cards On</span>
            <input
              type="checkbox"
              checked={enableJobCards}
              onChange={(e) => setEnableJobCards(e.target.checked)}
              className="w-5 h-5 accent-[#0A5C36]"
            />
          </label>
          <label className="flex items-center justify-between text-sm font-semibold">
            <span>Stock / Inventory On</span>
            <input
              type="checkbox"
              checked={enableInventory}
              onChange={(e) => setEnableInventory(e.target.checked)}
              className="w-5 h-5 accent-[#0A5C36]"
            />
          </label>
          <label className="flex items-center justify-between text-sm font-semibold">
            <span>GST Billing Enable</span>
            <input
              type="checkbox"
              checked={gstEnabled}
              onChange={(e) => setGstEnabled(e.target.checked)}
              className="w-5 h-5 accent-[#0A5C36]"
            />
          </label>
        </div>

        {gstEnabled && (
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              maxLength={15}
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              placeholder="15-digit GSTIN"
              className="px-3 py-2 rounded-xl border border-[#C9C4B8] text-xs font-bold uppercase"
            />
            <select
              value={defaultRateBps}
              onChange={(e) => setDefaultRateBps(Number(e.target.value) as typeof defaultRateBps)}
              className="px-3 py-2 rounded-xl border border-[#C9C4B8] bg-white text-xs font-bold"
            >
              <option value={0}>0% GST</option>
              <option value={500}>5% GST</option>
              <option value={1200}>12% GST</option>
              <option value={1800}>18% GST</option>
              <option value={2800}>28% GST</option>
            </select>
          </div>
        )}

        <button
          type="submit"
          className="w-full min-h-[48px] rounded-xl bg-[#0A5C36] text-white font-bold text-sm flex items-center justify-center gap-1.5 active:scale-[0.99] transition-transform"
        >
          <Save className="w-4 h-4" />
          <span>Settings Save Karein</span>
        </button>
      </form>

      {/* Right Column on Desktop: Guest Upgrade, DPDP Privacy & App Install */}
      <div className="space-y-4 lg:col-span-5">
      {/* Guest Upgrade Banner */}
      {shop.isGuest && (
        <section className="bg-[#FFF2E0] rounded-[14px] p-4 border-2 border-[#B85600] space-y-2.5">
          <div className="flex items-center gap-2 font-bold text-[#7A3700]">
            <Phone className="w-5 h-5" />
            <span>Trial Mode ({quota?.voiceTurnsUsed ?? 0}/{quota?.voiceTurnsLimit ?? 100} Voice Turns)</span>
          </div>
          <p className="text-xs text-[#7A3700]">
            Apna data hamesha surakshit rakhne aur 200 free monthly bills ke liye mobile number jodein:
          </p>
          {!otpSent ? (
            <div className="space-y-2">
              <TurnstileWidget onToken={setTurnstileToken} resetSignal={turnstileReset} />
              <div className="flex gap-2">
                <input
                  type="tel"
                  value={upgradePhone}
                  onChange={(e) => setUpgradePhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="10-digit Mobile"
                  className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#B85600] text-sm font-bold tabular-inr"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleUpgradeSendOtp()}
                  className="px-3.5 py-2 rounded-xl bg-[#B85600] text-white font-bold text-xs"
                >
                  Send OTP
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {devPreviewOtp && (
                <div className="text-xs font-bold text-[#7A3700]">Dev OTP: {devPreviewOtp}</div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={4}
                  value={upgradeOtp}
                  onChange={(e) => setUpgradeOtp(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="4-digit OTP"
                  className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#B85600] text-sm font-bold tabular-inr"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleUpgradeVerifyOtp()}
                  className="px-3.5 py-2 rounded-xl bg-[#0A5C36] text-white font-bold text-xs"
                >
                  Verify
                </button>
              </div>
            </div>
          )}
        </section>
      )}
      {/* India DPDP Privacy Controls */}
      <section className="bg-white rounded-[14px] p-4 shadow-card space-y-2.5">
        <div className="flex items-center gap-2 font-bold text-base text-[#044B2D]">
          <Shield className="w-5 h-5" />
          <span>DPDP Privacy &amp; Data Rights</span>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleDpdpExport()}
          className="w-full min-h-[46px] rounded-xl bg-[#E3F7ED] text-[#044B2D] font-bold text-sm flex items-center justify-center gap-1.5"
        >
          <Download className="w-4 h-4" />
          <span>Sara Data Download Karein (JSON)</span>
        </button>

        {!showDeleteBox ? (
          <button
            type="button"
            onClick={() => setShowDeleteBox(true)}
            className="w-full min-h-[46px] rounded-xl bg-[#FEECEC] text-[#7F1D1D] font-bold text-sm flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-4 h-4" />
            <span>Dukaan Account Hamesha Ke Liye Delete Karein</span>
          </button>
        ) : (
          <div className="p-3 rounded-xl bg-[#FEECEC] border border-[#B91C1C] space-y-2">
            <div className="text-xs font-bold text-[#7F1D1D]">
              Confirm karne ke liye neeche <strong>DELETE</strong> likhein (saare bill aur photos hamesha ke liye mit jayenge):
            </div>
            <input
              type="text"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="Type DELETE"
              className="w-full px-3 py-2 rounded-lg bg-white border border-[#B91C1C] text-sm font-bold"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteBox(false)}
                className="px-3 py-2 rounded-lg bg-white text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDpdpErase()}
                className="flex-1 py-2 rounded-lg bg-[#B91C1C] text-white text-xs font-bold"
              >
                Confirm Permanent Erase
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleLogout()}
          className="w-full min-h-[44px] rounded-xl border border-[#C9C4B8] text-[#3D474D] font-bold text-sm flex items-center justify-center gap-1.5"
        >
          <LogOut className="w-4 h-4" />
          <span>Log Out</span>
        </button>
      </section>

      <DeferredPwaInstallBanner allowWithoutFirstBill />
      </div>
    </div>
  );
};
