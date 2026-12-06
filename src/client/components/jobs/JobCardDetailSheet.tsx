// src/client/components/jobs/JobCardDetailSheet.tsx
import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  CheckCircle2,
  MessageCircle,
  PackagePlus,
  Plus,
  Sparkles,
  Wrench,
  X,
  ZoomIn,
} from 'lucide-react';
import type { JobCardDto } from '@shared/contracts';
import { formatInr, formatQtyMilli, rupeesToPaise } from '@shared/currency';
import { formatIstDateDisplay, getCurrentIstDate } from '@shared/istDate';
import { generateUlid } from '@shared/ulid';
import { usePlatform } from '../../adapters/PlatformProvider';
import {
  apiFetchJson,
  appStore,
  fetchAndHydrateBootstrap,
  useAppState,
} from '../../state/appStore';

interface Props {
  job: JobCardDto;
  initialFocusAddPart?: boolean;
  onClose: () => void;
  onUpdated: (updated: JobCardDto) => void;
}

const PROGRESS_NODES: Array<{ key: 'INTAKE' | 'PARTS' | 'READY' | 'DONE'; label: string }> = [
  { key: 'INTAKE', label: 'Intake' },
  { key: 'PARTS', label: 'Parts' },
  { key: 'READY', label: 'Ready' },
  { key: 'DONE', label: 'Done' },
];

const QUICK_PARTS: Array<{ name: string; priceInr: number; kind: 'SPARE_PART' | 'LABOR_CHARGE' }> = [
  { name: 'Service Charge', priceInr: 250, kind: 'LABOR_CHARGE' },
  { name: 'Brake Pad', priceInr: 320, kind: 'SPARE_PART' },
  { name: 'Engine Oil', priceInr: 450, kind: 'SPARE_PART' },
];

export function computeJobProgressStage(job: JobCardDto): number {
  if (job.status === 'DELIVERED') return 3;
  if (job.status === 'READY') return 2;
  if (job.status === 'IN_PROGRESS' || job.items.length > 0) return 1;
  return 0;
}

