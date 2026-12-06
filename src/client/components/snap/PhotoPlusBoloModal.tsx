// src/client/components/snap/PhotoPlusBoloModal.tsx
import React, { useEffect, useReducer, useRef, useState } from 'react';
import {
  Camera,
  Flashlight,
  ImagePlus,
  Loader2,
  RefreshCw,
  ScanLine,
  Sparkles,
  X,
} from 'lucide-react';
import { BoloKhataMicEmblem } from '../layout/BoloKhataLogo';
import type { SnapAnalyzeResponseDto } from '@shared/contracts';
import { formatIstTimeLabel, getCurrentIstDate } from '@shared/istDate';
import { generateUlid } from '@shared/ulid';
import { usePlatform } from '../../adapters/PlatformProvider';
import { Earcons } from '../../adapters/media/earconsAndHaptics';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';
import { transitionSnapComposer } from '../../state/snapComposerMachine';
import { VerifyStockInSheet } from '../inventory/VerifyStockInSheet';
import { MathMismatchReviewSheet } from './MathMismatchReviewSheet';

interface Props {
  onClose: () => void;
}

const ROLE_HINTS = [
  { id: 'AUTO' as const, label: 'Auto AI' },
  { id: 'CUSTOMER_KACCHA_BILL' as const, label: 'Grahak Parchi' },
  { id: 'SUPPLIER_STOCK_IN' as const, label: 'Supplier Maal' },
];

