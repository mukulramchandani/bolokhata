// src/client/components/inventory/SkuDetailSheet.tsx
// Interactive SKU Create / View / Edit / Distributor / Cost / Stock / Delete Sheet

import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  History,
  IndianRupee,
  Package,
  Plus,
  Save,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type { InventoryItemDto, InventoryMovementDto } from '@shared/contracts';
import { formatInr, formatQtyMilli, paiseToRupees, rupeesToPaise } from '@shared/currency';
import { usePlatform } from '../../adapters/PlatformProvider';
import {
  apiFetchJson,
  appStore,
  fetchAndHydrateBootstrap,
  useAppState,
} from '../../state/appStore';

interface Props {
  /** Pass null to create a brand-new SKU; pass an existing item to inspect/edit/delete it. */
  item: InventoryItemDto | null;
  onClose: () => void;
}

const COMMON_UNITS = ['pcs', 'pkt', 'kg', 'gm', 'ltr', 'box', 'doz', 'mtr', 'pair'] as const;
const GST_SLABS = [0, 500, 1200, 1800, 2800] as const;
const CREATE_NEW_SUPPLIER_VALUE = '__NEW_SUPPLIER__';

function toInputNumber(paise: number | null | undefined): string {
  if (!paise || paise <= 0) return '';
  return String(paiseToRupees(paise));
}

function movementLabel(movementType: string): string {
  switch (movementType) {
    case 'WALK_TALK_SET_COUNT':
      return 'Walk & Talk Count';
    case 'VERIFIED_STOCK_IN':
      return 'Supplier Parchi In';
    case 'SALE_DEDUCTION':
      return 'Sale Bill';
    case 'JOB_PART_DEDUCTION':
      return 'Job Card Part';
    case 'UNDO_RESTORE':
      return 'Undo Restore';
    case 'MERGE_TRANSFER':
      return 'SKU Merge';
    default:
      return 'Manual / Return';
  }
}

