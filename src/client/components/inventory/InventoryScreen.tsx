// src/client/components/inventory/InventoryScreen.tsx
import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  ChevronRight,
  GitMerge,
  Mic,
  Package,
  Plus,
  Radar,
  Search,
  Sparkles,
  Square,
  Truck,
  X,
} from 'lucide-react';
import type { InventoryItemDto, StockStagingDto } from '@shared/contracts';
import { formatInr, formatQtyMilli } from '@shared/currency';
import { getCurrentIstDate } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import { useVoiceCapture } from '../../hooks/useVoiceCapture';
import {
  apiFetchJson,
  appStore,
  fetchAndHydrateBootstrap,
  useAppState,
} from '../../state/appStore';
import { findPotentialDuplicateSkus } from '../../utils/skuDuplicates';
import { BoloKhataMicEmblem } from '../layout/BoloKhataLogo';
import { VoiceTurnStatusStrip } from '../voice/VoiceTurnStatusStrip';
import { SkuDetailSheet } from './SkuDetailSheet';
import { VerifyStockInSheet } from './VerifyStockInSheet';

export const InventoryScreen: React.FC = () => {
  const { cameraBridge, audioRecorder, localStore } = usePlatform();
  const { inventoryItems, pendingStaging, verifyStagingSheetId } = useAppState();
  const { triggerTapVoice, orbState } = useVoiceCapture();

  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [showMerge, setShowMerge] = useState(false);
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [walkPhotoFile, setWalkPhotoFile] = useState<File | null>(null);
  const [recordingWalk, setRecordingWalk] = useState(false);
  const [skuSheet, setSkuSheet] = useState<{ open: boolean; item: InventoryItemDto | null }>({
    open: false,
    item: null,
  });

  useEffect(() => {
    let active = true;
    const startSeq = appStore.getMutationSeq();
    void apiFetchJson<{ items: InventoryItemDto[]; pendingStaging: StockStagingDto[] }>(
      '/api/inventory',
      { cache: 'no-store' },
    )
      .then((res) => {
        if (!active || !res.data || appStore.getMutationSeq() !== startSeq) return;
        const nextItems = res.data.items ?? [];
        const lowCount = nextItems.filter(
          (i) => i.trackQuantity && i.currentQtyMilli <= i.lowStockThresholdMilli,
        ).length;
        appStore.setState({
          inventoryItems: nextItems,
          pendingStaging: res.data.pendingStaging ?? [],
          lowStockCount: lowCount,
        });
        if (nextItems.length > 0) {
          void localStore.upsertInventoryItems(nextItems).catch(() => undefined);
        }
      })
      .catch(() => {
        // Offline / local Dexie snapshot keeps displaying smoothly
      });
    return () => {
      active = false;
    };
  }, [localStore]);

  const duplicatePairs = useMemo(
    () => findPotentialDuplicateSkus(inventoryItems),
    [inventoryItems],
  );

  const activeVerifyStaging: StockStagingDto | null = useMemo(() => {
    if (!verifyStagingSheetId) return null;
    return pendingStaging.find((s) => s.id === verifyStagingSheetId) ?? null;
  }, [pendingStaging, verifyStagingSheetId]);

  const lowStockCount = useMemo(
    () =>
      inventoryItems.filter(
        (it) => it.trackQuantity && it.currentQtyMilli <= it.lowStockThresholdMilli,
      ).length,
    [inventoryItems],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inventoryItems.filter((it) => {
      if (lowStockOnly && (!it.trackQuantity || it.currentQtyMilli > it.lowStockThresholdMilli)) {
        return false;
      }
      if (!q) return true;
      return (
        it.canonicalName.toLowerCase().includes(q) ||
        it.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [inventoryItems, lowStockOnly, search]);

  const submitWalkAndTalk = (audioBlob: Blob | null) => {
    if (!walkPhotoFile) return;
    const photoToUpload = walkPhotoFile;
    const activityId = `walk:${Date.now()}`;
    setWalkPhotoFile(null);

    appStore.beginLiveActivity(activityId, 'Shelf photo aur ginti save ho rahi hai...');

    void (async () => {
      try {
        const compressed = await cameraBridge.compressShopPhotoUnder300KB(photoToUpload);
        const fd = new FormData();
        const imgExt = compressed.mimeType === 'image/webp' ? 'webp' : 'jpg';
        fd.append('image', compressed.blob, `shelf.${imgExt}`);
        if (audioBlob) fd.append('audio', audioBlob, 'walk.webm');
        fd.append('businessDateIst', getCurrentIstDate());

        const res = await apiFetchJson<{
          shelfPhotoUrl: string;
          updatedItems: InventoryItemDto[];
          transcript: string | null;
        }>('/api/inventory/walk-talk-photo', {
          method: 'POST',
          body: fd,
        });
        if (res.data.updatedItems?.length) {
          appStore.upsertInventoryItemsLocally(res.data.updatedItems);
          void localStore.upsertInventoryItems(res.data.updatedItems).catch(() => undefined);
        }
        appStore.finishLiveActivity(activityId, 'EMERALD', 'Shelf photo & stock update ho gaya!');
        void fetchAndHydrateBootstrap(localStore.hydrateFromBootstrap);
      } catch (err) {
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Walk-and-talk update failed',
        );
      }
    })();
  };

  const toggleWalkVoice = async () => {
    if (!recordingWalk) {
      audioRecorder.unlockAudioSync();
      try {
        await audioRecorder.startRecording({ onRmsTick: () => {}, onAutoStop: () => {} });
        setRecordingWalk(true);
      } catch {
        appStore.showToast('AMBER', 'Mic access denied — Photo Only use karein.');
      }
    } else {
      const clip = await audioRecorder.stopRecording();
      setRecordingWalk(false);
      submitWalkAndTalk(clip?.blob ?? null);
    }
  };

  const openMergeSheet = () => {
    if (duplicatePairs.length > 0 && !mergeSourceId && !mergeTargetId) {
      setMergeSourceId(duplicatePairs[0]!.source.id);
      setMergeTargetId(duplicatePairs[0]!.target.id);
    }
    setShowMerge(true);
  };

  const handleMergeSkus = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId) return;

    const activityId = `merge:${mergeSourceId}`;
    const srcId = mergeSourceId;
    const tgtId = mergeTargetId;
    setShowMerge(false);
    setMergeSourceId('');
    setMergeTargetId('');

    appStore.beginLiveActivity(activityId, 'Duplicate SKUs merge ho rahe hain...');

    void apiFetchJson('/api/inventory/merge', {
      method: 'POST',
      body: JSON.stringify({
        sourceItemId: srcId,
        targetItemId: tgtId,
        businessDateIst: getCurrentIstDate(),
      }),
    })
      .then(() => {
        appStore.finishLiveActivity(activityId, 'EMERALD', 'Duplicate items merge ho gaye!');
        void fetchAndHydrateBootstrap(localStore.hydrateFromBootstrap);
      })
      .catch((err) => {
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'SKU merge failed',
        );
      });
  };

  return (
    <div className="space-y-3.5 pb-6">
      {/* Top Obsidian Walk & Talk Aisle Radar */}
      <div className="obsidian-glass rounded-[26px] p-4 text-white shadow-xl space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#00E5FF] flex items-center gap-1.5">
              <Radar className="w-3.5 h-3.5" /> Walk &amp; Talk Aisle Radar
            </div>
            <h2 className="font-display text-lg font-bold mt-0.5">
              {inventoryItems.length} Active SKUs
            </h2>
            <p className="text-[11px] text-slate-300">
              Shelf ki photo lo, ginti bolo, ya SKU tap karke cost/supplier badlein
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {lowStockCount > 0 && (
              <button
                type="button"
                onClick={() => setLowStockOnly((v) => !v)}
                className={`px-2.5 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer ${
                  lowStockOnly
                    ? 'bg-[#F43F5E] text-white'
                    : 'bg-[#FFE4E6] text-[#881337]'
                }`}
              >
                <AlertTriangle className="w-3 h-3" /> {lowStockCount} Low
              </button>
            )}
            <button
              type="button"
              onClick={() => setSkuSheet({ open: true, item: null })}
              className="px-2.5 py-1 rounded-full bg-[#00F5A0] text-[#080C14] text-[11px] font-bold flex items-center gap-1 shadow-sm active:scale-95 transition-transform cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" /> Add SKU
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="relative overflow-hidden py-2.5 px-3 rounded-full bg-white/10 border border-white/15 text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer hover:bg-white/15 select-none">
            <input
              type="file"
              accept="image/*"
              onClick={(e) => {
                e.currentTarget.value = '';
              }}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              aria-label="Choose shelf photo from gallery"
              onChange={(e) => {
                setWalkPhotoFile(e.target.files?.[0] || null);
              }}
            />
            <Camera className="w-4 h-4 text-[#00E5FF] pointer-events-none" />
            <span className="pointer-events-none">Shelf Vision</span>
          </label>
          <button
            type="button"
            onClick={() => void triggerTapVoice({ screenContextOverride: 'INVENTORY' })}
            className="py-2.5 px-3 rounded-full bg-gradient-to-r from-[#059669] to-[#047857] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition-transform cursor-pointer"
          >
            <BoloKhataMicEmblem
              size={18}
              rupeeColor={orbState.phase === 'LISTENING' ? '#FF9900' : '#047857'}
              className={orbState.phase === 'LISTENING' ? 'animate-pulse' : ''}
            />
            <span>Bolo Stock Add</span>
          </button>
        </div>

        {/* Active Shelf Photo + Voice Recording Card */}
        {walkPhotoFile && (
          <div className="rounded-2xl bg-[#FF9900]/15 border border-[#FF9900]/45 p-3 space-y-2.5">
            <div className="text-xs font-semibold text-white">
              Photo ready — ab stock ginti bolein (e.g. &ldquo;Maggie 48 packet aayi hai&rdquo;):
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void toggleWalkVoice()}
                className={`flex-1 py-2.5 rounded-full font-bold text-xs flex items-center justify-center gap-2 text-white ${
                  recordingWalk ? 'bg-[#F43F5E]' : 'liquid-orb-solar'
                }`}
              >
                {recordingWalk ? <Square className="w-3.5 h-3.5 fill-white" /> : <Mic className="w-4 h-4" />}
                <span>{recordingWalk ? 'Stop & Upload' : 'Tap to Speak Count'}</span>
              </button>
              <button
                type="button"
                onClick={() => submitWalkAndTalk(null)}
                className="px-3.5 py-2.5 rounded-full bg-white text-[#080C14] font-bold text-xs"
              >
                Photo Only
              </button>
            </div>
          </div>
        )}
      </div>

      <VoiceTurnStatusStrip currentScreen="INVENTORY" />

      {/* Pending Stock-In Staging Ribbon (when any supplier parchis await owner approval) */}
      {pendingStaging.length > 0 && (
        <div className="rounded-2xl bg-[#FEF3C7] border border-[#F59E0B]/40 p-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-[#78350F] flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" /> {pendingStaging.length} Supplier Parchi Pending
            </div>
            <div className="text-[11px] text-[#78350F]/80 truncate">
              {pendingStaging[0]!.supplierNameRaw || 'Supplier'} • {pendingStaging[0]!.lines.length} items verify karne hain
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              appStore.setState({ verifyStagingSheetId: pendingStaging[0]!.id })
            }
            className="px-3 py-1.5 rounded-full bg-[#080C14] text-[#00F5A0] text-[11px] font-bold shrink-0"
          >
            Verify Karein
          </button>
        </div>
      )}

      {/* Search + Smart Duplicate Merge Trigger Bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#5C6B80] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Maal search karein..."
            className="w-full pl-9 pr-3 py-2.5 rounded-full bg-white/95 border border-[#DCE4F0] text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#047857]"
          />
        </div>
        <button
          type="button"
          onClick={openMergeSheet}
          className={`px-3.5 py-2.5 rounded-full text-xs font-bold flex items-center gap-1.5 shrink-0 transition-all ${
            duplicatePairs.length > 0
              ? 'bg-[#080C14] text-[#FF9900] border border-[#FF9900]/40 shadow-md'
              : 'frosted-alabaster text-[#475569]'
          }`}
        >
          <GitMerge className="w-3.5 h-3.5" />
          <span>
            {duplicatePairs.length > 0
              ? `Merge ${duplicatePairs.length} Dup${duplicatePairs.length > 1 ? 's' : ''}`
              : 'Merge SKUs'}
          </span>
        </button>
      </div>

      {/* SKU Bento Rows */}
      <div className="space-y-2.5">
        {filtered.length === 0 ? (
          <div className="frosted-alabaster rounded-3xl p-8 text-center space-y-3">
            <Package className="w-8 h-8 text-[#5C6B80] mx-auto" />
            <div className="font-display text-base font-bold text-[#0F172A]">
              Koi matching item nahi mila
            </div>
            <p className="text-xs text-[#5C6B80]">
              Voice se bikri, shelf count ya + Add SKU se naya item jodein.
            </p>
            <button
              type="button"
              onClick={() => setSkuSheet({ open: true, item: null })}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#080C14] text-[#00F5A0] text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Naya SKU Add Karein
            </button>
          </div>
        ) : (
          filtered.map((it) => {
            const isLow = it.trackQuantity && it.currentQtyMilli <= it.lowStockThresholdMilli;
            const thresholdSafe = Math.max(1000, it.lowStockThresholdMilli * 3);
            const fillPct = Math.min(100, Math.max(8, Math.round((it.currentQtyMilli / thresholdSafe) * 100)));

            return (
              <motion.button
                key={it.id}
                type="button"
                layout
                onClick={() => setSkuSheet({ open: true, item: it })}
                className={`w-full text-left frosted-alabaster rounded-3xl p-3.5 flex items-center gap-3 hover:border-[#047857]/45 active:scale-[0.99] transition-all cursor-pointer ${
                  isLow ? 'border-[#F43F5E]/40 bg-[#FFF1F2]/70' : ''
                }`}
              >
                {it.shelfPhotoUrl ? (
                  <img
                    src={it.shelfPhotoUrl}
                    alt={it.canonicalName}
                    className="w-12 h-12 rounded-2xl object-cover shrink-0 border border-[#DCE4F0]"
                  />
                ) : (
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 font-mono text-[11px] font-bold uppercase ${
                      isLow
                        ? 'bg-[#FFE4E6] text-[#881337]'
                        : 'bg-[#E8EEF7] text-[#047857]'
                    }`}
                  >
                    {it.unitLabel.slice(0, 4)}
                  </div>
                )}

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-[#0F172A] truncate">
                      {it.canonicalName}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {it.trackQuantity ? (
                        <span
                          className={`font-display text-sm font-bold tabular-nums ${
                            isLow ? 'text-[#881337]' : 'text-[#047857]'
                          }`}
                        >
                          {formatQtyMilli(it.currentQtyMilli)} {it.unitLabel}
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#5C6B80]">Untracked</span>
                      )}
                      <ChevronRight className="w-3.5 h-3.5 text-[#5C6B80]" />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#5C6B80]">
                    <span className="tabular-nums truncate">
                      Rate {formatInr(it.sellingPricePaise)}/{it.unitLabel}
                      {it.lastPurchasePricePaise > 0
                        ? ` • Cost ${formatInr(it.lastPurchasePricePaise)}`
                        : ' • Cost daalein'}
                    </span>
                    {isLow && (
                      <span className="px-2 py-0.5 rounded-full bg-[#FFE4E6] text-[#881337] text-[10px] font-bold uppercase shrink-0">
                        LOW STOCK
                      </span>
                    )}
                  </div>

                  {it.preferredSupplierName && (
                    <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E8EEF7] text-[#334155] text-[10px] font-semibold max-w-full truncate">
                      <Truck className="w-2.5 h-2.5 text-[#047857] shrink-0" />
                      <span className="truncate">{it.preferredSupplierName}</span>
                    </div>
                  )}

                  {it.trackQuantity && (
                    <div className="h-1.5 rounded-full bg-[#E8EEF7] overflow-hidden">
                      <div
                        style={{ width: `${fillPct}%` }}
                        className={`h-full rounded-full transition-all ${
                          isLow ? 'bg-[#F43F5E]' : 'bg-gradient-to-r from-[#059669] to-[#00D9F5]'
                        }`}
                      />
                    </div>
                  )}
                </div>
              </motion.button>
            );
          })
        )}
      </div>

      {/* Interactive SKU Detail / Edit / Add / Delete Modal */}
      {skuSheet.open && (
        <SkuDetailSheet
          item={skuSheet.item}
          onClose={() => setSkuSheet({ open: false, item: null })}
        />
      )}

      {/* Verify Stock-In Sheet when Staging Active */}
      {activeVerifyStaging && (
        <VerifyStockInSheet
          staging={activeVerifyStaging}
          onClose={() => appStore.setState({ verifyStagingSheetId: null })}
        />
      )}

      {/* Obsidian Merge Duplicate SKUs Modal */}
      {showMerge && (
        <div
          className="fixed inset-0 z-50 bg-[#080C14]/75 backdrop-blur-md flex items-end justify-center p-2 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-[max(env(safe-area-inset-bottom,0px),12px)] sm:p-4"
          onClick={(e) => e.target === e.currentTarget && setShowMerge(false)}
        >
          <form
            onSubmit={handleMergeSkus}
            className="w-full max-w-md bg-[#F2F5FA] border border-white/50 rounded-[28px] overflow-hidden shadow-2xl"
          >
            <div className="obsidian-glass px-5 py-4 text-white flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#FF9900]">
                  Clean Duplicate Catalog
                </div>
                <h3 className="font-display text-lg font-bold">Duplicate SKUs Merge Karein</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowMerge(false)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              {duplicatePairs.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80]">
                    AI Detected Suggested Pairs
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {duplicatePairs.slice(0, 4).map((pair) => (
                      <button
                        key={`${pair.source.id}-${pair.target.id}`}
                        type="button"
                        onClick={() => {
                          setMergeSourceId(pair.source.id);
                          setMergeTargetId(pair.target.id);
                        }}
                        className="px-3 py-1.5 rounded-full bg-[#FEF3C7] text-[#78350F] border border-[#F59E0B]/30 text-[11px] font-bold"
                      >
                        {pair.source.canonicalName} → {pair.target.canonicalName}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="text-[11px] font-bold text-[#5C6B80] uppercase">
                  Duplicate Item (Hatayein)
                </label>
                <select
                  value={mergeSourceId}
                  onChange={(e) => setMergeSourceId(e.target.value)}
                  className="w-full mt-1 px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-medium text-[#0F172A]"
                  required
                >
                  <option value="">Duplicate item chunein</option>
                  {inventoryItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.canonicalName} ({formatQtyMilli(it.currentQtyMilli)} {it.unitLabel})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-[#5C6B80] uppercase">
                  Main Item (Ismein Jodein)
                </label>
                <select
                  value={mergeTargetId}
                  onChange={(e) => setMergeTargetId(e.target.value)}
                  className="w-full mt-1 px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-medium text-[#0F172A]"
                  required
                >
                  <option value="">Main item chunein</option>
                  {inventoryItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.canonicalName} ({formatQtyMilli(it.currentQtyMilli)} {it.unitLabel})
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                className="w-full py-3.5 rounded-full bg-gradient-to-r from-[#059669] to-[#047857] text-white font-bold text-sm shadow-lg"
              >
                Merge &amp; Combine Stock
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
