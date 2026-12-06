// src/client/components/jobs/JobCardsScreen.tsx
import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Camera,
  Check,
  Clock,
  MessageCircle,
  Plus,
  Scissors,
  Smartphone,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { BoloKhataMicEmblem } from '../layout/BoloKhataLogo';
import type { JobCardDto } from '@shared/contracts';
import { formatInr, rupeesToPaise } from '@shared/currency';
import { formatIstDateDisplay, getCurrentIstDate } from '@shared/istDate';
import { generateUlid } from '@shared/ulid';
import { usePlatform } from '../../adapters/PlatformProvider';
import { useVoiceCapture } from '../../hooks/useVoiceCapture';
import {
  apiFetchJson,
  appStore,
  fetchAndHydrateBootstrap,
  useAppState,
} from '../../state/appStore';
import { JobCardDetailSheet, computeJobProgressStage } from './JobCardDetailSheet';
import { VoiceTurnStatusStrip } from '../voice/VoiceTurnStatusStrip';

type FilterMode = 'ALL' | 'READY' | 'DUE_TODAY';

const TRACK_NODES = ['Intake', 'Parts', 'Ready', 'Done'] as const;

export const JobCardsScreen: React.FC = () => {
  const { cameraBridge, localStore, shareBridge } = usePlatform();
  const { openJobCards, shop, focusedJobCardId } = useAppState();
  const { triggerTapVoice, orbState } = useVoiceCapture();

  const [filter, setFilter] = useState<FilterMode>('ALL');
  const [selectedJob, setSelectedJob] = useState<JobCardDto | null>(null);
  const [focusAddPart, setFocusAddPart] = useState(false);
  const [showCreateSheet, setShowCreateSheet] = useState(false);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [work, setWork] = useState('');
  const [estimateInr, setEstimateInr] = useState('');
  const [advanceInr, setAdvanceInr] = useState('');
  const [promisedDateIst, setPromisedDateIst] = useState('');
  const [intakePhoto, setIntakePhoto] = useState<File | null>(null);

  const todayIst = getCurrentIstDate();

  // Auto-open spotlighted job when navigated from Home screen
  useEffect(() => {
    if (!focusedJobCardId) return;
    const found = openJobCards.find((j) => j.id === focusedJobCardId);
    if (found) {
      setFocusAddPart(false);
      setSelectedJob(found);
    }
  }, [focusedJobCardId, openJobCards]);

  // Keep selectedJob synced with store updates
  useEffect(() => {
    if (!selectedJob) return;
    const fresh = openJobCards.find((j) => j.id === selectedJob.id);
    if (fresh && fresh !== selectedJob) {
      setSelectedJob(fresh);
    }
  }, [openJobCards, selectedJob]);

  const filtered = openJobCards.filter((j) => {
    if (filter === 'READY') return j.status === 'READY';
    if (filter === 'DUE_TODAY') return j.promisedDateIst === todayIst;
    return true;
  });

  const readyCount = openJobCards.filter((j) => j.status === 'READY').length;
  const dueTodayCount = openJobCards.filter((j) => j.promisedDateIst === todayIst).length;

  const isTailor = shop?.tradeCategory === 'TAILOR_BOUTIQUE';
  const isMobileRepair = shop?.tradeCategory === 'ELECTRONICS_MOBILE_REPAIR';

  const TradeIcon = isTailor ? Scissors : isMobileRepair ? Smartphone : Wrench;
  const voiceHint = isTailor
    ? 'Bolo: "Sunita ka blouse stitching 650, kal sham"'
    : 'Bolo: "Ramesh ki Activa service 850, 300 advance mila"';

  const closeDetailSheet = () => {
    setSelectedJob(null);
    setFocusAddPart(false);
    if (focusedJobCardId) {
      appStore.setState({ focusedJobCardId: null });
    }
  };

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
      advancePaymentMode: Number(advanceInr || 0) > 0 ? ('CASH' as const) : null,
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

    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = `job:${idempotencyKey}`;
    appStore.optimisticUpsertJobCard(optimisticJob);
    appStore.beginLiveActivity(activityId, `${meta.customerName} ka job card ban raha hai...`);

    setCustomerName('');
    setCustomerPhone('');
    setSubject('');
    setWork('');
    setEstimateInr('');
    setAdvanceInr('');
    setPromisedDateIst('');
    setIntakePhoto(null);
    setShowCreateSheet(false);

    void (async () => {
      if (photoFile) {
        const { blob, mimeType } = await cameraBridge.compressShopPhotoUnder300KB(photoFile);
        const fd = new FormData();
        fd.append('meta', JSON.stringify(meta));
        fd.append('intakeImage', blob, `intake.${mimeType.includes('png') ? 'png' : 'jpg'}`);
        return apiFetchJson<JobCardDto>('/api/job-cards', { method: 'POST', body: fd });
      }
      return apiFetchJson<JobCardDto>('/api/job-cards', {
        method: 'POST',
        body: JSON.stringify(meta),
      });
    })()
      .then((res) => {
        appStore.optimisticUpsertJobCard(res.data, idempotencyKey);
        appStore.finishLiveActivity(
          activityId,
          'EMERALD',
          `${res.data.customerName} ka job card ban gaya!`,
        );
        void fetchAndHydrateBootstrap(localStore.hydrateFromBootstrap);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snapshot);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Job card save failed',
        );
      });
  };

  return (
    <div className="space-y-3.5 pb-6">
      {/* Top Obsidian Voice Whisper Pill */}
      <div className="obsidian-glass rounded-[24px] p-3.5 text-white shadow-lg flex items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => void triggerTapVoice({ screenContextOverride: 'JOB_CARDS' })}
          className="flex-1 flex items-center gap-2.5 text-left min-w-0 group"
        >
          <span
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 border border-white/25 ${
              orbState.phase === 'LISTENING'
                ? 'liquid-orb-solar animate-pulse'
                : 'liquid-orb-emerald'
            }`}
          >
            <BoloKhataMicEmblem
              size={25}
              rupeeColor={orbState.phase === 'LISTENING' ? '#DD2476' : '#00A870'}
            />
          </span>
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#00F5A0] flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> Voice Job Intake
            </div>
            <div className="text-xs font-medium text-slate-200 truncate">{voiceHint}</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setShowCreateSheet(true)}
          className="px-3.5 py-2 rounded-full bg-white text-[#080C14] font-bold text-xs flex items-center gap-1 shrink-0 active:scale-95 transition-transform"
        >
          <Plus className="w-3.5 h-3.5" /> New Job
        </button>
      </div>

      <VoiceTurnStatusStrip currentScreen="JOB_CARDS" />

      {/* Stage Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {(
          [
            { id: 'ALL' as const, label: `All Active (${openJobCards.length})` },
            { id: 'READY' as const, label: `Ready (${readyCount})` },
            { id: 'DUE_TODAY' as const, label: `Aaj Due (${dueTodayCount})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3.5 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
              filter === tab.id
                ? 'bg-[#080C14] text-white shadow-sm'
                : 'frosted-alabaster text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Job Pipeline Cards */}
      {filtered.length === 0 ? (
        <div className="frosted-alabaster rounded-3xl p-8 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-[#E8EEF7] text-[#047857] flex items-center justify-center mx-auto">
            <TradeIcon className="w-6 h-6" />
          </div>
          <div className="font-display text-base font-bold text-[#0F172A]">
            Koi active job card nahi hai
          </div>
          <p className="text-xs text-[#5C6B80] max-w-xs mx-auto">
            Mic dabake bolein ya upar &ldquo;+ New Job&rdquo; se naya kaam card shuru karein.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((jc) => {
            const stageIdx = computeJobProgressStage(jc);
            const isOverdue = Boolean(
              jc.promisedDateIst && jc.promisedDateIst < todayIst && jc.status !== 'DELIVERED',
            );
            const isDueToday = jc.promisedDateIst === todayIst && jc.status !== 'DELIVERED';
            const slaPill =
              jc.status === 'READY'
                ? { label: 'READY', cls: 'bg-[#D1FAE5] text-[#064E3B]' }
                : isOverdue
                  ? { label: 'OVERDUE', cls: 'bg-[#FFE4E6] text-[#881337]' }
                  : isDueToday
                    ? { label: 'AAJ DUE', cls: 'bg-[#FEF3C7] text-[#78350F]' }
                    : { label: jc.status.replace('_', ' '), cls: 'bg-[#E8EEF7] text-[#475569]' };

            const whatsappReadyMsg = `Namaste ${jc.customerName}, ${shop?.shopName ?? 'Dukaan'} (${jc.jobCode}): ${jc.subjectDescription} READY hai! Balance: ${formatInr(jc.balanceDuePaise)}`;

            return (
              <motion.div
                key={jc.id}
                layout
                className="frosted-alabaster rounded-3xl p-4 space-y-3"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setFocusAddPart(false);
                    setSelectedJob(jc);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      setFocusAddPart(false);
                      setSelectedJob(jc);
                    }
                  }}
                  className="flex items-start gap-3 cursor-pointer"
                >
                  {jc.intakePhotoUrl ? (
                    <img
                      src={jc.intakePhotoUrl}
                      alt={jc.subjectDescription}
                      className="w-14 h-14 rounded-2xl object-cover shrink-0 border border-[#DCE4F0]"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-2xl bg-[#E8EEF7] flex items-center justify-center text-[#047857] shrink-0">
                      <TradeIcon className="w-6 h-6" />
                    </div>
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#080C14] text-white shrink-0">
                          #{jc.jobCode}
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${slaPill.cls}`}
                        >
                          {slaPill.label}
                        </span>
                      </div>
                      <div className="font-display text-base font-bold text-[#0F172A] tabular-nums shrink-0">
                        {formatInr(jc.balanceDuePaise)}
                      </div>
                    </div>

                    <div className="font-bold text-sm text-[#0F172A] truncate mt-1">
                      {jc.customerName} • {jc.subjectDescription}
                    </div>
                    <div className="text-xs text-[#5C6B80] truncate">{jc.workInstructions}</div>
                  </div>
                </div>

                {/* 4-Node Illuminated Progress Track */}
                <div className="flex items-center justify-between gap-1 px-1">
                  {TRACK_NODES.map((node, idx) => {
                    const done = idx <= stageIdx;
                    return (
                      <React.Fragment key={node}>
                        <div className="flex items-center gap-1">
                          <span
                            className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold ${
                              done
                                ? 'bg-[#047857] text-white'
                                : 'bg-[#E8EEF7] text-[#5C6B80]'
                            }`}
                          >
                            {done ? <Check className="w-2.5 h-2.5 stroke-[3]" /> : idx + 1}
                          </span>
                          <span
                            className={`text-[10px] font-semibold ${
                              done ? 'text-[#047857]' : 'text-[#5C6B80]'
                            }`}
                          >
                            {node}
                          </span>
                        </div>
                        {idx < TRACK_NODES.length - 1 && (
                          <div
                            className={`flex-1 h-0.5 rounded-full ${
                              idx < stageIdx ? 'bg-[#047857]' : 'bg-[#DCE4F0]'
                            }`}
                          />
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>

                {/* Card Action Bar */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#DCE4F0]">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#5C6B80] min-w-0 truncate">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {jc.promisedLabel ||
                        (jc.promisedDateIst
                          ? `Due ${formatIstDateDisplay(jc.promisedDateIst)}`
                          : `${jc.items.length} items`)}
                      {jc.advancePaidPaise > 0 ? ` • Adv ${formatInr(jc.advancePaidPaise)}` : ''}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setFocusAddPart(true);
                        setSelectedJob(jc);
                      }}
                      className="px-2.5 py-1.5 rounded-full bg-[#080C14] text-[#00F5A0] text-[11px] font-bold active:scale-95 transition-transform"
                    >
                      + Part
                    </button>
                    {jc.status === 'READY' && (
                      <button
                        type="button"
                        onClick={() =>
                          void shareBridge.openWhatsApp(jc.customerPhoneE164, whatsappReadyMsg)
                        }
                        className="px-2.5 py-1.5 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-transform"
                      >
                        <MessageCircle className="w-3 h-3" /> Alert
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Detail Sheet */}
      {selectedJob && (
        <JobCardDetailSheet
          job={selectedJob}
          initialFocusAddPart={focusAddPart}
          onClose={closeDetailSheet}
          onUpdated={(u) => setSelectedJob(u)}
        />
      )}

      {/* Compact Intake Obsidian Drawer */}
      {showCreateSheet && (
        <div
          className="fixed inset-0 z-50 bg-[#080C14]/75 backdrop-blur-md flex items-end justify-center p-2 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-[max(env(safe-area-inset-bottom,0px),12px)] sm:p-4"
          onClick={(e) => e.target === e.currentTarget && setShowCreateSheet(false)}
        >
          <form
            onSubmit={handleCreateJob}
            className="w-full max-w-md bg-[#F2F5FA] border border-white/50 rounded-[28px] overflow-hidden shadow-2xl"
          >
            <div className="obsidian-glass px-5 py-4 text-white flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#00F5A0]">
                  New Kaam Intake
                </div>
                <h3 className="font-display text-lg font-bold">Job Card Banao</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateSheet(false)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Grahak naam *"
                  required
                  className="px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-medium text-[#0F172A]"
                />
                <input
                  value={customerPhone}
                  onChange={(e) =>
                    setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                  }
                  placeholder="Phone (10 digit)"
                  className="px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-medium tabular-nums text-[#0F172A]"
                />
              </div>

              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={
                  isTailor ? 'Kapda / Dress (e.g. Blouse, Kurta) *' : 'Vehicle / Device (e.g. Activa DL4S) *'
                }
                required
                className="w-full px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-medium text-[#0F172A]"
              />

              <input
                value={work}
                onChange={(e) => setWork(e.target.value)}
                placeholder={isTailor ? 'Kaam / Measurement notes *' : 'Kaam / Problem instructions *'}
                required
                className="w-full px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-medium text-[#0F172A]"
              />

              <div className="flex flex-wrap gap-1.5">
                {[250, 500, 1000, 2500].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setEstimateInr(String(amt))}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                      estimateInr === String(amt)
                        ? 'bg-[#080C14] text-[#00F5A0] border-[#080C14]'
                        : 'bg-white text-[#475569] border-[#DCE4F0]'
                    }`}
                  >
                    Est ₹{amt}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setPromisedDateIst(todayIst)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                    promisedDateIst === todayIst
                      ? 'bg-[#047857] text-white border-[#047857]'
                      : 'bg-white text-[#047857] border-[#047857]/35'
                  }`}
                >
                  Aaj Ready
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  value={estimateInr}
                  onChange={(e) => setEstimateInr(e.target.value)}
                  type="number"
                  min="0"
                  placeholder="Estimate ₹"
                  className="px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-bold tabular-nums text-[#0F172A]"
                />
                <input
                  value={advanceInr}
                  onChange={(e) => setAdvanceInr(e.target.value)}
                  type="number"
                  min="0"
                  placeholder="Advance ₹"
                  className="px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-bold tabular-nums text-[#0F172A]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 items-center">
                <input
                  value={promisedDateIst}
                  onChange={(e) => setPromisedDateIst(e.target.value)}
                  type="date"
                  className="px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-xs font-medium text-[#0F172A]"
                />
                <label className="px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer text-[#047857]">
                  <Camera className="w-4 h-4" />
                  <span>{intakePhoto ? 'Photo Ready' : 'Intake Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => setIntakePhoto(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              <button
                type="submit"
                className="w-full py-3.5 mt-1 rounded-full bg-gradient-to-r from-[#059669] to-[#047857] text-white font-bold text-sm shadow-lg active:scale-[0.98] transition-transform"
              >
                Job Card Create Karein
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
