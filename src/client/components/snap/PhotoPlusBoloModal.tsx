// src/client/components/snap/PhotoPlusBoloModal.tsx
import React, { useReducer, useRef, useState } from 'react';
import { Camera, X, Loader2, Upload } from 'lucide-react';
import { BoloKhataMicEmblem } from '../layout/BoloKhataLogo';
import type { SnapAnalyzeResponseDto } from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate, formatIstTimeLabel } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import { Earcons } from '../../adapters/media/earconsAndHaptics';
import { transitionSnapComposer } from '../../state/snapComposerMachine';
import { apiFetchJson, appStore, useAppState } from '../../state/appStore';
import { MathMismatchReviewSheet } from './MathMismatchReviewSheet';

interface Props {
  onClose: () => void;
}

export const PhotoPlusBoloModal: React.FC<Props> = ({ onClose }) => {
  const { audioRecorder, cameraBridge, syncCoordinator } = usePlatform();
  const { shop, focusedPartyId, isOnline } = useAppState();
  const [snapState, dispatch] = useReducer(transitionSnapComposer, { phase: 'OPEN_CAMERA' as never });
  const [roleHint, setRoleHint] = useState<'AUTO' | 'CUSTOMER_KACCHA_BILL' | 'SUPPLIER_STOCK_IN'>('AUTO');
  const [voiceClip, setVoiceClip] = useState<{ blob: Blob; mimeType: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Initialize into CAMERA_ACTIVE cleanly
  const phase = (snapState as { phase: string }).phase === 'OPEN_CAMERA' ? 'CAMERA_ACTIVE' : snapState.phase;

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const previewUrl = URL.createObjectURL(file);
    dispatch({ type: 'PHOTO_SELECTED', file, previewUrl });
  };

  const handleHoldVoiceStart = async () => {
    audioRecorder.unlockAudioSync();
    Earcons.listening();
    dispatch({ type: 'START_VOICE_CONTEXT' });
    try {
      await audioRecorder.startRecording({
        onRmsTick: (rmsDb) => dispatch({ type: 'VOICE_CONTEXT_RMS', rmsDb }),
        onAutoStop: () => {
          void handleHoldVoiceEnd();
        },
      });
    } catch {
      appStore.showToast('AMBER', 'Mic unavailable — photo seedha scan karein.');
    }
  };

  const handleHoldVoiceEnd = async () => {
    if (snapState.phase !== 'RECORDING_3S_CONTEXT') return;
    const clip = await audioRecorder.stopRecording();
    if (!clip.discardedAsShortTap) {
      setVoiceClip({ blob: clip.blob, mimeType: clip.mimeType });
    }
    await runAnalyze(snapState.rawFile, clip.discardedAsShortTap ? null : { blob: clip.blob, mimeType: clip.mimeType });
  };

  const runAnalyze = async (
    rawFile: File | Blob,
    audioOverride?: { blob: Blob; mimeType: string } | null
  ) => {
    if (!shop) return;
    dispatch({ type: 'START_COMPRESSION' });
    try {
      const compressed = await cameraBridge.compressShopPhotoUnder300KB(rawFile);
      const idempotencyKey = generateUlid();
      const businessDateIst = getCurrentIstDate();
      const activeAudio = audioOverride !== undefined ? audioOverride : voiceClip;

      if (!isOnline) {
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
        onClose();
        return;
      }

      dispatch({ type: 'START_UPLOAD' });
      const fd = new FormData();
      fd.append('image', compressed.blob, 'parchi.webp');
      if (activeAudio) {
        fd.append('audio', activeAudio.blob, 'context.webm');
      }
      fd.append(
        'meta',
        JSON.stringify({
          idempotencyKey,
          businessDateIst,
          documentRoleHint: roleHint,
          focusedPartyId,
          offlineReplayed: false,
        })
      );

      const res = await apiFetchJson<SnapAnalyzeResponseDto>('/api/snap/analyze', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: fd,
      });

      if (res.data.hasGrandTotalMismatch || res.data.stagingRecord) {
        Earcons.verifyStaging();
      } else {
        Earcons.committed();
      }
      void audioRecorder.playTtsPayload(res.data.tts);

      if (res.data.documentRole === 'SUPPLIER_STOCK_IN' && res.data.stagingRecord) {
        appStore.setState({ verifyStagingSheetId: res.data.stagingRecord.id });
        appStore.showToast('AMBER', 'Supplier bill Verify Stock-In queue mein add hua.');
        onClose();
        return;
      }

      dispatch({ type: 'ANALYZE_SUCCEEDED', analysis: res.data });
    } catch (err) {
      appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Parchi scan fail hua');
      onClose();
    }
  };

  if (snapState.phase === 'MATH_MISMATCH_SHEET') {
    return (
      <MathMismatchReviewSheet
        analysis={snapState.analysis}
        onClose={() => {
          dispatch({ type: 'CLOSE_RESET' });
          onClose();
        }}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end md:items-center justify-center md:p-6">
      <div className="w-full max-w-md md:max-w-lg bg-white rounded-t-2xl md:rounded-2xl md:shadow-2xl p-4 md:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Snap-to-Khata (Photo + Bolo)</h2>
          <button type="button" onClick={onClose} className="p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={handleFilePicked}
        />

        {phase === 'CAMERA_ACTIVE' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['AUTO', 'Auto Detect'],
                  ['CUSTOMER_KACCHA_BILL', 'Kaccha Bill'],
                  ['SUPPLIER_STOCK_IN', 'Supplier Bill'],
                ] as const
              ).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setRoleHint(code)}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    roleHint === code
                      ? 'bg-[#E3F7ED] border-[#066E43] text-[#044B2D]'
                      : 'border-[#C9C4B8]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[140px] rounded-2xl border-2 border-dashed border-[#0A5C36] bg-[#E3F7ED]/40 flex flex-col items-center justify-center gap-2 text-[#044B2D]"
            >
              <Camera className="w-10 h-10" />
              <span className="font-bold text-base">Parchi / Bill ki Photo Lein</span>
              <span className="text-xs text-[#3D474D]">Auto-compress &lt;300 KB (WebP/JPEG)</span>
            </button>
          </div>
        )}

        {(snapState.phase === 'PHOTO_CAPTURED_HOLD_MIC_READY' ||
          snapState.phase === 'RECORDING_3S_CONTEXT') && (
          <div className="space-y-3">
            <img
              src={snapState.previewUrl}
              alt="Captured parchi"
              className="w-full h-52 object-contain bg-[#F6F4EE] rounded-xl border border-[#C9C4B8]"
            />
            <button
              type="button"
              onPointerDown={() => void handleHoldVoiceStart()}
              onPointerUp={() => void handleHoldVoiceEnd()}
              className={`w-full min-h-[58px] rounded-xl text-white font-bold text-base flex items-center justify-center gap-2 touch-none ${
                snapState.phase === 'RECORDING_3S_CONTEXT'
                  ? 'bg-[#DC2626]'
                  : 'bg-gradient-to-br from-[#F97316] to-[#C2410C]'
              }`}
            >
              <BoloKhataMicEmblem
                size={24}
                rupeeColor={snapState.phase === 'RECORDING_3S_CONTEXT' ? '#DC2626' : '#EA580C'}
              />
              <span>
                {snapState.phase === 'RECORDING_3S_CONTEXT'
                  ? 'Bolte Rahiye... (Chhodne par Scan)'
                  : 'Dabakar Bolo: "Yeh Verma ka Udhaar Hai"'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void runAnalyze(snapState.rawFile, null)}
              className="w-full min-h-[46px] rounded-xl bg-[#EFECE4] border border-[#C9C4B8] font-bold text-sm flex items-center justify-center gap-1.5"
            >
              <Upload className="w-4 h-4" />
              <span>Bina Voice ke Seedha Scan Karein</span>
            </button>
          </div>
        )}

        {(snapState.phase === 'COMPRESSING_IMAGE' || snapState.phase === 'UPLOADING_MULTIMODAL') && (
          <div className="py-10 flex flex-col items-center gap-3">
            <Loader2 className="w-10 h-10 text-[#0A5C36] animate-spin" />
            <div className="font-bold text-base">
              {snapState.phase === 'COMPRESSING_IMAGE'
                ? 'Photo compress ho rahi hai...'
                : 'AI Bill & Hisaab Check ho raha hai...'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
