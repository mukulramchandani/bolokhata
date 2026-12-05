// src/client/components/onboarding/SpokenShopSetupScreen.tsx
import React, { useRef, useState } from 'react';
import { QrCode, Check, Store, ArrowRight } from 'lucide-react';
import { BoloKhataLogo, BoloKhataMicEmblem } from '../layout/BoloKhataLogo';
import {
  TRADE_VERTICAL_CONFIG,
  type ShopProfileDto,
  type TradeCategory,
  type TtsResponsePayload,
  type VoiceTurnResponseDto,
} from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import { Earcons } from '../../adapters/media/earconsAndHaptics';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap } from '../../state/appStore';

interface Props {
  shop: ShopProfileDto;
}

export const SpokenShopSetupScreen: React.FC<Props> = ({ shop }) => {
  const { audioRecorder, cameraBridge, localStore } = usePlatform();
  const [step, setStep] = useState<'VOICE_SHOP' | 'UPI_STANDEE'>(
    shop.onboardingStep === 'UPI_SETUP' ? 'UPI_STANDEE' : 'VOICE_SHOP'
  );
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [shopName, setShopName] = useState(shop.shopName === 'Meri Dukaan' ? '' : shop.shopName);
  const [tradeCategory, setTradeCategory] = useState<TradeCategory>(shop.tradeCategory);
  const [city, setCity] = useState(shop.cityLocality ?? '');
  const [upiVpa, setUpiVpa] = useState(shop.upiVpa ?? '');
  const [upiPayee, setUpiPayee] = useState(shop.upiPayeeName ?? shop.shopName);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const qrInputRef = useRef<HTMLInputElement>(null);

  const handleStartVoiceSetup = async () => {
    audioRecorder.unlockAudioSync();
    Earcons.listening();
    setErrMsg(null);
    setListening(true);
    try {
      await audioRecorder.startRecording({
        onRmsTick: () => undefined,
        onAutoStop: () => {
          void handleStopVoiceSetup();
        },
      });
    } catch {
      setListening(false);
      setErrMsg('Mic permission nahi mili — neeche naam aur kaam type kar sakte hain.');
    }
  };

  const handleStopVoiceSetup = async () => {
    if (!listening) return;
    setListening(false);
    const clip = await audioRecorder.stopRecording();
    if (clip.discardedAsShortTap) {
      setErrMsg('Thoda lamba boliye (kam se kam 1 second).');
      return;
    }
    setProcessing(true);
    Earcons.thinking();
    try {
      const fd = new FormData();
      fd.append('audio', clip.blob, 'setup.webm');
      fd.append(
        'meta',
        JSON.stringify({
          idempotencyKey: generateUlid(),
          businessDateIst: getCurrentIstDate(),
          clientRecordedAtMs: Date.now(),
          audioDurationMs: Math.max(400, clip.durationMs),
          audioSnrDb: clip.snrDb,
          activeScreenContext: 'ONBOARDING',
          offlineReplayed: false,
          deferTts: true,
        })
      );
      const res = await apiFetchJson<VoiceTurnResponseDto>('/api/voice/turn', {
        method: 'POST',
        body: fd,
      });
      void (async () => {
        let ttsToPlay = res.data.tts;
        if (ttsToPlay.mode === 'CLIENT_SPEECH_SYNTHESIS' && navigator.onLine && ttsToPlay.spokenText) {
          try {
            const ttsRes = await apiFetchJson<TtsResponsePayload>('/api/voice/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: ttsToPlay.spokenText,
                locale: ttsToPlay.locale,
              }),
            });
            ttsToPlay = ttsRes.data;
          } catch {
            // Fall back to instant WebSpeech
          }
        }
        await audioRecorder.playTtsPayload(ttsToPlay).catch(() => undefined);
      })();
      if (res.data.updatedShopProfile) {
        setShopName(res.data.updatedShopProfile.shopName);
        setTradeCategory(res.data.updatedShopProfile.tradeCategory);
        setCity(res.data.updatedShopProfile.cityLocality ?? '');
        await localStore.upsertShopProfile(res.data.updatedShopProfile);
        appStore.setState({ shop: res.data.updatedShopProfile });
        setStep('UPI_STANDEE');
      } else {
        setErrMsg(`Suna: "${res.data.transcript}" — kripya shop naam aur kaam confirm karein.`);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Voice setup fail hua — manual save karein.');
    } finally {
      setProcessing(false);
    }
  };

  const handleSaveShopManual = async () => {
    if (shopName.trim().length < 2) {
      setErrMsg('Dukaan ka naam daalein');
      return;
    }
    setProcessing(true);
    setErrMsg(null);
    try {
      const res = await apiFetchJson<ShopProfileDto>('/api/onboarding/shop-profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopName: shopName.trim(),
          tradeCategory,
          cityLocality: city.trim() || null,
          onboardingStep: 'UPI_SETUP',
        }),
      });
      await localStore.upsertShopProfile(res.data);
      appStore.setState({ shop: res.data });
      setStep('UPI_STANDEE');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Save error');
    } finally {
      setProcessing(false);
    }
  };

  const handleScanQrFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessing(true);
    setErrMsg(null);
    try {
      const scanned = await cameraBridge.scanUpiStandeeFromImage(file);
      if (!scanned) {
        setErrMsg('QR code saaf nahi dikha — dobara photo lein ya UPI ID type karein.');
        return;
      }
      setUpiVpa(scanned.upiVpa);
      setUpiPayee(scanned.payeeName);
      appStore.showToast('EMERALD', `QR mila: ${scanned.upiVpa}`);
    } catch {
      setErrMsg('QR scan fail hua.');
    } finally {
      setProcessing(false);
    }
  };

  const handleCompleteOnboarding = async (skipUpi: boolean) => {
    setProcessing(true);
    setErrMsg(null);
    try {
      await apiFetchJson<ShopProfileDto>('/api/onboarding/shop-profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          upiVpa: !skipUpi && upiVpa.trim() ? upiVpa.trim() : null,
          upiPayeeName: !skipUpi && upiPayee.trim() ? upiPayee.trim() : null,
          onboardingStep: 'FIRST_MAGIC',
        }),
      });
      await fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d));
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'UPI ID format check karein (e.g. name@okaxis)');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F4EE] text-[#111618] px-4 py-6 max-w-md mx-auto lg:max-w-2xl lg:py-12 flex flex-col justify-between lg:justify-center">
      <div className="space-y-5 lg:bg-white lg:rounded-3xl lg:p-8 lg:shadow-xl lg:border lg:border-[#D5D0C5]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BoloKhataLogo size={32} />
            <span className="font-bold text-base text-[#111618]">BoloKhata</span>
          </div>
          <span className="px-3 py-1 rounded-full bg-[#E3F7ED] text-[#044B2D] text-xs font-bold">
            {step === 'VOICE_SHOP' ? 'Step 2 of 3 • Dukaan Setup' : 'Step 3 of 3 • Shop UPI QR'}
          </span>
        </div>

        {step === 'VOICE_SHOP' ? (
          <div className="space-y-4">
            <h1 className="text-2xl font-bold">Apni dukaan ka naam aur kaam boliye</h1>
            <p className="text-[16px] text-[#3D474D]">
              Jaise: <em>&ldquo;Meri Ramesh Bike Point hai, bike mechanic, Bengaluru&rdquo;</em> ya{' '}
              <em>&ldquo;Gupta Kirana Store, Jaipur&rdquo;</em>
            </p>

            <div className="bg-white rounded-[14px] p-5 shadow-card flex flex-col items-center gap-3">
              <button
                type="button"
                disabled={processing}
                onClick={() => (listening ? void handleStopVoiceSetup() : void handleStartVoiceSetup())}
                className={`w-20 h-20 rounded-full text-white flex items-center justify-center shadow-lg ring-4 ring-orange-100 transition-transform ${
                  listening ? 'bg-[#DC2626] scale-110' : 'bg-gradient-to-br from-[#F97316] to-[#C2410C] animate-orb-idle'
                }`}
              >
                <BoloKhataMicEmblem size={50} rupeeColor="#EA580C" />
              </button>
              <div className="text-sm font-bold text-[#111618]">
                {processing
                  ? 'Samajh rahe hain...'
                  : listening
                    ? 'Bolte rahiye... Rokne ke liye tap karein'
                    : 'Mic dabakar boliye (15 sec)'}
              </div>
            </div>

            {errMsg && (
              <div className="p-3 rounded-xl bg-[#FEECEC] text-[#7F1D1D] text-sm font-semibold">
                {errMsg}
              </div>
            )}

            <div className="bg-white rounded-[14px] p-4 shadow-card space-y-3">
              <div className="flex items-center gap-2 font-bold text-sm text-[#3D474D]">
                <Store className="w-4 h-4" />
                <span>Ya Type Karein</span>
              </div>
              <input
                type="text"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="Dukaan ka naam (e.g. Ramesh Bike Point)"
                className="w-full px-3 py-3 rounded-xl border border-[#C9C4B8] text-base font-semibold"
              />
              <select
                value={tradeCategory}
                onChange={(e) => setTradeCategory(e.target.value as TradeCategory)}
                className="w-full px-3 py-3 rounded-xl border border-[#C9C4B8] text-base font-semibold bg-white"
              >
                {Object.entries(TRADE_VERTICAL_CONFIG).map(([key, cfg]) => (
                  <option key={key} value={key}>
                    {cfg.label} ({cfg.primaryVerticalMode === 'SERVICE_JOB_CARDS' ? 'Job Cards + Bills' : 'Stock + Bills'})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Shahar / Ilaka (Optional)"
                className="w-full px-3 py-3 rounded-xl border border-[#C9C4B8] text-base"
              />
              <button
                type="button"
                disabled={processing}
                onClick={handleSaveShopManual}
                className="w-full min-h-[50px] rounded-xl bg-[#0A5C36] text-white font-bold text-base flex items-center justify-center gap-2"
              >
                <span>Aage Badhein</span>
                <ArrowRight className="w-5 h-5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <h1 className="text-2xl font-bold">Counter QR Standee Scan Karein</h1>
            <p className="text-[16px] text-[#3D474D]">
              Apne PhonePe / GPay / Paytm standee ki photo lein — WhatsApp bill aur udhaar reminder
              mein automatic pay link lag jayega.
            </p>

            <input
              ref={qrInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={handleScanQrFile}
            />

            <button
              type="button"
              disabled={processing}
              onClick={() => qrInputRef.current?.click()}
              className="w-full min-h-[60px] rounded-[14px] bg-[#E3F7ED] border-2 border-[#066E43] text-[#044B2D] font-bold text-lg flex items-center justify-center gap-2.5"
            >
              <QrCode className="w-6 h-6" />
              <span>{processing ? 'QR Padh rahe hain...' : 'Shop QR Scan Karein'}</span>
            </button>

            {errMsg && (
              <div className="p-3 rounded-xl bg-[#FEECEC] text-[#7F1D1D] text-sm font-semibold">
                {errMsg}
              </div>
            )}

            <div className="bg-white rounded-[14px] p-4 shadow-card space-y-3">
              <label className="block text-sm font-bold text-[#3D474D]">
                Ya UPI ID Seedha Likhein (Optional)
              </label>
              <input
                type="text"
                value={upiVpa}
                onChange={(e) => setUpiVpa(e.target.value)}
                placeholder="rameshbike@ybl"
                className="w-full px-3 py-3 rounded-xl border border-[#C9C4B8] text-base font-semibold"
              />
              <button
                type="button"
                disabled={processing}
                onClick={() => void handleCompleteOnboarding(false)}
                className="w-full min-h-[52px] rounded-xl bg-[#0A5C36] text-white font-bold text-base flex items-center justify-center gap-2"
              >
                <Check className="w-5 h-5" />
                <span>Save Karein &amp; Shuru Karein</span>
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={() => void handleCompleteOnboarding(true)}
                className="w-full py-2.5 text-sm font-semibold text-[#3D474D] underline"
              >
                Baad mein set karunga (Skip)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