export const PhotoPlusBoloModal: React.FC<Props> = ({ onClose }) => {
  const { audioRecorder, cameraBridge, localStore, syncCoordinator } = usePlatform();
  const { shop, focusedPartyId } = useAppState();

  const [state, dispatch] = useReducer(transitionSnapComposer, { phase: 'CAMERA_ACTIVE' });
  const [roleHint, setRoleHint] = useState<'AUTO' | 'CUSTOMER_KACCHA_BILL' | 'SUPPLIER_STOCK_IN'>(
    'AUTO',
  );
  const [recordedVoice, setRecordedVoice] = useState<{ blob: Blob; mimeType: string } | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);

  const cameraFileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopLiveCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setTorchOn(false);
  };

  useEffect(() => {
    if (state.phase !== 'CAMERA_ACTIVE') {
      stopLiveCamera();
      return;
    }
    let cancelled = false;
    setCameraError(false);

    const startCamera = () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError(true);
        return;
      }

      void navigator.mediaDevices
        .getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 1600 } },
          audio: false,
        })
        .then((stream) => {
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          streamRef.current = stream;
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
          }
        })
        .catch(() => {
          if (!cancelled) setCameraError(true);
        });
    };

    startCamera();

    // iOS Safari ends backgrounded MediaStream tracks when switching to Photos/Camera and cancelling back
    const handleVisibility = () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      const track = streamRef.current?.getVideoTracks()[0];
      if (!track || track.readyState === 'ended') {
        stopLiveCamera();
        startCamera();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      stopLiveCamera();
    };
  }, [state.phase]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const nextTorch = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: nextTorch } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(nextTorch);
    } catch {
      appStore.showToast('AMBER', 'Is camera par flash control available nahi hai.');
    }
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) {
      cameraFileRef.current?.click();
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1080;
    canvas.height = video.videoHeight || 1440;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const previewUrl = URL.createObjectURL(blob);
        dispatch({ type: 'PHOTO_SELECTED', file: blob, previewUrl });
      },
      'image/jpeg',
      0.92,
    );
  };

  const clearInputBeforePick = (e: React.MouseEvent<HTMLInputElement>) => {
    e.currentTarget.value = '';
  };

  const onFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size === 0) {
      const msg = 'Selected photo empty hai ya read nahi ho paya — koi aur photo chunein.';
      setErrorMsg(msg);
      appStore.showToast('CRIMSON', msg);
      return;
    }
    setErrorMsg(null);
    setPreviewError(false);
    const previewUrl = URL.createObjectURL(file);
    dispatch({ type: 'PHOTO_SELECTED', file, previewUrl });
  };

  const startVoiceOverlay = async () => {
    if (state.phase !== 'PHOTO_CAPTURED_HOLD_MIC_READY') return;
    const rawFile = state.rawFile;
    const previewUrl = state.previewUrl;
    setErrorMsg(null);
    try {
      audioRecorder.unlockAudioSync();
      dispatch({ type: 'START_VOICE_CONTEXT' });
      await audioRecorder.startRecording({
        onRmsTick: (rmsDb) => dispatch({ type: 'VOICE_CONTEXT_RMS', rmsDb }),
        onAutoStop: () => {
          void stopVoiceAndUpload();
        },
      });
    } catch {
      const msg = 'Mic permission blocked hai — seedha "Scan & Audit Math" dabayein.';
      setErrorMsg(msg);
      appStore.showToast('AMBER', msg);
      dispatch({ type: 'PHOTO_SELECTED', file: rawFile, previewUrl });
    }
  };

  const stopVoiceAndUpload = async () => {
    if (state.phase !== 'RECORDING_3S_CONTEXT') return;
    const rawFile = state.rawFile;
    const previewUrl = state.previewUrl;
    try {
      const clip = await audioRecorder.stopRecording();
      if (clip) {
        setRecordedVoice({ blob: clip.blob, mimeType: clip.mimeType });
        await submitPhotoAnalysis(clip);
        return;
      }
    } catch {
      // Fall back safely below
    }
    dispatch({ type: 'PHOTO_SELECTED', file: rawFile, previewUrl });
  };

  const submitPhotoAnalysis = async (voiceClipOverride?: { blob: Blob; mimeType: string } | null) => {
    if (
      state.phase !== 'PHOTO_CAPTURED_HOLD_MIC_READY' &&
      state.phase !== 'RECORDING_3S_CONTEXT'
    ) {
      return;
    }
    const rawFile = state.rawFile;
    const previewUrl = state.previewUrl;
    setErrorMsg(null);
    dispatch({ type: 'START_COMPRESSION' });

    try {
      const compressed = await cameraBridge.compressShopPhotoUnder300KB(rawFile);
      const activeAudio = voiceClipOverride ?? recordedVoice;
      const idempotencyKey = generateUlid();
      const businessDateIst = getCurrentIstDate();

      if (!navigator.onLine) {
        if (shop) {
          Earcons.offlineQueued();
          await syncCoordinator.enqueueAndTryFlush({
            idempotencyKey,
            shopId: shop.id,
            opType: 'SNAP_ANALYZE',
            businessDateIst,
            createdAtMs: Date.now(),
            imageBlob: compressed.blob,
            imageMimeType: compressed.mimeType,
            audioBlob: activeAudio?.blob,
            audioMimeType: activeAudio?.mimeType,
            jsonPayload: {
              documentRoleHint: roleHint,
              focusedPartyId,
            },
            optimisticLabel: `Parchi Photo — ${formatIstTimeLabel(Date.now())}`,
            status: 'PENDING',
            retryCount: 0,
            nextRetryAtMs: Date.now(),
          });
          appStore.showToast('AMBER', 'Parchi offline queue mein save ho gayi.');
        }
        onClose();
        return;
      }

      dispatch({ type: 'START_UPLOAD' });
      const fd = new FormData();
      const imgFileName = compressed.mimeType === 'image/webp' ? 'bill.webp' : 'bill.jpg';
      fd.append('image', compressed.blob, imgFileName);
      if (activeAudio) {
        fd.append('audio', activeAudio.blob, 'voice-note.webm');
      }
      fd.append(
        'meta',
        JSON.stringify({
          idempotencyKey,
          businessDateIst,
          documentRoleHint: roleHint,
          focusedPartyId,
          offlineReplayed: false,
        }),
      );

      const res = await apiFetchJson<SnapAnalyzeResponseDto>('/api/snap/analyze', {
        method: 'POST',
        body: fd,
      });

      if (res.data.autoCommitted && res.data.committedTransaction) {
        Earcons.committed();
        appStore.applySnapAutoCommitted(res.data);
        appStore.showToast(
          res.data.hasGrandTotalMismatch ? 'AMBER' : 'EMERALD',
          res.data.tts.spokenText || 'Parchi bill save ho gaya!',
        );
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
        void audioRecorder.playTtsPayload(res.data.tts);
        dispatch({ type: 'CLOSE_RESET' });
        onClose();
        return;
      }

      if (res.data.documentRole === 'SUPPLIER_STOCK_IN' && res.data.stagingRecord) {
        Earcons.verifyStaging();
      } else if (res.data.hasGrandTotalMismatch) {
        Earcons.clarification();
      } else {
        Earcons.committed();
      }
      dispatch({ type: 'ANALYZE_SUCCEEDED', analysis: res.data });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Parchi padh nahi paaye, dobara try karein.';
      setErrorMsg(msg);
      appStore.showToast('CRIMSON', msg);
      dispatch({ type: 'ANALYZE_FAILED', file: rawFile, previewUrl });
    }
  };

  if (state.phase === 'MATH_MISMATCH_SHEET') {
    return (
      <MathMismatchReviewSheet
        analysis={state.analysis}
        onClose={() => {
          dispatch({ type: 'CLOSE_RESET' });
          onClose();
        }}
      />
    );
  }

  if (state.phase === 'STOCK_IN_VERIFY_SHEET') {
    return (
      <VerifyStockInSheet
        staging={state.staging}
        onClose={() => {
          dispatch({ type: 'CLOSE_RESET' });
          onClose();
        }}
      />
    );
  }

  const orbScale =
    state.phase === 'RECORDING_3S_CONTEXT'
      ? Math.max(1, Math.min(1.24, 1 + (state.rmsDb + 45) / 100))
      : 1;

  return (
    <div data-snap-modal-open="true" className="fixed inset-0 z-50 bg-[#080C14] flex justify-center">
      <div className="relative w-full max-w-md h-[100dvh] flex flex-col justify-between overflow-hidden text-white">
        {/* Top AR Vision Status Header (Safe-Area Protected) */}
        <header className="relative z-20 flex items-center justify-between px-4 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-2 bg-gradient-to-b from-[#080C14] via-[#080C14]/85 to-transparent">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AR scanner"
            className="w-10 h-10 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-white"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="px-3.5 py-1.5 rounded-full bg-[#00E5FF]/15 border border-[#00E5FF]/35 flex items-center gap-1.5">
            <ScanLine className="w-3.5 h-3.5 text-[#00E5FF]" />
            <span className="font-mono text-[10px] font-bold tracking-wider uppercase text-[#00E5FF]">
              AR Vision • Photo + Bolo
            </span>
          </div>

          {state.phase === 'CAMERA_ACTIVE' ? (
            <button
              type="button"
              onClick={() => void toggleTorch()}
              aria-label="Toggle flash"
              className={`w-10 h-10 rounded-full border flex items-center justify-center transition-all ${
                torchOn
                  ? 'bg-[#FF9900] border-[#FF9900] text-[#080C14] shadow-[0_0_16px_rgba(255,153,0,0.6)]'
                  : 'bg-white/10 border-white/15 text-slate-200'
              }`}
            >
              <Flashlight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setPreviewError(false);
                dispatch({ type: 'OPEN_CAMERA' });
              }}
              aria-label="Retake photo"
              className="w-10 h-10 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-slate-200"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          )}
        </header>

        {/* Center AR Reticle Viewport */}
        <div className="relative flex-1 mx-3 my-1 rounded-[28px] overflow-hidden border border-[#00E5FF]/30 bg-black flex items-center justify-center">
          {state.phase === 'CAMERA_ACTIVE' ? (
            cameraError ? (
              <div className="text-center px-6 space-y-4">
                <div className="w-16 h-16 rounded-3xl bg-[#00E5FF]/10 border border-[#00E5FF]/30 flex items-center justify-center mx-auto text-[#00E5FF]">
                  <Camera className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                  <div className="font-display text-lg font-bold text-white">
                    Parchi Photo Upload Karein
                  </div>
                  <p className="text-xs text-slate-400">
                    Camera preview browser mein blocked hai — phone camera ya gallery se photo chunein.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <label className="relative overflow-hidden px-5 py-3.5 rounded-full bg-gradient-to-r from-[#00E5FF] to-[#3B82F6] text-[#080C14] font-bold text-sm inline-flex items-center gap-2 shadow-lg cursor-pointer select-none active:scale-95 transition-transform">
                    <input
                      type="file"
                      accept="image/*"
                      onClick={clearInputBeforePick}
                      onChange={onFilePicked}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      aria-label="Gallery ya Photos se Parchi photo chunein"
                    />
                    <ImagePlus className="w-4 h-4 pointer-events-none" />
                    <span className="pointer-events-none">Gallery / Photos Se Chunein</span>
                  </label>
                  <label
                    htmlFor="parchi-camera-input"
                    className="px-4 py-3.5 rounded-full bg-white/10 border border-white/20 text-white font-bold text-sm inline-flex items-center gap-2 cursor-pointer select-none active:scale-95 transition-transform"
                  >
                    <Camera className="w-4 h-4 text-[#00E5FF] pointer-events-none" />
                    <span className="pointer-events-none">Camera Kholein</span>
                  </label>
                </div>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                {/* Neon Electric Cyan-Indigo Corner Reticles & Live Sweeping Laser */}
                <div className="pointer-events-none absolute inset-6">
                  <span className="absolute top-0 left-0 w-7 h-7 border-t-2 border-l-2 border-[#00E5FF] rounded-tl-xl animate-pulse" />
                  <span className="absolute top-0 right-0 w-7 h-7 border-t-2 border-r-2 border-[#00E5FF] rounded-tr-xl animate-pulse" />
                  <span className="absolute bottom-0 left-0 w-7 h-7 border-b-2 border-l-2 border-[#6366F1] rounded-bl-xl animate-pulse" />
                  <span className="absolute bottom-0 right-0 w-7 h-7 border-b-2 border-r-2 border-[#6366F1] rounded-br-xl animate-pulse" />
                  <div className="animate-ar-scan absolute left-2 right-2 h-0.5 bg-gradient-to-r from-transparent via-[#00E5FF] to-transparent shadow-[0_0_14px_rgba(0,229,255,0.9)]" />
                </div>
                <div className="pointer-events-none absolute bottom-4 left-4 right-4 text-center">
                  <span className="inline-block px-3.5 py-1.5 rounded-full bg-[#080C14]/80 border border-white/15 text-[11px] font-medium text-slate-200">
                    Kaccha bill, khata page ya supplier parchi frame mein rakho
                  </span>
                </div>
              </>
            )
          ) : null}
          {(state.phase === 'PHOTO_CAPTURED_HOLD_MIC_READY' ||
            state.phase === 'RECORDING_3S_CONTEXT' ||
            state.phase === 'COMPRESSING_IMAGE' ||
            state.phase === 'UPLOADING_MULTIMODAL') && (
            <div className="relative w-full h-full flex items-center justify-center bg-black">
              {previewError ? (
                <div className="text-center px-6 space-y-2">
                  <ImagePlus className="w-10 h-10 text-[#00E5FF] mx-auto" />
                  <div className="text-sm font-semibold text-white">Parchi Photo Chuna Gaya</div>
                  <p className="text-xs text-slate-400">
                    Neeche &ldquo;Scan &amp; Audit Math&rdquo; dabayein
                  </p>
                </div>
              ) : (
                <img
                  src={state.previewUrl}
                  alt="Captured parchi"
                  className="w-full h-full object-contain"
                  onError={() => setPreviewError(true)}
                />
              )}
              {(state.phase === 'COMPRESSING_IMAGE' || state.phase === 'UPLOADING_MULTIMODAL') && (
                <div className="absolute inset-0 bg-[#080C14]/75 backdrop-blur-sm flex flex-col items-center justify-center gap-3 px-6 text-center">
                  <Loader2 className="w-10 h-10 text-[#00E5FF] animate-spin" />
                  <div className="font-display text-base font-bold text-white">
                    {state.phase === 'COMPRESSING_IMAGE'
                      ? 'Photo optimize ho raha hai (<300 KB)...'
                      : 'AI Vision Parchi & Math Audit chal raha hai...'}
                  </div>
                  <p className="text-xs text-[#00E5FF]">Handwritten items &amp; total verify ho rahe hain</p>
                </div>
              )}
            </div>
          )}

        </div>

        {/* Bottom AR Control / Fusion Deck (Safe-Area Protected) */}
        <div className="relative z-20 px-4 pt-2 pb-[max(env(safe-area-inset-bottom,0px),20px)] space-y-3 bg-gradient-to-t from-[#080C14] via-[#080C14]/95 to-transparent">
          {/* Direct Hardware Camera Input Fallback (accessible without display:none for iOS Safari/PWA) */}
          <input
            id="parchi-camera-input"
            ref={cameraFileRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only opacity-0"
            onClick={clearInputBeforePick}
            onChange={onFilePicked}
          />

          {errorMsg && (
            <div
              role="alert"
              className="rounded-2xl bg-[#E11D48]/25 border border-[#E11D48]/70 px-3.5 py-2.5 text-xs text-rose-100 flex items-start justify-between gap-2"
            >
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-rose-200 hover:text-white shrink-0 font-bold leading-none px-1"
                aria-label="Dismiss error"
              >
                ✕
              </button>
            </div>
          )}

          {/* Role Selector Pills */}
          <div className="flex items-center justify-center gap-1.5">
            {ROLE_HINTS.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRoleHint(r.id)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-all ${
                  roleHint === r.id
                    ? 'bg-[#00E5FF] text-[#080C14] shadow-[0_0_14px_rgba(0,229,255,0.4)]'
                    : 'bg-white/10 text-slate-300 border border-white/10'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          {state.phase === 'CAMERA_ACTIVE' ? (
            <div className="flex items-center justify-between px-4">
              <label className="relative overflow-hidden px-3 py-2 rounded-2xl bg-white/10 border border-white/15 flex flex-col items-center justify-center gap-0.5 text-slate-200 hover:bg-white/15 active:scale-95 transition-transform cursor-pointer select-none">
                <input
                  type="file"
                  accept="image/*"
                  onClick={clearInputBeforePick}
                  onChange={onFilePicked}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  aria-label="Choose from gallery"
                />
                <ImagePlus className="w-5 h-5 text-[#00E5FF] pointer-events-none" />
                <span className="text-[10px] font-bold leading-none pointer-events-none">Gallery</span>
              </label>

              <button
                type="button"
                onClick={handleCaptureFrame}
                aria-label="Capture photo"
                className="w-[74px] h-[74px] rounded-full p-1 bg-gradient-to-tr from-[#00E5FF] via-[#3B82F6] to-[#6366F1] shadow-[0_0_28px_rgba(0,229,255,0.45)] active:scale-95 transition-transform"
              >
                <span className="w-full h-full rounded-full bg-white flex items-center justify-center text-[#080C14]">
                  <Camera className="w-7 h-7" />
                </span>
              </button>

              <div className="w-12 text-right font-mono text-[10px] text-slate-400">
                AUTO
                <br />
                &lt;300KB
              </div>
            </div>
          ) : (
            (state.phase === 'PHOTO_CAPTURED_HOLD_MIC_READY' ||
              state.phase === 'RECORDING_3S_CONTEXT') && (
              <div className="obsidian-glass rounded-3xl p-4 space-y-3 border border-white/15">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#FF9900] flex items-center gap-1">
                      <Sparkles className="w-3 h-3" /> Photo + Bolo Fusion
                    </div>
                    <p className="text-xs text-slate-200 mt-0.5 leading-snug">
                      {state.phase === 'RECORDING_3S_CONTEXT'
                        ? 'Sun rahe hain... Grahak naam ya cash/udhaar bolein!'
                        : 'Mic dabake bolein (e.g. "Isko Sharma ji ke udhaar mein daal do")'}
                    </p>
                  </div>

                  {/* 76px Solar-Vermilion Hold-to-Speak Orb */}
                  <button
                    type="button"
                    onPointerDown={() => void startVoiceOverlay()}
                    onPointerUp={() => void stopVoiceAndUpload()}
                    onPointerCancel={() => void stopVoiceAndUpload()}
                    style={{ transform: `scale(${orbScale})` }}
                    className={`w-[72px] h-[72px] rounded-full shrink-0 flex flex-col items-center justify-center font-bold text-[10px] text-white transition-transform select-none ${
                      state.phase === 'RECORDING_3S_CONTEXT'
                        ? 'liquid-orb-solar ring-4 ring-[#FF512F]/40'
                        : 'liquid-orb-solar'
                    }`}
                  >
                    <BoloKhataMicEmblem size={28} rupeeColor="#DD2476" />
                    <span className="mt-0.5">{state.phase === 'RECORDING_3S_CONTEXT' ? 'Bolein...' : 'Hold Mic'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void submitPhotoAnalysis(null)}
                  className="w-full py-3.5 rounded-full bg-gradient-to-r from-[#00E5FF] to-[#00F5A0] text-[#080C14] font-bold text-sm flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-transform"
                >
                  <ScanLine className="w-4 h-4" />
                  <span>Scan &amp; Audit Math</span>
                </button>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
};
