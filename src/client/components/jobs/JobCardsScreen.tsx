// src/client/components/jobs/JobCardsScreen.tsx
import React, { useState } from 'react';
import { Plus, Wrench, CheckCircle2, Clock, Camera, X } from 'lucide-react';
import type { JobCardDto } from '@shared/contracts';
import { formatInr, rupeesToPaise } from '@shared/currency';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate, formatIstDateDisplay } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';
import { JobCardDetailSheet } from './JobCardDetailSheet';

export const JobCardsScreen: React.FC = () => {
  const { cameraBridge, localStore } = usePlatform();
  const { openJobCards } = useAppState();
  const [filter, setFilter] = useState<'ALL' | 'OPEN' | 'READY' | 'DUE_TODAY'>('ALL');
  const [selectedJob, setSelectedJob] = useState<JobCardDto | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [work, setWork] = useState('');
  const [estimateInr, setEstimateInr] = useState('');
  const [advanceInr, setAdvanceInr] = useState('');
  const [promisedDateIst, setPromisedDateIst] = useState('');
  const [intakePhoto, setIntakePhoto] = useState<File | null>(null);

  const todayIst = getCurrentIstDate();
  const filtered = openJobCards.filter((j) => {
    if (filter === 'OPEN') return j.status === 'OPEN' || j.status === 'IN_PROGRESS';
    if (filter === 'READY') return j.status === 'READY';
    if (filter === 'DUE_TODAY') return j.promisedDateIst === todayIst;
    return true;
  });

  const handleCreateJob = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !subject.trim() || !work.trim()) return;

    const nowMs = Date.now();
    const idempotencyKey = generateUlid(nowMs);
    const cleanPhone = customerPhone.replace(/\D/g, '');
    const meta = {
      idempotencyKey,
      customerName: customerName.trim(),
      customerPhoneE164: cleanPhone.length === 10 ? `+91${cleanPhone}` : null,
      subjectDescription: subject.trim(),
      workInstructions: work.trim(),
      promisedDateIst: promisedDateIst || null,
      initialEstimatePaise: rupeesToPaise(Number(estimateInr || 0)),
      advancePaidPaise: rupeesToPaise(Number(advanceInr || 0)),
      advancePaymentMode: Number(advanceInr || 0) > 0 ? 'CASH' : null,
      businessDateIst: todayIst,
    };
    const photoFile = intakePhoto;

    const optimisticJob: JobCardDto = {
      id: idempotencyKey,
      jobCode: 'NEW',
      partyId: '',
      customerName: meta.customerName,
      customerPhoneE164: meta.customerPhoneE164,
      subjectDescription: meta.subjectDescription,
      workInstructions: meta.workInstructions,
      status: 'OPEN',
      promisedDateIst: meta.promisedDateIst,
      promisedLabel: null,
      initialEstimatePaise: meta.initialEstimatePaise,
      effectiveTotalPaise: meta.initialEstimatePaise,
      advancePaidPaise: meta.advancePaidPaise,
      balanceDuePaise: Math.max(0, meta.initialEstimatePaise - meta.advancePaidPaise),
      intakePhotoUrl: null,
      items: [],
      updatedAtMs: nowMs,
      createdAtMs: nowMs,
    };

    const snap = appStore.captureOptimisticSnapshot();
    const activityId = `job:${idempotencyKey}`;
    appStore.optimisticUpsertJobCard(optimisticJob);
    appStore.beginLiveActivity(activityId, `${meta.customerName} ka job card ban raha hai...`);
    setShowCreate(false);
    setCustomerName('');
    setCustomerPhone('');
    setSubject('');
    setWork('');
    setEstimateInr('');
    setAdvanceInr('');
    setIntakePhoto(null);

    const persist = async () => {
      if (photoFile) {
        const compressed = await cameraBridge.compressShopPhotoUnder300KB(photoFile);
        const fd = new FormData();
        fd.append('meta', JSON.stringify(meta));
        fd.append('intakeImage', compressed.blob, 'intake.webp');
        return apiFetchJson<JobCardDto>('/api/job-cards', { method: 'POST', body: fd });
      }
      return apiFetchJson<JobCardDto>('/api/job-cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(meta),
      });
    };

    void persist()
      .then((res) => {
        appStore.optimisticUpsertJobCard(res.data, idempotencyKey);
        appStore.finishLiveActivity(activityId, 'EMERALD', `${res.data.customerName} ka job card ban gaya!`);
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snap);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Job create failed'
        );
      });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {(
            [
              ['ALL', 'Sab'],
              ['OPEN', 'Open'],
              ['READY', 'Ready'],
              ['DUE_TODAY', 'Aaj Dena Hai'],
            ] as const
          ).map(([code, label]) => (
            <button
              key={code}
              type="button"
              onClick={() => setFilter(code)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
                filter === code
                  ? 'bg-[#0A5C36] text-white border-[#0A5C36]'
                  : 'bg-white text-[#3D474D] border-[#C9C4B8]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="min-h-[40px] px-3 rounded-xl bg-[#0A5C36] text-white font-bold text-xs flex items-center gap-1 shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>New Job</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-[14px] p-6 shadow-card text-center text-sm text-[#3D474D]">
          Koi open job card nahi hai. Bolkar ya + New Job se banayein.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 lg:gap-3.5 items-start">
          {filtered.map((jc) => (
            <button
              key={jc.id}
              type="button"
              onClick={() => setSelectedJob(jc)}
              className="w-full bg-white rounded-[14px] p-3.5 shadow-card text-left space-y-2 active:scale-[0.99]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  {jc.intakePhotoUrl ? (
                    <img
                      src={jc.intakePhotoUrl}
                      alt={jc.subjectDescription}
                      className="w-12 h-12 rounded-lg object-cover border border-[#C9C4B8] shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-[#EFECE4] flex items-center justify-center text-[#3D474D] shrink-0">
                      <Wrench className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-extrabold px-1.5 py-0.5 rounded bg-[#EFECE4]">
                        {jc.jobCode}
                      </span>
                      <span className="font-bold text-base truncate">{jc.customerName}</span>
                    </div>
                    <div className="text-sm font-semibold text-[#111618] truncate">
                      {jc.subjectDescription}
                    </div>
                    <div className="text-xs text-[#3D474D] truncate">{jc.workInstructions}</div>
                  </div>
                </div>

                <span
                  className={`px-2 py-0.5 rounded-md text-xs font-extrabold shrink-0 flex items-center gap-1 ${
                    jc.status === 'READY'
                      ? 'bg-[#E3F7ED] text-[#044B2D]'
                      : 'bg-[#FFF2E0] text-[#7A3700]'
                  }`}
                >
                  {jc.status === 'READY' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                  <span>{jc.status}</span>
                </span>
              </div>

              <div className="pt-1.5 border-t border-[#EFECE4] flex items-center justify-between text-xs font-bold">
                <span className="text-[#3D474D]">
                  {jc.promisedLabel ||
                    (jc.promisedDateIst ? `Due ${formatIstDateDisplay(jc.promisedDateIst)}` : 'No due date')}
                </span>
                <span className="tabular-inr text-sm text-[#111618]">
                  Bal: {formatInr(jc.balanceDuePaise)}{' '}
                  {jc.advancePaidPaise > 0 && `(Adv ${formatInr(jc.advancePaidPaise)})`}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {selectedJob && (
        <JobCardDetailSheet
          job={selectedJob}
          onClose={() => setSelectedJob(null)}
          onUpdated={(updated) => setSelectedJob(updated)}
        />
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end md:items-center justify-center md:p-6">
          <form
            onSubmit={handleCreateJob}
            className="w-full max-w-md md:max-w-lg bg-white rounded-t-2xl md:rounded-2xl md:shadow-2xl p-4 md:p-6 max-h-[90vh] overflow-y-auto space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Naya Job Card</h3>
              <button type="button" onClick={() => setShowCreate(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Customer Naam (e.g. Karthik)"
              className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm font-semibold"
            />
            <input
              type="tel"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="Phone (10 digits, optional)"
              className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm tabular-inr"
            />
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Gaadi / Item (e.g. Activa KA-01 / 2 Blouses)"
              className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm font-semibold"
            />
            <input
              type="text"
              required
              value={work}
              onChange={(e) => setWork(e.target.value)}
              placeholder="Kaam kya karna hai (e.g. Clutch wire + service)"
              className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min="0"
                value={estimateInr}
                onChange={(e) => setEstimateInr(e.target.value)}
                placeholder="Estimate ₹"
                className="px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm font-bold tabular-inr"
              />
              <input
                type="number"
                min="0"
                value={advanceInr}
                onChange={(e) => setAdvanceInr(e.target.value)}
                placeholder="Advance ₹"
                className="px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm font-bold tabular-inr"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={promisedDateIst}
                onChange={(e) => setPromisedDateIst(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl border border-[#C9C4B8] text-sm"
              />
              <label className="px-3 py-2.5 rounded-xl bg-[#EFECE4] border border-[#C9C4B8] text-xs font-bold flex items-center gap-1 cursor-pointer">
                <Camera className="w-4 h-4" />
                <span>{intakePhoto ? 'Photo OK' : 'Photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => setIntakePhoto(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            <button
              type="submit"
              className="w-full min-h-[50px] rounded-xl bg-[#0A5C36] text-white font-bold text-base"
            >
              Job Card Banayein
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
