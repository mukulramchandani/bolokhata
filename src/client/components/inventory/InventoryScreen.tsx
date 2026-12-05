// src/client/components/inventory/InventoryScreen.tsx
import React, { useRef, useState } from 'react';
import { Package, Camera, Merge, AlertTriangle, X, Flame } from 'lucide-react';
import { BoloKhataMicEmblem } from '../layout/BoloKhataLogo';
import { formatInr, formatQtyMilli } from '@shared/currency';
import { getCurrentIstDate } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';

export const InventoryScreen: React.FC = () => {
  const { cameraBridge, audioRecorder, localStore } = usePlatform();
  const { inventoryItems, pendingStaging } = useAppState();
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [showMerge, setShowMerge] = useState(false);
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [walkPhotoFile, setWalkPhotoFile] = useState<File | null>(null);
  const [recordingWalk, setRecordingWalk] = useState(false);
  const shelfInputRef = useRef<HTMLInputElement>(null);

  const displayed = lowStockOnly
    ? inventoryItems.filter((i) => i.trackQuantity && i.currentQtyMilli <= i.lowStockThresholdMilli)
    : inventoryItems;

  const handleWalkTalkSubmit = (audioBlob?: Blob) => {
    if (!walkPhotoFile) return;
    const photoToUpload = walkPhotoFile;
    const activityId = `walk:${Date.now()}`;
    setWalkPhotoFile(null);
    appStore.beginLiveActivity(activityId, 'Shelf photo stock scan ho raha hai...');

    void (async () => {
      try {
        const compressed = await cameraBridge.compressShopPhotoUnder300KB(photoToUpload);
        const fd = new FormData();
        fd.append('image', compressed.blob, 'shelf.webp');
        if (audioBlob) fd.append('audio', audioBlob, 'walk.webm');
        fd.append('businessDateIst', getCurrentIstDate());

        await apiFetchJson('/api/inventory/walk-talk-photo', { method: 'POST', body: fd });
        appStore.finishLiveActivity(activityId, 'EMERALD', 'Shelf stock count update ho gaya!');
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      } catch (err) {
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Shelf scan failed'
        );
      }
    })();
  };

  const handleToggleWalkMic = async () => {
    if (!recordingWalk) {
      audioRecorder.unlockAudioSync();
      setRecordingWalk(true);
      await audioRecorder.startRecording({
        onRmsTick: () => undefined,
        onAutoStop: () => {
          void handleToggleWalkMic();
        },
      });
    } else {
      setRecordingWalk(false);
      const clip = await audioRecorder.stopRecording();
      await handleWalkTalkSubmit(clip.discardedAsShortTap ? undefined : clip.blob);
    }
  };

  const handleMergeSkus = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId) return;
    const srcId = mergeSourceId;
    const tgtId = mergeTargetId;
    const activityId = `merge:${srcId}:${tgtId}`;
    setShowMerge(false);
    setMergeSourceId('');
    setMergeTargetId('');
    appStore.beginLiveActivity(activityId, 'Duplicate items merge ho rahe hain...');

    void apiFetchJson('/api/inventory/merge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceItemId: srcId,
        targetItemId: tgtId,
        businessDateIst: getCurrentIstDate(),
      }),
    })
      .then(() => {
        appStore.finishLiveActivity(activityId, 'EMERALD', 'Duplicate items merge ho gaye!');
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch((err) => {
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Merge failed'
        );
      });
  };

  return (
    <div className="space-y-3">
      <input
        ref={shelfInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => setWalkPhotoFile(e.target.files?.[0] ?? null)}
      />

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => shelfInputRef.current?.click()}
          className="flex-1 min-h-[46px] px-3 rounded-xl bg-[#0A5C36] text-white font-bold text-xs flex items-center justify-center gap-1.5"
        >
          <Camera className="w-4 h-4 shrink-0" />
          <span className="truncate">Shelf Audit</span>
        </button>
        <button
          type="button"
          onClick={() => appStore.openAnalyticsInsights({ focus: 'TOP_SELLERS', range: '30D' })}
          className="min-h-[46px] px-3 rounded-xl bg-[#FFF4ED] border border-[#EA580C]/40 text-[#C2410C] font-extrabold text-xs flex items-center gap-1 shrink-0"
        >
          <Flame className="w-4 h-4 shrink-0" />
          <span>Tez / Dead</span>
        </button>
        <button
          type="button"
          onClick={() => setShowMerge(true)}
          className="min-h-[46px] px-3 rounded-xl bg-white border border-[#C9C4B8] font-bold text-xs flex items-center gap-1 shrink-0"
        >
          <Merge className="w-4 h-4 shrink-0" />
          <span>Merge</span>
        </button>
      </div>

      {walkPhotoFile && (
        <div className="bg-[#E3F7ED] rounded-[14px] p-3 border border-[#066E43] space-y-2">
          <div className="text-xs font-bold text-[#044B2D]">
            Shelf photo ready! Ab item aur ginti bolein ya seedha upload karein:
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleToggleWalkMic()}
              className={`flex-1 min-h-[44px] rounded-xl text-white font-bold text-xs flex items-center justify-center gap-1.5 ${
                recordingWalk ? 'bg-[#DC2626]' : 'bg-gradient-to-br from-[#F97316] to-[#C2410C]'
              }`}
            >
              <BoloKhataMicEmblem size={18} rupeeColor={recordingWalk ? '#DC2626' : '#EA580C'} />
              <span>{recordingWalk ? 'Stop & Upload' : 'Tap to Speak Count'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleWalkTalkSubmit()}
              className="px-3 min-h-[44px] rounded-xl bg-white border border-[#066E43] text-[#044B2D] font-bold text-xs"
            >
              Photo Only
            </button>
          </div>
        </div>
      )}

      {/* Pending Stock-In Staging List */}
      {pendingStaging.length > 0 && (
        <div className="space-y-2">
          {pendingStaging.map((stg) => (
            <button
              key={stg.id}
              type="button"
              onClick={() => appStore.setState({ verifyStagingSheetId: stg.id })}
              className="w-full p-3 rounded-[14px] bg-[#FFF2E0] border border-[#B85600] text-[#7A3700] text-left flex items-center justify-between"
            >
              <div>
                <div className="text-sm font-bold flex items-center gap-1">
                  <AlertTriangle className="w-4 h-4" />
                  <span>{stg.supplierNameRaw || 'Supplier Bill'} ({stg.lines.length} items)</span>
                </div>
                <div className="text-xs">Verify &amp; Approve Stock-In</div>
              </div>
              <span className="font-extrabold tabular-inr text-base">
                {formatInr(stg.computedTotalPaise)}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Filter */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setLowStockOnly(false)}
          className={`px-3 py-1.5 rounded-full text-xs font-bold border ${
            !lowStockOnly ? 'bg-[#0A5C36] text-white border-[#0A5C36]' : 'bg-white border-[#C9C4B8]'
          }`}
        >
          All SKUs ({inventoryItems.length})
        </button>
        <button
          type="button"
          onClick={() => setLowStockOnly(true)}
          className={`px-3 py-1.5 rounded-full text-xs font-bold border ${
            lowStockOnly ? 'bg-[#B85600] text-white border-[#B85600]' : 'bg-white border-[#C9C4B8]'
          }`}
        >
          Low Stock
        </button>
      </div>

      {displayed.length === 0 ? (
        <div className="bg-white rounded-[14px] p-6 shadow-card text-center text-sm text-[#3D474D]">
          Abhi koi stock item nahi hai. Voice bill bolne par auto-catalog ban jata hai!
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 lg:gap-3.5">
          {displayed.map((it) => {
            const isLow = it.trackQuantity && it.currentQtyMilli <= it.lowStockThresholdMilli;
            return (
              <div
                key={it.id}
                className="bg-white rounded-[14px] p-3 shadow-card flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-[#EFECE4] flex items-center justify-center shrink-0">
                    <Package className="w-5 h-5 text-[#3D474D]" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate">{it.canonicalName}</div>
                    <div className="text-xs text-[#3D474D] tabular-inr">
                      Rate: {formatInr(it.sellingPricePaise)}/{it.unitLabel}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  {it.trackQuantity ? (
                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-extrabold tabular-inr ${
                        isLow
                          ? 'bg-[#FEECEC] text-[#7F1D1D]'
                          : 'bg-[#E3F7ED] text-[#044B2D]'
                      }`}
                    >
                      {formatQtyMilli(it.currentQtyMilli)} {it.unitLabel}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-[#EFECE4] text-[#3D474D] text-[11px] font-bold">
                      Auto-SKU
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showMerge && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end md:items-center justify-center md:p-6">
          <form
            onSubmit={handleMergeSkus}
            className="w-full max-w-md md:max-w-lg bg-white rounded-t-2xl md:rounded-2xl md:shadow-2xl p-4 md:p-6 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Duplicate Items Merge Karein</h3>
              <button type="button" onClick={() => setShowMerge(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#3D474D] mb-1">
                Purana / Duplicate Item (Hatega)
              </label>
              <select
                value={mergeSourceId}
                onChange={(e) => setMergeSourceId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] bg-white text-sm"
              >
                <option value="">-- Select Source --</option>
                {inventoryItems.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.canonicalName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#3D474D] mb-1">
                Main Item (Ismein Judega)
              </label>
              <select
                value={mergeTargetId}
                onChange={(e) => setMergeTargetId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] bg-white text-sm"
              >
                <option value="">-- Select Target --</option>
                {inventoryItems.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.canonicalName}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="w-full min-h-[48px] rounded-xl bg-[#0A5C36] text-white font-bold text-base"
            >
              Merge Karein
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
