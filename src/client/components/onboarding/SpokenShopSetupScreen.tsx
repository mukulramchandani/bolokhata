// src/client/components/onboarding/SpokenShopSetupScreen.tsx
import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Mic,
  Pencil,
  QrCode,
  Square,
  Store,
  Upload,
  Volume2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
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
import { BoloKhataLogo } from '../layout/BoloKhataLogo';

interface Props {
  shop: ShopProfileDto;
}

export const SpokenShopSetupScreen: React.FC<Props> = ({ shop }) => {
  const { audioRecorder, cameraBridge, localStore } = usePlatform();
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState<string | null>(null);
  const [shopName, setShopName] = useState(shop.shopName === 'Meri Dukaan' ? '' : shop.shopName);
  const [tradeCategory, setTradeCategory] = useState<TradeCategory>(shop.tradeCategory);
  const [city, setCity] = useState(shop.cityLocality ?? '');
  const [upiVpa, setUpiVpa] = useState(shop.upiVpa ?? '');
  const [upiPayee, setUpiPayee] = useState(shop.upiPayeeName ?? shop.shopName);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Live AR QR Video Scanner + manual fallback sheet
  const [liveQrActive, setLiveQrActive] = useState(false);
  const [showManualSheet, setShowManualSheet] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const qrInputRef = useRef<HTMLInputElement>(null);

  const stopLiveQrCamera = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setLiveQrActive(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) track.stop();
        streamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!liveQrActive || !videoRef.current) return;
    let active = true;
    const videoEl = videoRef.current;

    const interval = window.setInterval(async () => {
      if (!active || !videoEl || videoEl.readyState < 2) return;
      try {
        const scanned = await cameraBridge.scanUpiStandeeFromVideoElement(videoEl);
        if (scanned && active) {
          Earcons.committed();
          setUpiVpa(scanned.upiVpa);
          setUpiPayee(scanned.payeeName);
          appStore.showToast('EMERALD', `QR Auto-Linked: ${scanned.upiVpa}`);
          stopLiveQrCamera();
        }
      } catch {
        // ignore frame error
      }
    }, 350);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [liveQrActive, cameraBridge]);

  const handleStartLiveQrCamera = async () => {
    setErrMsg(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        qrInputRef.current?.click();
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setLiveQrActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      }, 60);
    } catch {
      qrInputRef.current?.click();
    }
  };

  const handlePlayWelcomeVoice = () => {
    audioRecorder.unlockAudioSync();
    void audioRecorder.playTtsPayload({
      mode: 'CLIENT_SPEECH_SYNTHESIS',
      provider: 'client-webspeech',
      locale: shop.preferredLocale,
      spokenText: 'Namaste! Apni dukaan ka naam aur kaam boliye.',
    });
  };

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
      setErrMsg('Mic permission nahi mili — neeche Edit se dukaan naam likh sakte hain.');
      setShowManualSheet(true);
    }
  };

  const handleStopVoiceSetup = async () => {
    if (!listening) return;
    setListening(false);
    const clip = await audioRecorder.stopRecording();
    if (clip.discardedAsShortTap) {
      setErrMsg('Mic dabakar 1–2 second boliye.');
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

      if (res.data.transcript) {
        setLiveTranscript(res.data.transcript);
      }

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
            // fallback
          }
        }
        await audioRecorder.playTtsPayload(ttsToPlay).catch(() => undefined);
      })();

      if (res.data.updatedShopProfile) {
        Earcons.committed();
        setShopName(res.data.updatedShopProfile.shopName);
        setTradeCategory(res.data.updatedShopProfile.tradeCategory);
        setCity(res.data.updatedShopProfile.cityLocality ?? '');
        await localStore.upsertShopProfile(res.data.updatedShopProfile);
        appStore.setState({ shop: res.data.updatedShopProfile });
      } else {
        setErrMsg(`Suna: "${res.data.transcript}" — Edit par tap karke confirm kar sakte hain.`);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Voice setup fail hua — Edit se save karein.');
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
        setErrMsg('QR code saaf nahi dikha — dobara photo lein ya UPI ID likhein.');
        return;
      }
      Earcons.committed();
      setUpiVpa(scanned.upiVpa);
      setUpiPayee(scanned.payeeName);
      appStore.showToast('EMERALD', `Auto-Linked UPI: ${scanned.upiVpa}`);
    } catch {
      setErrMsg('QR scan fail hua.');
    } finally {
      setProcessing(false);
    }
  };

  const handleLaunchCounter = async () => {
    const resolvedShopName = shopName.trim() || (shop.shopName !== 'Meri Dukaan' ? shop.shopName : 'Meri Dukaan');
    setProcessing(true);
    setErrMsg(null);
    stopLiveQrCamera();
    try {
      await apiFetchJson<ShopProfileDto>('/api/onboarding/shop-profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopName: resolvedShopName.length >= 2 ? resolvedShopName : 'Meri Dukaan',
          tradeCategory,
          cityLocality: city.trim() || null,
          upiVpa: upiVpa.trim() || null,
          upiPayeeName: upiPayee.trim() || resolvedShopName,
          onboardingStep: 'FIRST_MAGIC',
        }),
      });
      await fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d));
    } catch (err) {
      setErrMsg(
        err instanceof Error ? err.message : 'Profile ya UPI ID format check karein (e.g. shop@ybl)'
      );
    } finally {
      setProcessing(false);
    }
  };

  const tradeCfg = TRADE_VERTICAL_CONFIG[tradeCategory];
  const isServiceTrade = tradeCfg.primaryVerticalMode === 'SERVICE_JOB_CARDS';
  const modulePills = isServiceTrade
    ? ['Voice Billing', '4-Stage Job Cards', 'Parts Stock']
    : ['Voice Billing', 'Walk & Talk Stock', 'Udhaar Khata'];

  return (
    <div className="min-h-[100dvh] w-full overflow-x-clip bg-[#F2F5FA] text-[#0F172A]">
      <div className="max-w-md w-full mx-auto min-h-[100dvh] overflow-x-clip ambient-mesh-cyan flex flex-col justify-between px-4 pt-[calc(env(safe-area-inset-top,0px)+14px)] pb-[max(env(safe-area-inset-bottom,0px),16px)] pl-[max(env(safe-area-inset-left,0px),16px)] pr-[max(env(safe-area-inset-right,0px),16px)] gap-3.5">
        {/* Top Obsidian AI Voice Capsule */}
        <header
          onClick={handlePlayWelcomeVoice}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && handlePlayWelcomeVoice()}
          className="obsidian-glass rounded-full px-4 py-2.5 flex items-center justify-between gap-2 border border-[#CBD5E1]/25 cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Volume2 className="w-4 h-4 text-[#00E5FF] shrink-0" />
            <span className="text-[13px] font-medium text-[#F8FAFC] truncate">
              &ldquo;Namaste! Apni dukaan ka naam aur kaam boliye...&rdquo;
            </span>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            <span className="w-1 h-3 bg-[#00E5FF] rounded-full wave-bar" />
            <span
              className="w-1 h-5 bg-[#00F5A0] rounded-full wave-bar"
              style={{ animationDelay: '0.12s' }}
            />
            <span
              className="w-1 h-2.5 bg-[#00E5FF] rounded-full wave-bar"
              style={{ animationDelay: '0.24s' }}
            />
            <span
              className="w-1 h-4 bg-[#00F5A0] rounded-full wave-bar"
              style={{ animationDelay: '0.36s' }}
            />
          </div>
        </header>

        <main className="flex flex-col gap-3 my-auto">
          {/* Streaming User Voice Transcript Card */}
          <section className="frosted-alabaster rounded-[24px] p-4 border border-[#DCE4F0] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    listening ? 'bg-[#FF512F] animate-ping' : 'bg-[#10B981]'
                  }`}
                />
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#047857]">
                  {processing
                    ? 'AI Materializing Shop...'
                    : listening
                      ? 'Listening Now...'
                      : 'Live Voice Transcript'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowManualSheet(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E8EEF7] border border-[#DCE4F0] text-[11px] font-bold text-[#0F172A]"
              >
                <Pencil className="w-3 h-3 text-[#047857]" />
                <span>Edit</span>
              </button>
            </div>
            <p className="text-[18px] font-semibold leading-[25px] text-[#0F172A]">
              {liveTranscript
                ? `"${liveTranscript}"`
                : shopName
                  ? `"${shopName} — ${tradeCfg.label}${city ? `, ${city}` : ''}"`
                  : '"Meri Ramesh Bike Point hai, two-wheeler mechanic, Bengaluru"'}
            </p>
          </section>

          {/* Self-Assembling Holographic Shop Identity Card */}
          <motion.section
            layout
            className="obsidian-glass rounded-[24px] p-4 border-2 border-[#00E5FF] text-[#F8FAFC] flex flex-col gap-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <BoloKhataLogo size={42} className="border border-white/25 rounded-full" />
                <div className="min-w-0">
                  <h1 className="font-display text-[20px] font-bold text-[#F8FAFC] truncate leading-tight">
                    {shopName || 'Meri Dukaan'}
                  </h1>
                  <p className="text-[12px] font-medium text-[#94A3B8] truncate">
                    {(city || 'Bharat') + ' • ' + tradeCfg.label}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#111827] border border-[#00E5FF] text-[11px] font-bold text-[#00E5FF] shrink-0">
                {isServiceTrade ? (
                  <Wrench className="w-3 h-3" />
                ) : (
                  <Store className="w-3 h-3" />
                )}
                <span>{isServiceTrade ? 'Service Billing' : 'Retail Billing'}</span>
              </span>
            </div>

            {/* Staggered Module Pills Snapping ON */}
            <div className="flex flex-wrap items-center gap-1.5">
              {modulePills.map((mod, idx) => (
                <motion.span
                  key={mod}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.06 }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[11px] font-bold"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  <span>{mod}</span>
                </motion.span>
              ))}
            </div>
          </motion.section>

          {/* Embedded AR Counter UPI QR Scanner Card */}
          <section className="frosted-alabaster rounded-[24px] p-3.5 border border-[#DCE4F0] flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                AR Counter UPI QR Scan
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[11px] font-bold">
                <Zap className="w-3 h-3" />
                <span>Zero Typing</span>
              </span>
            </div>

            <input
              ref={qrInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => void handleScanQrFile(e)}
            />

            <div className="relative rounded-[18px] overflow-hidden border-2 border-[#00E5FF] h-40 bg-[#080C14]">
              {liveQrActive ? (
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-2 px-4 text-center bg-[radial-gradient(circle_at_50%_50%,rgba(0,229,255,0.16),rgba(8,12,20,0.96))]">
                  <QrCode className="w-9 h-9 text-[#00E5FF]" />
                  <div className="flex items-center gap-2 flex-wrap justify-center">
                    <button
                      type="button"
                      onClick={() => void handleStartLiveQrCamera()}
                      className="px-3 py-1.5 rounded-full bg-[#047857] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Live AR Scan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => qrInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-full bg-[#111827] border border-white/20 text-[#F8FAFC] text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Photo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowManualSheet(true)}
                      className="px-3 py-1.5 rounded-full bg-[#111827] border border-white/20 text-[#94A3B8] text-xs font-bold cursor-pointer"
                    >
                      Type UPI
                    </button>
                  </div>
                </div>
              )}

              {/* AR Laser Reticle Overlay */}
              <div className="absolute inset-2.5 border border-[#00E5FF]/80 rounded-[12px] pointer-events-none flex items-end justify-center p-1.5">
                <div className="obsidian-glass px-3 py-1 rounded-full flex items-center gap-1.5 pointer-events-auto">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      upiVpa ? 'bg-[#10B981]' : 'bg-[#00E5FF]'
                    }`}
                  />
                  <span className="text-[11px] font-bold text-[#00F5A0] truncate max-w-[230px]">
                    {upiVpa ? `Auto-Linked UPI: ${upiVpa}` : 'GPay / PhonePe / Paytm Standee'}
                  </span>
                  {liveQrActive && (
                    <button
                      type="button"
                      onClick={stopLiveQrCamera}
                      className="ml-1 text-[#F8FAFC]"
                      aria-label="Stop QR camera"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {errMsg && (
            <div className="p-2.5 rounded-[16px] bg-[#FFE4E6] text-[#881337] text-xs font-bold border border-[#F43F5E]/40">
              {errMsg}
            </div>
          )}
        </main>

        {/* Bottom 64px Sonic Orb + Launch Shop Counter */}
        <footer className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            disabled={processing}
            onClick={() => (listening ? void handleStopVoiceSetup() : void handleStartVoiceSetup())}
            aria-label="Voice Microphone Setup"
            className={`w-16 h-16 shrink-0 rounded-full flex items-center justify-center active:scale-95 transition-transform cursor-pointer ${
              listening
                ? 'liquid-orb-solar text-[#F8FAFC]'
                : 'liquid-orb-emerald text-[#080C14] animate-orb-idle'
            }`}
          >
            {listening ? <Square className="w-6 h-6 fill-current" /> : <Mic className="w-7 h-7" />}
          </button>

          <button
            type="button"
            disabled={processing}
            onClick={() => void handleLaunchCounter()}
            className="flex-1 min-h-[56px] px-5 rounded-full bg-[#047857] text-white flex items-center justify-center gap-2 shadow-lg active:scale-[0.97] transition-transform disabled:opacity-60 cursor-pointer"
          >
            <span className="text-[14px] font-semibold">
              {processing ? 'Launching...' : 'Launch Shop Counter'}
            </span>
            <ArrowRight className="w-4 h-4 text-[#00F5A0]" />
          </button>
        </footer>

        {/* Quick Edit / Fallback Sheet */}
        <AnimatePresence>
          {showManualSheet && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 bg-[#080C14]/70 backdrop-blur-xs flex items-end justify-center"
            >
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ duration: 0.28, ease: [0.2, 0, 0, 1] }}
                className="w-full max-w-md obsidian-glass rounded-t-[28px] border-t border-[#00E5FF]/50 p-5 pb-[max(env(safe-area-inset-bottom,0px),20px)] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-16px)] overflow-y-auto text-[#F8FAFC] space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-display text-lg font-bold">Dukaan Details</span>
                  <button
                    type="button"
                    onClick={() => setShowManualSheet(false)}
                    className="w-9 h-9 rounded-full bg-[#111827] border border-white/15 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <input
                  type="text"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="Dukaan ka naam (e.g. Ramesh Bike Point)"
                  className="w-full px-4 py-3 rounded-full bg-[#111827] border border-white/20 text-sm font-semibold text-[#F8FAFC] outline-none"
                />
                <select
                  value={tradeCategory}
                  onChange={(e) => setTradeCategory(e.target.value as TradeCategory)}
                  className="w-full px-4 py-3 rounded-full bg-[#111827] border border-white/20 text-sm font-semibold text-[#F8FAFC] outline-none"
                >
                  {Object.entries(TRADE_VERTICAL_CONFIG).map(([key, cfg]) => (
                    <option key={key} value={key}>
                      {cfg.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Shahar / Ilaka (Optional)"
                  className="w-full px-4 py-3 rounded-full bg-[#111827] border border-white/20 text-sm text-[#F8FAFC] outline-none"
                />
                <input
                  type="text"
                  value={upiVpa}
                  onChange={(e) => setUpiVpa(e.target.value)}
                  placeholder="Shop UPI ID (e.g. rameshbike@ybl)"
                  className="w-full px-4 py-3 rounded-full bg-[#111827] border border-[#00E5FF]/40 text-sm font-semibold text-[#F8FAFC] outline-none"
                />

                <button
                  type="button"
                  onClick={() => setShowManualSheet(false)}
                  className="w-full min-h-[50px] rounded-full bg-[#047857] text-white font-bold text-sm"
                >
                  Done
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