export const JobCardDetailSheet: React.FC<Props> = ({
  job,
  initialFocusAddPart = false,
  onClose,
  onUpdated,
}) => {
  const { localStore, shareBridge } = usePlatform();
  const shop = useAppState().shop;

  const [partKind, setPartKind] = useState<'SPARE_PART' | 'LABOR_CHARGE'>('SPARE_PART');
  const [partName, setPartName] = useState('');
  const [partPriceInr, setPartPriceInr] = useState('');
  const [pickupMessage, setPickupMessage] = useState<string | null>(null);
  const [settleMode, setSettleMode] = useState<'CASH' | 'UPI' | 'UDHAAR'>('UPI');
  const [showPhotoLightbox, setShowPhotoLightbox] = useState(false);

  const stageIdx = computeJobProgressStage(job);

  const addItem = async (custom?: {
    name: string;
    priceInr: number;
    kind: 'SPARE_PART' | 'LABOR_CHARGE';
  }) => {
    const cleanName = (custom ? custom.name : partName).trim();
    const numericPrice = custom ? custom.priceInr : Number(partPriceInr);
    if (!cleanName || !Number.isFinite(numericPrice) || numericPrice < 0) return;

    const kind = custom ? custom.kind : partKind;
    const pricePaise = rupeesToPaise(numericPrice);
    const unitLbl = kind === 'LABOR_CHARGE' ? 'service' : 'pcs';
    const nextTotal = Math.max(
      job.initialEstimatePaise,
      job.items.reduce((s, i) => s + i.lineTotalPaise, 0) + pricePaise,
    );
    const tempItemId = generateUlid();

    const optimisticJob: JobCardDto = {
      ...job,
      status: job.status === 'OPEN' ? 'IN_PROGRESS' : job.status,
      items: [
        ...job.items,
        {
          id: tempItemId,
          inventoryItemId: null,
          description: cleanName,
          qtyMilli: 1000,
          unitLabel: unitLbl,
          unitPricePaise: pricePaise,
          lineTotalPaise: pricePaise,
          itemKind: kind,
        },
      ],
      effectiveTotalPaise: nextTotal,
      balanceDuePaise: Math.max(0, nextTotal - job.advancePaidPaise),
      updatedAtMs: Date.now(),
    };

    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = `job-item:${tempItemId}`;
    if (!custom) {
      setPartName('');
      setPartPriceInr('');
    }
    appStore.optimisticUpsertJobCard(optimisticJob);
    onUpdated(optimisticJob);
    appStore.beginLiveActivity(activityId, `${cleanName} job mein jod rahe hain...`);

    void apiFetchJson<JobCardDto>(
      `/api/job-cards/${encodeURIComponent(job.id)}/items`,
      {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: tempItemId,
          itemKind: kind,
          description: cleanName,
          inventoryItemId: null,
          qtyMilli: 1000,
          unitLabel: unitLbl,
          unitPricePaise: pricePaise,
          businessDateIst: getCurrentIstDate(),
        }),
      },
    )
      .then((res) => {
        appStore.optimisticUpsertJobCard(res.data);
        onUpdated(res.data);
        appStore.finishLiveActivity(activityId, 'EMERALD', `${cleanName} joda gaya`);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snapshot);
        onUpdated(job);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Part save nahi ho paaya',
        );
      });
  };

  const handleMarkReady = async () => {
    const snapshot = appStore.captureOptimisticSnapshot();
    const optimisticJob: JobCardDto = { ...job, status: 'READY', updatedAtMs: Date.now() };
    const activityId = `job-ready:${job.id}`;

    appStore.optimisticUpsertJobCard(optimisticJob);
    onUpdated(optimisticJob);
    appStore.beginLiveActivity(activityId, `${job.customerName} ka kaam READY mark ho raha hai...`);

    try {
      const res = await apiFetchJson<{
        jobCard: JobCardDto;
        whatsappMessage: string;
      }>(`/api/job-cards/${encodeURIComponent(job.id)}/ready`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      appStore.optimisticUpsertJobCard(res.data.jobCard);
      onUpdated(res.data.jobCard);
      setPickupMessage(res.data.whatsappMessage);
      appStore.finishLiveActivity(
        activityId,
        'EMERALD',
        `${res.data.jobCard.customerName} ka kaam READY hai!`,
      );
    } catch (err) {
      appStore.restoreOptimisticSnapshot(snapshot);
      onUpdated(job);
      appStore.finishLiveActivity(
        activityId,
        'CRIMSON',
        err instanceof Error ? err.message : 'Status update failed',
      );
    }
  };

  const handleSettle = async () => {
    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = `job-settle:${job.id}`;

    appStore.removeCommittedEntityLocally('JOB_CARD', job.id);
    appStore.beginLiveActivity(activityId, `${job.customerName} ka bill clear ho raha hai...`);
    onClose();

    try {
      await apiFetchJson<{ jobCard: JobCardDto }>(
        `/api/job-cards/${encodeURIComponent(job.id)}/settle`,
        {
          method: 'POST',
          body: JSON.stringify({
            idempotencyKey: generateUlid(),
            businessDateIst: getCurrentIstDate(),
            paymentLegs:
              job.balanceDuePaise > 0
                ? [{ paymentMode: settleMode, amountPaise: job.balanceDuePaise }]
                : [{ paymentMode: 'CASH', amountPaise: Math.max(100, job.effectiveTotalPaise) }],
          }),
        },
      );
      appStore.finishLiveActivity(activityId, 'EMERALD', `${job.customerName} bill clear & delivered!`);
      void fetchAndHydrateBootstrap(localStore.hydrateFromBootstrap);
    } catch (err) {
      appStore.restoreOptimisticSnapshot(snapshot);
      appStore.finishLiveActivity(
        activityId,
        'CRIMSON',
        err instanceof Error ? err.message : 'Settlement failed',
      );
    }
  };

  const statusBadgeClass =
    job.status === 'READY'
      ? 'bg-[#D1FAE5] text-[#064E3B] border-[#10B981]/30'
      : job.status === 'DELIVERED'
        ? 'bg-slate-900 text-[#00F5A0] border-slate-700'
        : 'bg-[#FEF3C7] text-[#78350F] border-[#F59E0B]/30';

  const readyWhatsappMsg =
    pickupMessage ||
    `Namaste ${job.customerName}, ${shop?.shopName ?? 'Dukaan'} (${job.jobCode}): ${job.subjectDescription} READY hai! Balance: ${formatInr(job.balanceDuePaise)}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#080C14]/75 backdrop-blur-md flex items-end justify-center p-2 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-[max(env(safe-area-inset-bottom,0px),10px)] sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ opacity: 0, y: 36 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 24 }}
        transition={{ duration: 0.28, ease: [0.2, 0, 0, 1] }}
        className="w-full max-w-md bg-[#F2F5FA] border border-white/50 rounded-[28px] shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-env(safe-area-inset-top,0px)-24px)]"
      >
        {/* Top Obsidian Cockpit Header */}
        <div className="obsidian-glass px-5 pt-4 pb-5 text-white shrink-0">
          <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-3" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/10 text-[#00F5A0] border border-white/15 tracking-wide">
                  #{job.jobCode}
                </span>
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${statusBadgeClass}`}
                >
                  {job.status.replace('_', ' ')}
                </span>
                {job.promisedDateIst && (
                  <span className="text-[11px] font-semibold text-slate-300">
                    Due {formatIstDateDisplay(job.promisedDateIst)}
                  </span>
                )}
              </div>
              <h3 className="font-display text-xl font-bold text-white mt-2 truncate">
                {job.customerName}
              </h3>
              <p className="text-xs text-slate-300 font-medium truncate">
                {job.subjectDescription} • {job.workInstructions}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close job sheet"
              className="w-9 h-9 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-slate-300 hover:text-white shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 4-Node Illuminated Progress Track */}
          <div className="mt-4 pt-3 border-t border-white/10">
            <div className="flex items-center justify-between gap-1">
              {PROGRESS_NODES.map((node, i) => {
                const completed = i <= stageIdx;
                const current = i === stageIdx;
                return (
                  <React.Fragment key={node.key}>
                    <div className="flex flex-col items-center gap-1 min-w-[48px]">
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold transition-all ${
                          completed
                            ? 'bg-gradient-to-br from-[#00F5A0] to-[#059669] text-[#080C14] shadow-[0_0_12px_rgba(0,245,160,0.45)]'
                            : 'bg-white/10 text-slate-400 border border-white/15'
                        } ${current ? 'ring-2 ring-[#00F5A0]/40 scale-105' : ''}`}
                      >
                        {completed ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : i + 1}
                      </div>
                      <span
                        className={`text-[10px] font-semibold tracking-wide ${
                          completed ? 'text-[#00F5A0]' : 'text-slate-400'
                        }`}
                      >
                        {node.label}
                      </span>
                    </div>
                    {i < PROGRESS_NODES.length - 1 && (
                      <div
                        className={`flex-1 h-0.5 rounded-full -mt-4 ${
                          i < stageIdx
                            ? 'bg-gradient-to-r from-[#00F5A0] to-[#00D9F5]'
                            : 'bg-white/15'
                        }`}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </div>

        {/* Scrollable Quartz Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5 no-scrollbar">
          {/* Intake Proof Photo */}
          {job.intakePhotoUrl && (
            <button
              type="button"
              onClick={() => setShowPhotoLightbox(true)}
              className="relative w-full h-36 rounded-2xl overflow-hidden border border-[#DCE4F0] shadow-sm group text-left"
            >
              <img
                src={job.intakePhotoUrl}
                alt={job.subjectDescription}
                className="w-full h-full object-cover"
              />
              <span className="absolute bottom-2 right-2 px-2.5 py-1 rounded-full bg-[#080C14]/80 text-white text-[11px] font-semibold flex items-center gap-1">
                <ZoomIn className="w-3.5 h-3.5 text-[#00F5A0]" /> Intake Photo
              </span>
            </button>
          )}

          {/* Telemetry Balance Matrix */}
          <div className="grid grid-cols-3 gap-2">
            <div className="frosted-alabaster rounded-2xl p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C6B80]">
                Estimate
              </div>
              <div className="font-display text-base font-bold text-[#0F172A] tabular-nums mt-0.5">
                {formatInr(job.effectiveTotalPaise)}
              </div>
            </div>
            <div className="frosted-alabaster rounded-2xl p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C6B80]">
                Advance
              </div>
              <div className="font-display text-base font-bold text-[#047857] tabular-nums mt-0.5">
                {formatInr(job.advancePaidPaise)}
              </div>
            </div>
            <div className="frosted-alabaster rounded-2xl p-3 border-[#F59E0B]/40">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#78350F]">
                Baaki Due
              </div>
              <div className="font-display text-base font-bold text-[#0F172A] tabular-nums mt-0.5">
                {formatInr(job.balanceDuePaise)}
              </div>
            </div>
          </div>

          {/* Parts & Labor Items Card */}
          <div className="frosted-alabaster rounded-3xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#475569]">
                Parts &amp; Mehnat ({job.items.length})
              </span>
              <span className="font-display text-sm font-bold text-[#0F172A] tabular-nums">
                Total {formatInr(job.effectiveTotalPaise)}
              </span>
            </div>

            {job.items.length === 0 ? (
              <div className="text-xs text-[#5C6B80] py-2 bg-[#E8EEF7]/60 rounded-xl px-3">
                Abhi koi extra spare part ya labor charge nahi joda gaya hai.
              </div>
            ) : (
              <div className="space-y-1.5">
                {job.items.map((it) => (
                  <div
                    key={it.id}
                    className="flex items-center justify-between text-xs bg-white/80 rounded-xl px-3 py-2 border border-[#DCE4F0]"
                  >
                    <span className="font-semibold text-[#0F172A] truncate pr-2">
                      {it.description}{' '}
                      <span className="text-[#5C6B80] font-normal">
                        ({formatQtyMilli(it.qtyMilli)} {it.unitLabel})
                      </span>
                    </span>
                    <span className="font-display font-bold text-[#0F172A] tabular-nums shrink-0">
                      {formatInr(it.lineTotalPaise)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Quick Add Part / Labor Section */}
            {job.status !== 'DELIVERED' && (
              <div className="pt-2 border-t border-[#DCE4F0] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPartKind('SPARE_PART')}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold flex items-center gap-1 transition-all ${
                        partKind === 'SPARE_PART'
                          ? 'bg-[#080C14] text-[#00F5A0]'
                          : 'bg-[#E8EEF7] text-[#475569]'
                      }`}
                    >
                      <PackagePlus className="w-3 h-3" /> Spare Part
                    </button>
                    <button
                      type="button"
                      onClick={() => setPartKind('LABOR_CHARGE')}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold flex items-center gap-1 transition-all ${
                        partKind === 'LABOR_CHARGE'
                          ? 'bg-[#080C14] text-[#00F5A0]'
                          : 'bg-[#E8EEF7] text-[#475569]'
                      }`}
                    >
                      <Wrench className="w-3 h-3" /> Mehnat
                    </button>
                  </div>
                  {initialFocusAddPart && (
                    <span className="text-[10px] font-bold text-[#047857] uppercase">
                      Quick Add
                    </span>
                  )}
                </div>

                {/* 1-Tap Preset Chips */}
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {QUICK_PARTS.map((qp) => (
                    <button
                      key={qp.name}
                      type="button"
                      onClick={() => void addItem(qp)}
                      className="px-2.5 py-1.5 rounded-full bg-white border border-[#DCE4F0] text-[11px] font-semibold text-[#0F172A] whitespace-nowrap active:scale-95 transition-transform"
                    >
                      + {qp.name} ₹{qp.priceInr}
                    </button>
                  ))}
                </div>

                <div className="flex gap-2">
                  <input
                    value={partName}
                    onChange={(e) => setPartName(e.target.value)}
                    placeholder="Part / kaam naam"
                    autoFocus={initialFocusAddPart}
                    className="flex-1 px-3 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#047857]"
                  />
                  <input
                    value={partPriceInr}
                    onChange={(e) => setPartPriceInr(e.target.value)}
                    type="number"
                    min="0"
                    placeholder="₹"
                    className="w-20 px-3 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-xs font-bold tabular-nums text-[#0F172A] focus:outline-none focus:border-[#047857]"
                  />
                  <button
                    type="button"
                    onClick={() => void addItem()}
                    className="px-3.5 py-2.5 rounded-2xl bg-[#047857] text-white text-xs font-bold flex items-center gap-1 active:scale-95 transition-transform"
                  >
                    <Plus className="w-4 h-4" /> Add
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Ready Action */}
          {job.status !== 'READY' && job.status !== 'DELIVERED' && (
            <button
              type="button"
              onClick={() => void handleMarkReady()}
              className="w-full py-3.5 rounded-full bg-white border-2 border-[#047857] text-[#047857] font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-transform"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Kaam Ready Mark Karein</span>
            </button>
          )}

          {/* WhatsApp Ready Alert */}
          {(job.status === 'READY' || pickupMessage) && (
            <button
              type="button"
              onClick={() => void shareBridge.openWhatsApp(job.customerPhoneE164, readyWhatsappMsg)}
              className="w-full py-3.5 rounded-full bg-[#D1FAE5] text-[#064E3B] border border-[#10B981]/30 font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp Pickup Alert Bhejein</span>
            </button>
          )}
        </div>

        {/* Bottom Obsidian Pickup Settlement Drawer */}
        {job.status !== 'DELIVERED' && (
          <div className="obsidian-glass px-4 py-4 border-t border-white/15 shrink-0 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#00F5A0]" />
                Pickup Settlement
              </span>
              <span className="font-display text-sm font-bold text-[#00F5A0] tabular-nums">
                {formatInr(job.balanceDuePaise)}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(['CASH', 'UPI', 'UDHAAR'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSettleMode(m)}
                  className={`py-2.5 rounded-full text-xs font-bold transition-all ${
                    settleMode === m
                      ? 'bg-[#00F5A0] text-[#080C14] shadow-[0_0_16px_rgba(0,245,160,0.3)]'
                      : 'bg-white/10 text-slate-200 border border-white/10'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleSettle()}
              className="w-full py-3.5 rounded-full bg-gradient-to-r from-[#059669] to-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-transform"
            >
              <CheckCircle2 className="w-4 h-4 text-[#00F5A0]" />
              <span>Bill Clear &amp; Deliver ({formatInr(job.balanceDuePaise)})</span>
            </button>
          </div>
        )}
      </motion.div>

      {showPhotoLightbox && job.intakePhotoUrl && (
        <div
          className="fixed inset-0 z-[60] bg-black/90 flex flex-col items-center justify-center p-4"
          onClick={() => setShowPhotoLightbox(false)}
        >
          <img
            src={job.intakePhotoUrl}
            alt={job.subjectDescription}
            className="max-w-full max-h-[82dvh] rounded-2xl object-contain"
          />
          <button
            type="button"
            onClick={() => setShowPhotoLightbox(false)}
            className="mt-4 px-5 py-2 rounded-full bg-white text-[#0F172A] text-xs font-bold"
          >
            Band Karein
          </button>
        </div>
      )}
    </div>
  );
};
