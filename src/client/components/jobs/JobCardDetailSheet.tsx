// src/client/components/jobs/JobCardDetailSheet.tsx
import React, { useState } from 'react';
import { X, Plus, CheckCircle2, MessageCircle, IndianRupee } from 'lucide-react';
import type { JobCardDto } from '@shared/contracts';
import { formatInr, formatQtyMilli, rupeesToPaise } from '@shared/currency';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';

interface Props {
  job: JobCardDto;
  onClose: () => void;
  onUpdated: (job: JobCardDto) => void;
}

export const JobCardDetailSheet: React.FC<Props> = ({ job, onClose, onUpdated }) => {
  const { shareBridge, localStore } = usePlatform();
  const { shop } = useAppState();
  const [partName, setPartName] = useState('');
  const [partPriceInr, setPartPriceInr] = useState('');
  const [partKind, setPartKind] = useState<'SPARE_PART' | 'LABOR_CHARGE'>('SPARE_PART');
  const [settleMode, setSettleMode] = useState<'CASH' | 'UPI' | 'UDHAAR'>('UPI');
  const [pickupMessage, setPickupMessage] = useState<string | null>(null);

  const handleAddPart = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = partName.trim();
    const pricePaise = rupeesToPaise(Number(partPriceInr || 0));
    if (!cleanName || pricePaise < 0) return;

    const prevJob = job;
    const tempItemId = generateUlid();
    const unitLbl = partKind === 'LABOR_CHARGE' ? 'service' : 'pcs';
    const nextTotal = Math.max(job.initialEstimatePaise, job.items.reduce((s, i) => s + i.lineTotalPaise, 0) + pricePaise);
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
          itemKind: partKind,
        },
      ],
      effectiveTotalPaise: nextTotal,
      balanceDuePaise: Math.max(0, nextTotal - job.advancePaidPaise),
      updatedAtMs: Date.now(),
    };

    const activityId = `job-item:${tempItemId}`;
    onUpdated(optimisticJob);
    setPartName('');
    setPartPriceInr('');
    appStore.beginLiveActivity(activityId, `${cleanName} job card mein jud raha hai...`);

    void apiFetchJson<JobCardDto>(`/api/job-cards/${encodeURIComponent(job.id)}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: tempItemId,
        itemKind: partKind,
        description: cleanName,
        qtyMilli: 1000,
        unitLabel: unitLbl,
        unitPricePaise: pricePaise,
        businessDateIst: getCurrentIstDate(),
      }),
    })
      .then((res) => {
        onUpdated(res.data);
        appStore.finishLiveActivity(activityId, 'EMERALD', 'Part / Mazdoori add ho gayi!');
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch((err) => {
        onUpdated(prevJob);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Add item failed'
        );
      });
  };

  const handleMarkReady = () => {
    const prevJob = job;
    const optimisticJob: JobCardDto = { ...job, status: 'READY', updatedAtMs: Date.now() };
    const activityId = `job-ready:${job.id}`;

    onUpdated(optimisticJob);
    appStore.beginLiveActivity(activityId, 'Job card READY mark ho raha hai...');

    void apiFetchJson<{
      jobCard: JobCardDto;
      whatsappMessage: string;
      upiUri?: string;
    }>(`/api/job-cards/${encodeURIComponent(job.id)}/ready`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
      .then((res) => {
        onUpdated(res.data.jobCard);
        setPickupMessage(res.data.whatsappMessage);
        appStore.finishLiveActivity(activityId, 'EMERALD', 'Job READY mark ho gaya!');
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch((err) => {
        onUpdated(prevJob);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Ready failed'
        );
      });
  };

  const handleSettle = () => {
    const snap = appStore.captureOptimisticSnapshot();
    appStore.removeCommittedEntityLocally('JOB_CARD', job.id);
    appStore.showToast('EMERALD', 'Bill clear aur Job deliver ho gaya!');
    onClose();

    void apiFetchJson<{ jobCard: JobCardDto }>(
      `/api/job-cards/${encodeURIComponent(job.id)}/settle`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: generateUlid(),
          businessDateIst: getCurrentIstDate(),
          paymentLegs:
            job.balanceDuePaise > 0
              ? [{ paymentMode: settleMode, amountPaise: job.balanceDuePaise }]
              : [{ paymentMode: 'CASH', amountPaise: Math.max(100, job.effectiveTotalPaise) }],
        }),
      }
    )
      .then((res) => {
        onUpdated(res.data.jobCard);
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snap);
        appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Settle failed');
      });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end md:items-center justify-center md:p-6">
      <div className="w-full max-w-md md:max-w-2xl bg-white rounded-t-2xl md:rounded-2xl md:shadow-2xl p-4 md:p-6 max-h-[90vh] overflow-y-auto space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="text-xs font-extrabold px-2 py-0.5 rounded bg-[#EFECE4]">
              {job.jobCode} • {job.status}
            </span>
            <h3 className="text-lg font-bold mt-1">{job.customerName}</h3>
            <div className="text-sm font-semibold text-[#3D474D]">{job.subjectDescription}</div>
          </div>
          <button type="button" onClick={onClose} className="p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        {job.intakePhotoUrl && (
          <img
            src={job.intakePhotoUrl}
            alt={job.subjectDescription}
            className="w-full h-40 object-cover rounded-xl border border-[#C9C4B8]"
          />
        )}

        {/* Running Parts & Estimate */}
        <div className="bg-[#F6F4EE] rounded-xl p-3 space-y-1.5">
          <div className="text-xs font-extrabold uppercase text-[#3D474D]">
            Parts &amp; Kaam Hisaab
          </div>
          {job.items.map((it) => (
            <div key={it.id} className="flex items-center justify-between text-sm">
              <span>
                {it.description} ({formatQtyMilli(it.qtyMilli)} {it.unitLabel})
              </span>
              <span className="font-bold tabular-inr">{formatInr(it.lineTotalPaise)}</span>
            </div>
          ))}
          <div className="border-t border-[#C9C4B8] pt-1.5 flex items-center justify-between text-sm font-bold">
            <span>Total ({formatInr(job.advancePaidPaise)} Adv)</span>
            <span className="text-lg font-extrabold tabular-inr text-[#044B2D]">
              Baaki {formatInr(job.balanceDuePaise)}
            </span>
          </div>
        </div>

        {/* Add Mid-Job Part / Labor */}
        {job.status !== 'DELIVERED' && (
          <form onSubmit={handleAddPart} className="space-y-2 border border-[#C9C4B8] rounded-xl p-3">
            <div className="text-xs font-bold text-[#3D474D]">Mid-Job Part / Labor Jodein</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPartKind('SPARE_PART')}
                className={`py-1.5 rounded-lg text-xs font-bold border ${
                  partKind === 'SPARE_PART' ? 'bg-[#E3F7ED] border-[#066E43]' : 'border-[#C9C4B8]'
                }`}
              >
                Spare Part
              </button>
              <button
                type="button"
                onClick={() => setPartKind('LABOR_CHARGE')}
                className={`py-1.5 rounded-lg text-xs font-bold border ${
                  partKind === 'LABOR_CHARGE' ? 'bg-[#E3F7ED] border-[#066E43]' : 'border-[#C9C4B8]'
                }`}
              >
                Labor / Service
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={partName}
                onChange={(e) => setPartName(e.target.value)}
                placeholder="Spark Plug / Brake Shoe"
                className="flex-1 px-2.5 py-2 rounded-lg border border-[#C9C4B8] text-sm"
              />
              <input
                type="number"
                min="0"
                value={partPriceInr}
                onChange={(e) => setPartPriceInr(e.target.value)}
                placeholder="₹"
                className="w-24 px-2.5 py-2 rounded-lg border border-[#C9C4B8] text-sm font-bold tabular-inr"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-lg bg-[#EFECE4] text-[#111618] font-bold text-sm flex items-center justify-center gap-1 active:scale-[0.99] transition-transform"
            >
              <Plus className="w-4 h-4" />
              <span>Add Part / Charge</span>
            </button>
          </form>
        )}

        {/* Stage 3 Ready + WhatsApp Pickup Alert */}
        {job.status !== 'READY' && job.status !== 'DELIVERED' && (
          <button
            type="button"
            onClick={handleMarkReady}
            className="w-full min-h-[48px] rounded-xl bg-[#066E43] text-white font-bold text-base flex items-center justify-center gap-2 active:scale-[0.99] transition-transform"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>Kaam Ready Karein</span>
          </button>
        )}

        {(job.status === 'READY' || pickupMessage) && (
          <button
            type="button"
            onClick={() => {
              const msg =
                pickupMessage ||
                `Namaste ${job.customerName}, ${shop?.shopName ?? 'Dukaan'} (${job.jobCode}): ${job.subjectDescription} READY hai! Balance: ${formatInr(job.balanceDuePaise)}`;
              void shareBridge.openWhatsApp(job.customerPhoneE164, msg);
            }}
            className="w-full min-h-[48px] rounded-xl bg-[#E3F7ED] border border-[#066E43] text-[#044B2D] font-bold text-base flex items-center justify-center gap-2"
          >
            <MessageCircle className="w-5 h-5" />
            <span>Send Pickup WhatsApp</span>
          </button>
        )}

        {/* Stage 4 Pickup Settlement */}
        {job.status !== 'DELIVERED' && (
          <div className="border-t border-[#EFECE4] pt-3 space-y-2">
            <div className="text-xs font-bold text-[#3D474D]">Pickup Settlement Mode</div>
            <div className="grid grid-cols-3 gap-2">
              {(['CASH', 'UPI', 'UDHAAR'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSettleMode(m)}
                  className={`py-2 rounded-lg text-xs font-bold border ${
                    settleMode === m
                      ? 'bg-[#0A5C36] text-white border-[#0A5C36]'
                      : 'border-[#C9C4B8]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleSettle}
              className="w-full min-h-[50px] rounded-xl bg-[#111618] text-white font-bold text-base flex items-center justify-center gap-1.5 active:scale-[0.99] transition-transform"
            >
              <IndianRupee className="w-4 h-4" />
              <span>Bill Clear &amp; Deliver ({formatInr(job.balanceDuePaise)})</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