export const SkuDetailSheet: React.FC<Props> = ({ item, onClose }) => {
  const { localStore } = usePlatform();
  const { parties, shop } = useAppState();
  const isCreate = item === null;

  const supplierOptions = useMemo(() => {
    const suppliers = parties.filter((p) => p.partyType === 'SUPPLIER' || p.partyType === 'BOTH');
    const others = parties.filter((p) => p.partyType === 'CUSTOMER');
    return [...suppliers, ...others];
  }, [parties]);

  const [canonicalName, setCanonicalName] = useState(item?.canonicalName ?? '');
  const [unitLabel, setUnitLabel] = useState(item?.unitLabel ?? 'pcs');
  const [sellingInr, setSellingInr] = useState(() => toInputNumber(item?.sellingPricePaise));
  const [costInr, setCostInr] = useState(() => toInputNumber(item?.lastPurchasePricePaise));
  const [mrpInr, setMrpInr] = useState(() => toInputNumber(item?.mrpPaise));
  const [gstRateBps, setGstRateBps] = useState<number>(item?.gstRateBps ?? 0);
  const [trackQuantity, setTrackQuantity] = useState<boolean>(item ? item.trackQuantity : true);
  const [qtyUnitsStr, setQtyUnitsStr] = useState(() =>
    item ? String(Math.round((item.currentQtyMilli / 1000) * 1000) / 1000) : '0',
  );
  const [lowThresholdStr, setLowThresholdStr] = useState(() =>
    item ? String(Math.round((item.lowStockThresholdMilli / 1000) * 1000) / 1000) : '3',
  );
  const [supplierChoice, setSupplierChoice] = useState<string>(
    item?.preferredSupplierPartyId ?? '',
  );
  const [newSupplierName, setNewSupplierName] = useState('');
  const [aliasesText, setAliasesText] = useState((item?.aliases ?? []).join(', '));

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [movements, setMovements] = useState<InventoryMovementDto[]>([]);
  const [loadingMovements, setLoadingMovements] = useState(false);

  useEffect(() => {
    if (!item) return;
    let active = true;
    setLoadingMovements(true);
    void apiFetchJson<{ movements: InventoryMovementDto[] }>(
      `/api/inventory/${encodeURIComponent(item.id)}/movements`,
      { cache: 'no-store' },
    )
      .then((res) => {
        if (active) setMovements(res.data.movements ?? []);
      })
      .catch(() => {
        // Non-blocking history load
      })
      .finally(() => {
        if (active) setLoadingMovements(false);
      });
    return () => {
      active = false;
    };
  }, [item]);

  const sellPaisePreview = sellingInr.trim() ? rupeesToPaise(Number(sellingInr) || 0) : 0;
  const costPaisePreview = costInr.trim() ? rupeesToPaise(Number(costInr) || 0) : 0;
  const profitPerUnitPaise =
    sellPaisePreview > 0 && costPaisePreview > 0 ? sellPaisePreview - costPaisePreview : null;
  const marginPct =
    profitPerUnitPaise !== null && sellPaisePreview > 0
      ? Math.round((profitPerUnitPaise / sellPaisePreview) * 100)
      : null;

  const adjustQty = (delta: number) => {
    const cur = Number(qtyUnitsStr || 0);
    const next = Math.round(((Number.isFinite(cur) ? cur : 0) + delta) * 1000) / 1000;
    setQtyUnitsStr(String(next));
    if (!trackQuantity) setTrackQuantity(true);
  };

  const applyMarginPreset = (pct: number) => {
    const s = Number(sellingInr || 0);
    if (!Number.isFinite(s) || s <= 0) return;
    // Preserve exact paise decimals (e.g. ₹10 at 5% = ₹9.5) instead of integer rounding to ₹10
    const cost = Math.max(0.01, Math.round(s * (1 - pct / 100) * 100) / 100);
    setCostInr(String(Number(cost.toFixed(2))));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || deleting) return;
    const cleanName = canonicalName.trim();
    if (!cleanName) {
      setErrorMsg('Item ka naam likhna zaroori hai.');
      return;
    }

    const sellingPricePaise = Math.max(0, rupeesToPaise(Number(sellingInr || 0)));
    const lastPurchasePricePaise = Math.max(0, rupeesToPaise(Number(costInr || 0)));
    const mrpPaise = mrpInr.trim() ? Math.max(0, rupeesToPaise(Number(mrpInr) || 0)) : null;
    const qtyNum = Number(qtyUnitsStr || 0);
    const currentQtyMilli = Math.round((Number.isFinite(qtyNum) ? qtyNum : 0) * 1000);
    const lowNum = Number(lowThresholdStr || 3);
    const lowStockThresholdMilli = Math.max(
      0,
      Math.round((Number.isFinite(lowNum) ? lowNum : 3) * 1000),
    );
    const parsedAliases = aliasesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const isNewSup = supplierChoice === CREATE_NEW_SUPPLIER_VALUE;
    const supplierPayload = isNewSup
      ? {
          preferredSupplierPartyId: null,
          supplierName: newSupplierName.trim() || null,
        }
      : supplierChoice
        ? { preferredSupplierPartyId: supplierChoice, supplierName: null }
        : { preferredSupplierPartyId: null, supplierName: null };

    setErrorMsg(null);
    setSaving(true);

    if (isCreate) {
      const activityId = `sku-add:${Date.now()}`;
      appStore.beginLiveActivity(activityId, `${cleanName} Maal list mein add ho raha hai...`);

      void apiFetchJson<InventoryItemDto>('/api/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          canonicalName: cleanName,
          unitLabel: unitLabel.trim() || 'pcs',
          sellingPricePaise,
          lastPurchasePricePaise,
          mrpPaise,
          gstRateBps,
          trackQuantity,
          currentQtyMilli,
          lowStockThresholdMilli,
          ...supplierPayload,
          aliases: parsedAliases,
        }),
      })
        .then((res) => {
          appStore.upsertInventoryItemsLocally([res.data]);
          void localStore.upsertInventoryItems([res.data]).catch(() => undefined);
          appStore.finishLiveActivity(activityId, 'EMERALD', `${res.data.canonicalName} add ho gaya!`);
          void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
          onClose();
        })
        .catch((err) => {
          setSaving(false);
          const msg = err instanceof Error ? err.message : 'Item add nahi ho paya';
          setErrorMsg(msg);
          appStore.finishLiveActivity(activityId, 'CRIMSON', msg);
        });
      return;
    }

    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = `sku-edit:${item.id}`;
    const optimisticSupName = isNewSup
      ? newSupplierName.trim() || null
      : supplierChoice
        ? (supplierOptions.find((p) => p.id === supplierChoice)?.fullLabel ?? null)
        : null;

    appStore.upsertInventoryItemsLocally([
      {
        ...item,
        canonicalName: cleanName,
        unitLabel: unitLabel.trim() || 'pcs',
        sellingPricePaise,
        lastPurchasePricePaise,
        mrpPaise,
        gstRateBps,
        trackQuantity,
        currentQtyMilli,
        lowStockThresholdMilli,
        preferredSupplierPartyId: isNewSup ? item.preferredSupplierPartyId : (supplierChoice || null),
        preferredSupplierName: optimisticSupName,
        aliases: parsedAliases,
      },
    ]);
    appStore.beginLiveActivity(activityId, `${cleanName} update ho raha hai...`);

    void apiFetchJson<InventoryItemDto>(`/api/inventory/${encodeURIComponent(item.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        canonicalName: cleanName,
        unitLabel: unitLabel.trim() || 'pcs',
        sellingPricePaise,
        lastPurchasePricePaise,
        mrpPaise,
        gstRateBps,
        trackQuantity,
        currentQtyMilli,
        lowStockThresholdMilli,
        ...supplierPayload,
        aliases: parsedAliases,
      }),
    })
      .then((res) => {
        appStore.upsertInventoryItemsLocally([res.data]);
        void localStore.upsertInventoryItems([res.data]).catch(() => undefined);
        appStore.finishLiveActivity(activityId, 'EMERALD', `${res.data.canonicalName} update ho gaya!`);
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
        onClose();
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snapshot);
        setSaving(false);
        const msg = err instanceof Error ? err.message : 'Update fail hua';
        setErrorMsg(msg);
        appStore.finishLiveActivity(activityId, 'CRIMSON', msg);
      });
  };

  const handleDelete = () => {
    if (!item || deleting || saving) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }

    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = `sku-del:${item.id}`;
    setDeleting(true);
    appStore.removeInventoryItemLocally(item.id);
    appStore.beginLiveActivity(activityId, `${item.canonicalName} hataya ja raha hai...`);
    onClose();

    void apiFetchJson<{ deletedId: string }>(`/api/inventory/${encodeURIComponent(item.id)}`, {
      method: 'DELETE',
    })
      .then(() => {
        appStore.finishLiveActivity(activityId, 'AMBER', `${item.canonicalName} Maal list se hata diya.`);
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snapshot);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Item delete nahi ho paya — wapas laya gaya',
        );
      });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#080C14]/80 backdrop-blur-md flex items-end justify-center p-2 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-[max(env(safe-area-inset-bottom,0px),12px)] sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.form
        initial={{ opacity: 0, y: 36 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-[#F2F5FA] border border-white/50 rounded-[28px] overflow-hidden shadow-2xl flex flex-col max-h-[calc(100dvh-env(safe-area-inset-top,0px)-24px)]"
      >
        {/* Obsidian Header */}
        <div className="obsidian-glass px-5 py-4 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#00F5A0] flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5" />
              <span>{isCreate ? 'Naya SKU Jodein' : 'SKU Details & Edit'}</span>
            </div>
            <h3 className="font-display text-lg font-bold truncate mt-0.5">
              {canonicalName.trim() || (isCreate ? 'New Stock Item' : item.canonicalName)}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close SKU details"
            className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-slate-300 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5 no-scrollbar">
          {errorMsg && (
            <div className="rounded-2xl bg-[#FFE4E6] border border-[#F43F5E]/40 px-3.5 py-2.5 text-xs font-bold text-[#881337] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Item Name & Unit */}
          <div className="frosted-alabaster rounded-3xl p-3.5 space-y-3">
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80]">
                Item Name *
              </label>
              <input
                value={canonicalName}
                onChange={(e) => setCanonicalName(e.target.value)}
                placeholder="e.g. Maggi Masala 70g, Tata Salt 1kg"
                required
                className="w-full mt-1 px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-bold text-[#0F172A] focus:outline-none focus:border-[#047857]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80]">
                  Unit
                </label>
                <input
                  value={unitLabel}
                  onChange={(e) => setUnitLabel(e.target.value)}
                  maxLength={16}
                  className="w-20 px-2.5 py-1 rounded-xl border border-[#DCE4F0] bg-white text-xs font-bold text-center text-[#0F172A]"
                  aria-label="Custom unit"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {COMMON_UNITS.map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setUnitLabel(u)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                      unitLabel === u
                        ? 'bg-[#080C14] text-[#00F5A0] border-[#080C14]'
                        : 'bg-white text-[#475569] border-[#DCE4F0]'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Pricing, Cost & Margin Card */}
          <div className="frosted-alabaster rounded-3xl p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80] flex items-center gap-1">
                <IndianRupee className="w-3.5 h-3.5 text-[#047857]" /> Cost, Selling Price &amp; MRP
              </span>
              {profitPerUnitPaise !== null && marginPct !== null && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    profitPerUnitPaise >= 0
                      ? 'bg-[#D1FAE5] text-[#064E3B]'
                      : 'bg-[#FFE4E6] text-[#881337]'
                  }`}
                >
                  Munafa {formatInr(profitPerUnitPaise)}/{unitLabel || 'unit'} ({marginPct}%)
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[10px] font-bold uppercase text-[#5C6B80]">
                  Cost (Khareed ₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={costInr}
                  onChange={(e) => setCostInr(e.target.value)}
                  placeholder="0"
                  className="w-full mt-1 px-3 py-2 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-bold tabular-nums text-[#0F172A] focus:outline-none focus:border-[#047857]"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-[#047857]">
                  Selling (Bikri ₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={sellingInr}
                  onChange={(e) => setSellingInr(e.target.value)}
                  placeholder="0"
                  className="w-full mt-1 px-3 py-2 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-bold tabular-nums text-[#047857] focus:outline-none focus:border-[#047857]"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-[#5C6B80]">
                  MRP (Optional ₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={mrpInr}
                  onChange={(e) => setMrpInr(e.target.value)}
                  placeholder="—"
                  className="w-full mt-1 px-3 py-2 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-bold tabular-nums text-[#0F172A] focus:outline-none focus:border-[#047857]"
                />
              </div>
            </div>

            {Number(sellingInr || 0) > 0 ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-bold text-[#5C6B80]">Quick Cost Margin:</span>
                {[5, 10, 15, 20, 25].map((pct) => {
                  const isActivePreset =
                    marginPct !== null && Math.abs(marginPct - pct) <= 0.5 && costPaisePreview > 0;
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => applyMarginPreset(pct)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold transition-colors cursor-pointer ${
                        isActivePreset
                          ? 'bg-[#047857] border border-[#047857] text-white'
                          : 'bg-white border border-[#DCE4F0] text-[#0F172A] hover:border-[#047857]'
                      }`}
                    >
                      {pct}% Margin
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="text-[10px] text-[#5C6B80]">
                Selling price (Bikri ₹) daalein — 5%, 10%, 15% margin auto-cost buttons khul jayenge.
              </div>
            )}

            {(shop?.gstEnabled || gstRateBps > 0) && (
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-[#5C6B80]">GST Slab</label>
                <div className="flex gap-1.5">
                  {GST_SLABS.map((bps) => (
                    <button
                      key={bps}
                      type="button"
                      onClick={() => setGstRateBps(bps)}
                      className={`flex-1 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer ${
                        gstRateBps === bps
                          ? 'bg-[#080C14] text-[#00E5FF] border-[#080C14]'
                          : 'bg-white text-[#475569] border-[#DCE4F0]'
                      }`}
                    >
                      {bps / 100}%
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Distributor / Supplier Card */}
          <div className="frosted-alabaster rounded-3xl p-3.5 space-y-2.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80] flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5 text-[#047857]" /> Distributor / Supplier (Kahan se aata hai)
            </label>
            <select
              value={supplierChoice}
              onChange={(e) => setSupplierChoice(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#047857]"
            >
              <option value="">Koi supplier chuna nahi hai</option>
              {supplierOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullLabel} {p.partyType === 'SUPPLIER' ? '(Supplier)' : ''}
                </option>
              ))}
              <option value={CREATE_NEW_SUPPLIER_VALUE}>+ Naya Distributor / Supplier Jodein</option>
            </select>

            {supplierChoice === CREATE_NEW_SUPPLIER_VALUE && (
              <input
                value={newSupplierName}
                onChange={(e) => setNewSupplierName(e.target.value)}
                placeholder="Distributor / Agency ka naam (e.g. Mahaveer Agencies)"
                className="w-full px-3.5 py-2.5 rounded-2xl border border-[#059669]/50 bg-white text-sm font-semibold text-[#0F172A]"
              />
            )}
          </div>

          {/* Stock Quantity & Threshold */}
          <div className="frosted-alabaster rounded-3xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80]">
                Stock Tracking ({unitLabel || 'pcs'})
              </span>
              <button
                type="button"
                onClick={() => setTrackQuantity((v) => !v)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                  trackQuantity
                    ? 'bg-[#D1FAE5] text-[#064E3B] border-[#059669]/40'
                    : 'bg-white text-[#5C6B80] border-[#DCE4F0]'
                }`}
              >
                {trackQuantity ? 'Stock Track ON' : 'Untracked'}
              </button>
            </div>

            {trackQuantity && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold uppercase text-[#5C6B80]">
                      Current Stock ({unitLabel})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={qtyUnitsStr}
                      onChange={(e) => setQtyUnitsStr(e.target.value)}
                      className="w-full mt-1 px-3 py-2 rounded-2xl border border-[#DCE4F0] bg-white text-base font-bold tabular-nums text-[#0F172A]"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-[#5C6B80]">
                      Low Alert ≤ ({unitLabel})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={lowThresholdStr}
                      onChange={(e) => setLowThresholdStr(e.target.value)}
                      className="w-full mt-1 px-3 py-2 rounded-2xl border border-[#DCE4F0] bg-white text-base font-bold tabular-nums text-[#0F172A]"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {[-5, -1, 1, 5, 10].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => adjustQty(d)}
                      className="flex-1 py-1.5 rounded-full bg-white border border-[#DCE4F0] text-xs font-bold text-[#0F172A] active:scale-95 transition-transform cursor-pointer"
                    >
                      {d > 0 ? `+${d}` : d}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Search & Voice Aliases */}
          <div className="frosted-alabaster rounded-3xl p-3.5 space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80] flex items-center gap-1">
              <Tag className="w-3.5 h-3.5 text-[#047857]" /> Voice &amp; Search Aliases (comma separated)
            </label>
            <input
              value={aliasesText}
              onChange={(e) => setAliasesText(e.target.value)}
              placeholder="e.g. maggie, 14 wali maggi, noodles"
              className="w-full px-3.5 py-2 rounded-2xl border border-[#DCE4F0] bg-white text-xs font-medium text-[#0F172A]"
            />
          </div>

          {/* Recent Stock Movements on Existing SKUs */}
          {!isCreate && (
            <div className="frosted-alabaster rounded-3xl p-3.5 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80] flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-[#047857]" /> Recent Stock History
              </div>
              {loadingMovements ? (
                <div className="text-[11px] text-[#5C6B80] py-1">History load ho rahi hai...</div>
              ) : movements.length === 0 ? (
                <div className="text-[11px] text-[#5C6B80] py-1">Abhi koi stock movement darj nahi hai.</div>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {movements.slice(0, 6).map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between text-xs bg-white/85 rounded-xl px-3 py-1.5 border border-[#DCE4F0]"
                    >
                      <div className="min-w-0 pr-2">
                        <span className="font-semibold text-[#0F172A]">
                          {movementLabel(m.movementType)}
                        </span>
                        <span className="text-[10px] text-[#5C6B80] ml-1.5">
                          {m.businessDateIst}
                        </span>
                      </div>
                      <span
                        className={`font-display font-bold tabular-nums shrink-0 ${
                          m.deltaQtyMilli >= 0 ? 'text-[#047857]' : 'text-[#881337]'
                        }`}
                      >
                        {m.deltaQtyMilli > 0 ? '+' : ''}
                        {formatQtyMilli(m.deltaQtyMilli)} {unitLabel} → {formatQtyMilli(m.qtyAfterMilli)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Sticky Action Dock */}
        <div className="px-4 py-3 bg-white/90 border-t border-[#DCE4F0] flex items-center gap-2 shrink-0">
          {!isCreate && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={saving || deleting}
              className={`px-3.5 py-3 rounded-full text-xs font-bold flex items-center gap-1.5 shrink-0 transition-all cursor-pointer ${
                confirmDelete
                  ? 'bg-[#F43F5E] text-white shadow-md'
                  : 'bg-[#FFE4E6] text-[#881337] border border-[#F43F5E]/30'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{confirmDelete ? 'Confirm Delete?' : 'Delete'}</span>
            </button>
          )}
          <button
            type="submit"
            disabled={saving || deleting}
            className="flex-1 py-3 rounded-full bg-gradient-to-r from-[#059669] to-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg disabled:opacity-60 active:scale-[0.98] transition-transform cursor-pointer"
          >
            {isCreate ? <Plus className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            <span>{saving ? 'Saving...' : isCreate ? 'SKU Add Karein' : 'Save Changes'}</span>
          </button>
        </div>
      </motion.form>
    </div>
  );
};
