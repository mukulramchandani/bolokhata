// src/client/components/galla/GallaAndReportsScreen.tsx
import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  BarChart3,
  Coins,
  FileSpreadsheet,
  Mic,
  MoonStar,
  Package,
  Play,
  Plus,
  Receipt,
  Sparkles,
  Square,
  Volume2,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CaExportPackDto,
  ExpenseDto,
  GallaSummaryDto,
  SupportedLocale,
  TtsResponsePayload,
} from '@shared/contracts';
import { formatInr, rupeesToPaise } from '@shared/currency';
import { formatIstDateDisplay, getCurrentIstDate } from '@shared/istDate';
import { buildMunimAiBriefingText } from '@shared/munimBriefing';
import { generateUlid } from '@shared/ulid';
import { usePlatform } from '../../adapters/PlatformProvider';
import { useVoiceCapture } from '../../hooks/useVoiceCapture';
import {
  apiFetchJson,
  appStore,
  fetchAndHydrateBootstrap,
  useAppState,
} from '../../state/appStore';
import { StoreAnalyticsView } from '../analytics/StoreAnalyticsView';
import { InventoryScreen } from '../inventory/InventoryScreen';
import { VoiceTurnStatusStrip } from '../voice/VoiceTurnStatusStrip';

type ExpenseCategory =
  | 'TEA_SNACKS'
  | 'TRANSPORT_FREIGHT'
  | 'UTILITIES_RENT'
  | 'STAFF_WAGES'
  | 'SUPPLIES_MISC';

const EXPENSE_CATEGORIES: Array<{ id: ExpenseCategory; label: string }> = [
  { id: 'TEA_SNACKS', label: 'Chai / Nashta' },
  { id: 'TRANSPORT_FREIGHT', label: 'Bhada / Transport' },
  { id: 'UTILITIES_RENT', label: 'Bijli / Kiraya' },
  { id: 'STAFF_WAGES', label: 'Staff Salary' },
  { id: 'SUPPLIES_MISC', label: 'Dukaan Samaan' },
];

export const GallaAndReportsScreen: React.FC = () => {
  const { audioRecorder, localStore, printBridge } = usePlatform();
  const {
    shop,
    todayGalla,
    todayTransactions,
    todayExpenses,
    totalReceivablePaise,
    openJobCards,
    lowStockCount,
    gallaSubTab,
  } = useAppState();
  const { triggerTapVoice, orbState } = useVoiceCapture();

  const [countInr, setCountInr] = useState('');
  const [checkKind, setCheckKind] = useState<'CLOSING_COUNT' | 'OPENING_CASH'>('CLOSING_COUNT');
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('TEA_SNACKS');
  const [expDesc, setExpDesc] = useState('');
  const [expAmountInr, setExpAmountInr] = useState('');
  const [expPaymentMode, setExpPaymentMode] = useState<'UPI' | 'CASH'>('CASH');

  const [briefingPlaying, setBriefingPlaying] = useState(false);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefingText, setBriefingText] = useState<string | null>(null);

  const galla = todayGalla;
  const effectiveDate = galla?.businessDateIst ?? getCurrentIstDate();
  const showSpareStockTab = Boolean(
    shop?.primaryVerticalMode === 'SERVICE_JOB_CARDS' && shop?.enableInventory,
  );
  const activeSubTab = !showSpareStockTab && gallaSubTab === 'STOCK' ? 'GALLA' : gallaSubTab;

  const fallbackBriefingText = useMemo(
    () =>
      buildMunimAiBriefingText({
        locale: shop?.preferredLocale ?? 'hi-IN',
        shopName: shop?.shopName ?? 'BoloKhata Dukaan',
        galla,
        billCount: todayTransactions.length,
        expenseCount: todayExpenses.length,
        totalReceivablePaise,
        openJobCards,
        lowStockCount,
      }),
    [
      shop?.preferredLocale,
      shop?.shopName,
      galla,
      todayTransactions.length,
      todayExpenses.length,
      totalReceivablePaise,
      openJobCards,
      lowStockCount,
    ],
  );

  const handleToggleBriefing = async () => {
    if (briefingPlaying) {
      audioRecorder.stopTtsPlayback();
      setBriefingPlaying(false);
      return;
    }

    audioRecorder.unlockAudioSync();
    setBriefingLoading(true);
    let textToSpeak = fallbackBriefingText;
    let payload: TtsResponsePayload = {
      mode: 'CLIENT_SPEECH_SYNTHESIS',
      provider: 'client-webspeech',
      spokenText: fallbackBriefingText,
      locale: shop?.preferredLocale ?? 'hi-IN',
    };

    try {
      const res = await apiFetchJson<{
        spokenText: string;
        locale: SupportedLocale;
        tts: TtsResponsePayload;
      }>('/api/galla/briefing');
      if (res.ok && res.data) {
        textToSpeak = res.data.spokenText;
        payload = res.data.tts;
      }
    } catch {
      // Offline / network fallback keeps working smoothly
    }

    setBriefingText(textToSpeak);
    setBriefingLoading(false);
    setBriefingPlaying(true);

    try {
      await audioRecorder.playTtsPayload(payload);
    } finally {
      setBriefingPlaying(false);
    }
  };

  const handleReconcile = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(countInr);
    if (!Number.isFinite(numeric) || numeric < 0) return;

    const amountPaise = rupeesToPaise(numeric);
    const activityId = `galla:${Date.now()}`;
    const prevGalla = galla;
    setCountInr('');

    if (galla) {
      const optimisticGalla: GallaSummaryDto =
        checkKind === 'OPENING_CASH'
          ? {
              ...galla,
              openingCashPaise: amountPaise,
              expectedClosingCashPaise:
                amountPaise +
                galla.cashSalesInPaise +
                galla.cashUdhaarCollectedPaise +
                galla.cashJobAdvancesInPaise -
                galla.cashExpensesOutPaise -
                galla.cashSupplierPaidOutPaise,
            }
          : {
              ...galla,
              actualCountedCashPaise: amountPaise,
              variancePaise: amountPaise - galla.expectedClosingCashPaise,
              reconciliationStatus:
                amountPaise === galla.expectedClosingCashPaise
                  ? 'MATCHED'
                  : amountPaise < galla.expectedClosingCashPaise
                    ? 'MISMATCH_SHORT'
                    : 'MISMATCH_EXCESS',
            };
      appStore.setState({ todayGalla: optimisticGalla });
    }

    appStore.beginLiveActivity(activityId, 'Galla count check ho raha hai...');

    void apiFetchJson<GallaSummaryDto>('/api/galla/reconcile', {
      method: 'POST',
      body: JSON.stringify({
        businessDateIst: effectiveDate,
        checkKind,
        amountPaise,
      }),
    })
      .then(async (res) => {
        await localStore.upsertGalla(res.data);
        appStore.setState({ todayGalla: res.data });
        appStore.finishLiveActivity(
          activityId,
          res.data.reconciliationStatus === 'MATCHED' ? 'EMERALD' : 'AMBER',
          res.data.reconciliationStatus === 'MATCHED'
            ? 'Galla bilkul sahi mil gaya!'
            : `Galla variance: ${formatInr(Math.abs(res.data.variancePaise ?? 0))}`,
        );
        void fetchAndHydrateBootstrap(localStore.hydrateFromBootstrap);
      })
      .catch((err) => {
        appStore.setState({ todayGalla: prevGalla });
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Galla save nahi ho paaya',
        );
      });
  };

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = rupeesToPaise(Number(expAmountInr || 0));
    if (!expDesc.trim() || amt <= 0) return;

    const idempotencyKey = generateUlid();
    const desc = expDesc.trim();
    const optimisticExp: ExpenseDto = {
      id: idempotencyKey,
      category: expCategory,
      description: desc,
      amountPaise: amt,
      paymentMode: expPaymentMode,
      businessDateIst: effectiveDate,
      status: 'COMMITTED',
      undoExpiresAtMs: Date.now() + 10_000,
      createdAtMs: Date.now(),
    };

    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = `exp:${idempotencyKey}`;
    appStore.optimisticAddExpense(optimisticExp);
    appStore.beginLiveActivity(activityId, `${desc} kharcha save ho raha hai...`);
    setExpDesc('');
    setExpAmountInr('');
    setShowExpenseModal(false);

    void apiFetchJson<ExpenseDto>('/api/expenses', {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey,
        category: expCategory,
        description: desc,
        amountPaise: amt,
        paymentMode: expPaymentMode,
        businessDateIst: effectiveDate,
      }),
    })
      .then(() => {
        appStore.finishLiveActivity(activityId, 'EMERALD', `Kharcha save: ${formatInr(amt)}`);
        void fetchAndHydrateBootstrap(localStore.hydrateFromBootstrap);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snapshot);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Kharcha save failed',
        );
      });
  };

  const triggerCaExport = (format: 'XLSX' | 'CSV' | 'PDF') => {
    const activityId = `ca-export:${format}`;
    appStore.beginLiveActivity(activityId, `CA ${format} file taiyaar ho rahi hai...`);
    const today = getCurrentIstDate();
    const fromIst = `${today.slice(0, 7)}-01`;
    void apiFetchJson<CaExportPackDto>(`/api/exports/ca-pack?fromIst=${fromIst}&toIst=${today}`)
      .then((res) => printBridge.exportCaPack(res.data, format))
      .then(() => {
        appStore.finishLiveActivity(activityId, 'EMERALD', `CA ${format} file download shuru!`);
      })
      .catch((err) => {
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Export failed',
        );
      });
  };

  const totalCashOut = (galla?.cashExpensesOutPaise ?? 0) + (galla?.cashSupplierPaidOutPaise ?? 0);
  const varianceBadge =
    galla?.reconciliationStatus === 'MATCHED'
      ? { label: 'GALLA MATCHED', cls: 'bg-[#D1FAE5] text-[#064E3B]' }
      : galla?.reconciliationStatus === 'MISMATCH_SHORT'
        ? { label: 'SHORTFALL', cls: 'bg-[#FFE4E6] text-[#881337]' }
        : galla?.reconciliationStatus === 'MISMATCH_EXCESS'
          ? { label: 'EXCESS CASH', cls: 'bg-[#FEF3C7] text-[#78350F]' }
          : { label: 'UNCOUNTED', cls: 'bg-[#E8EEF7] text-[#475569]' };

  return (
    <div className="space-y-3.5 pb-6">
      {/* Top Segmented Glass Pill Switcher with Sliding Core */}
      <div
        className={`frosted-alabaster rounded-full p-1 grid gap-1 ${
          showSpareStockTab ? 'grid-cols-3' : 'grid-cols-2'
        }`}
      >
        <button
          type="button"
          onClick={() => appStore.setState({ gallaSubTab: 'GALLA' })}
          className={`relative py-2.5 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            activeSubTab === 'GALLA' ? 'text-[#00F5A0]' : 'text-[#475569]'
          }`}
        >
          {activeSubTab === 'GALLA' && (
            <motion.span
              layoutId="galla-subtab-pill"
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-0 rounded-full bg-[#080C14] shadow-md"
            />
          )}
          <Wallet className="w-3.5 h-3.5 relative z-10" />
          <span className="relative z-10">Evening Galla</span>
        </button>
        <button
          type="button"
          onClick={() => appStore.setState({ gallaSubTab: 'INSIGHTS' })}
          className={`relative py-2.5 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            activeSubTab === 'INSIGHTS' ? 'text-[#00E5FF]' : 'text-[#475569]'
          }`}
        >
          {activeSubTab === 'INSIGHTS' && (
            <motion.span
              layoutId="galla-subtab-pill"
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-0 rounded-full bg-[#080C14] shadow-md"
            />
          )}
          <BarChart3 className="w-3.5 h-3.5 relative z-10" />
          <span className="relative z-10">AI Insights</span>
        </button>
        {showSpareStockTab && (
          <button
            type="button"
            onClick={() => appStore.setState({ gallaSubTab: 'STOCK' })}
            className={`relative py-2.5 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'STOCK' ? 'text-[#00F5A0]' : 'text-[#475569]'
            }`}
          >
            {activeSubTab === 'STOCK' && (
              <motion.span
                layoutId="galla-subtab-pill"
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="absolute inset-0 rounded-full bg-[#080C14] shadow-md"
              />
            )}
            <Package className="w-3.5 h-3.5 relative z-10" />
            <span className="relative z-10">Spare Stock</span>
          </button>
        )}
      </div>

      {activeSubTab === 'INSIGHTS' ? (
        <StoreAnalyticsView />
      ) : activeSubTab === 'STOCK' ? (
        <InventoryScreen />
      ) : (
        <div className="space-y-3.5">
          <VoiceTurnStatusStrip currentScreen="GALLA" />
          {/* Late-Night Carryover Alert */}
          {galla?.isLateNightCarryover && (
            <div className="rounded-2xl bg-[#FEF3C7] border border-[#F59E0B]/40 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[#78350F]">
              <MoonStar className="w-4 h-4 shrink-0" />
              <span>
                Raat 12:00 ke baad {formatIstDateDisplay(effectiveDate)} ka Galla carryover khula hai.
              </span>
            </div>
          )}

          {/* Obsidian 20s "Munim-AI" Audio Briefing Player */}
          <div className="obsidian-glass rounded-[28px] p-4 text-white shadow-xl space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#00F5A0]/15 border border-[#00F5A0]/30 text-[10px] font-bold uppercase tracking-wider text-[#00F5A0] flex items-center gap-1">
                    <Sparkles className="w-3 h-3" /> Munim-AI • 20s Briefing
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">{effectiveDate}</span>
                </div>
                <h2 className="font-display text-base font-bold mt-1.5">
                  Aaj ka Galla &amp; Dukaan Audio Summary
                </h2>
              </div>

              <button
                type="button"
                onClick={() => void handleToggleBriefing()}
                disabled={briefingLoading}
                aria-label={briefingPlaying ? 'Stop briefing audio' : 'Play briefing audio'}
                className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
                  briefingPlaying
                    ? 'liquid-orb-solar'
                    : 'liquid-orb-emerald'
                }`}
              >
                {briefingPlaying ? (
                  <Square className="w-4 h-4 fill-white text-white" />
                ) : (
                  <Play className="w-5 h-5 fill-white text-white ml-0.5" />
                )}
              </button>
            </div>

            {/* Waveform & Live Spoken Preview */}
            <div className="rounded-2xl bg-white/5 border border-white/10 px-3.5 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-[#00F5A0]" />
                  {briefingLoading
                    ? 'Audio briefing taiyaar ho rahi hai...'
                    : briefingPlaying
                      ? 'Munim-AI bol raha hai...'
                      : 'Tap Play — pure din ka hisaab sunein'}
                </span>
                <div className="flex items-end gap-0.5 h-4">
                  {[0.4, 0.9, 0.65, 1, 0.5].map((h, idx) => (
                    <motion.span
                      key={idx}
                      animate={
                        briefingPlaying
                          ? { scaleY: [0.35, 1, 0.4], opacity: [0.6, 1, 0.6] }
                          : { scaleY: h * 0.45, opacity: 0.4 }
                      }
                      transition={{ repeat: Infinity, duration: 0.7, delay: idx * 0.1 }}
                      style={{ originY: 1 }}
                      className="w-1 h-4 rounded-full bg-[#00F5A0]"
                    />
                  ))}
                </div>
              </div>
              <p className="text-xs text-slate-200 leading-relaxed line-clamp-3">
                {briefingText ?? fallbackBriefingText}
              </p>
            </div>
          </div>

          {/* 2x2 Cash Drawer Telemetry Matrix */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="frosted-alabaster rounded-3xl p-4 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C6B80]">
                Expected Galla Cash
              </div>
              <div className="font-display text-xl font-bold text-[#0F172A] tabular-nums">
                {formatInr(galla?.expectedClosingCashPaise ?? 0)}
              </div>
              <div className="text-[11px] text-[#5C6B80] tabular-nums">
                Open {formatInr(galla?.openingCashPaise ?? 0)} + Bikri{' '}
                {formatInr(galla?.cashSalesInPaise ?? 0)}
              </div>
            </div>

            <div className="frosted-alabaster rounded-3xl p-4 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#047857]">
                UPI / Bank Received
              </div>
              <div className="font-display text-xl font-bold text-[#047857] tabular-nums">
                {formatInr(galla?.upiTotalInPaise ?? 0)}
              </div>
              <div className="text-[11px] text-[#5C6B80] tabular-nums">
                Wapsi Cash {formatInr(galla?.cashUdhaarCollectedPaise ?? 0)}
              </div>
            </div>

            <div className="frosted-alabaster rounded-3xl p-4 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#78350F]">
                Naya Udhaar Diya
              </div>
              <div className="font-display text-xl font-bold text-[#78350F] tabular-nums">
                {formatInr(galla?.newUdhaarGivenPaise ?? 0)}
              </div>
              <div className="text-[11px] text-[#5C6B80] tabular-nums">
                Kul Baaki {formatInr(totalReceivablePaise)}
              </div>
            </div>

            <div className="frosted-alabaster rounded-3xl p-4 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#881337]">
                Kharcha &amp; Supplier
              </div>
              <div className="font-display text-xl font-bold text-[#881337] tabular-nums">
                {formatInr(totalCashOut)}
              </div>
              <div className="text-[11px] text-[#5C6B80] tabular-nums">
                {todayExpenses.length} expenses aaj
              </div>
            </div>
          </div>

          {/* Galla Variance Radar & Quick Reconcile */}
          <form onSubmit={handleReconcile} className="frosted-alabaster rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Coins className="w-4 h-4 text-[#047857]" />
                <span className="font-display text-sm font-bold text-[#0F172A]">
                  Galla Count &amp; Variance Radar
                </span>
              </div>
              <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${varianceBadge.cls}`}>
                {varianceBadge.label}
              </span>
            </div>

            {galla?.actualCountedCashPaise !== null && galla?.actualCountedCashPaise !== undefined && (
              <div className="rounded-2xl bg-[#E8EEF7] px-3.5 py-2 flex items-center justify-between text-xs">
                <span className="text-[#475569] font-medium">
                  Last Counted: <strong>{formatInr(galla.actualCountedCashPaise)}</strong>
                </span>
                <span className="font-display font-bold tabular-nums text-[#0F172A]">
                  Diff: {formatInr(galla.variancePaise ?? 0)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setCheckKind('CLOSING_COUNT')}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold ${
                    checkKind === 'CLOSING_COUNT'
                      ? 'bg-[#080C14] text-[#00F5A0]'
                      : 'bg-[#E8EEF7] text-[#475569]'
                  }`}
                >
                  Evening Count
                </button>
                <button
                  type="button"
                  onClick={() => setCheckKind('OPENING_CASH')}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold ${
                    checkKind === 'OPENING_CASH'
                      ? 'bg-[#080C14] text-[#00F5A0]'
                      : 'bg-[#E8EEF7] text-[#475569]'
                  }`}
                >
                  Morning Open
                </button>
              </div>

              <button
                type="button"
                onClick={() => void triggerTapVoice({ screenContextOverride: 'GALLA' })}
                className="px-3 py-1.5 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[11px] font-bold flex items-center gap-1"
              >
                <Mic className={`w-3 h-3 ${orbState.phase === 'LISTENING' ? 'animate-pulse' : ''}`} />
                Voice Count
              </button>
            </div>

            <div className="flex gap-2">
              <input
                value={countInr}
                onChange={(e) => setCountInr(e.target.value)}
                type="number"
                min="0"
                placeholder="Galla mein kitna cash hai ₹"
                required
                className="flex-1 px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-bold tabular-nums text-[#0F172A]"
              />
              <button
                type="submit"
                className="px-4 py-2.5 rounded-2xl bg-[#047857] text-white text-xs font-bold active:scale-95 transition-transform"
              >
                Save Count
              </button>
            </div>
          </form>

          {/* Expenses + 1-Tap CA Pack Export Dock */}
          <div className="frosted-alabaster rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-[#047857]" />
                <span className="font-display text-sm font-bold text-[#0F172A]">
                  Aaj ke Kharche ({todayExpenses.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowExpenseModal(true)}
                className="px-3 py-1.5 rounded-full bg-[#080C14] text-white text-xs font-bold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5 text-[#00F5A0]" /> Naya Kharcha
              </button>
            </div>

            {todayExpenses.length > 0 && (
              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                {todayExpenses.map((ex) => (
                  <div
                    key={ex.id}
                    className="flex items-center justify-between text-xs bg-white/80 rounded-xl px-3 py-2 border border-[#DCE4F0]"
                  >
                    <span className="font-semibold text-[#0F172A] truncate pr-2">
                      {ex.description}
                    </span>
                    <span className="font-display font-bold text-[#881337] tabular-nums shrink-0">
                      -{formatInr(ex.amountPaise)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-[#DCE4F0] space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80] flex items-center gap-1.5">
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#047857]" /> 1-Tap CA Pack Export (Is Month)
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['XLSX', 'CSV', 'PDF'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => triggerCaExport(fmt)}
                    className="py-2.5 rounded-full bg-white border border-[#DCE4F0] text-xs font-bold text-[#0F172A] hover:border-[#047857] flex items-center justify-center gap-1 active:scale-95 transition-transform"
                  >
                    <Activity className="w-3.5 h-3.5 text-[#047857]" />
                    <span>{fmt}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Expense Modal */}
      {showExpenseModal && (
        <div
          className="fixed inset-0 z-50 bg-[#080C14]/75 backdrop-blur-md flex items-end justify-center p-2 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-[max(env(safe-area-inset-bottom,0px),12px)] sm:p-4"
          onClick={(e) => e.target === e.currentTarget && setShowExpenseModal(false)}
        >
          <form
            onSubmit={handleAddExpense}
            className="w-full max-w-md bg-[#F2F5FA] border border-white/50 rounded-[28px] overflow-hidden shadow-2xl"
          >
            <div className="obsidian-glass px-5 py-4 text-white flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#FF9900]">
                  Cash Drawer Outflow
                </div>
                <h3 className="font-display text-lg font-bold">Dukaan Kharcha Likhein</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowExpenseModal(false)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {EXPENSE_CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setExpCategory(c.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold ${
                      expCategory === c.id
                        ? 'bg-[#080C14] text-[#00F5A0]'
                        : 'bg-white border border-[#DCE4F0] text-[#475569]'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <input
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                placeholder="Kya kharcha hua? (e.g. Chai nasta, Tempo bhada)"
                required
                className="w-full px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-medium text-[#0F172A]"
              />
              <div className="flex flex-wrap gap-1.5">
                {[50, 100, 200, 500].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setExpAmountInr(String(amt))}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                      expAmountInr === String(amt)
                        ? 'bg-[#080C14] text-[#00F5A0] border-[#080C14]'
                        : 'bg-white text-[#475569] border-[#DCE4F0]'
                    }`}
                  >
                    ₹{amt}
                  </button>
                ))}
                {(['CASH', 'UPI'] as const).map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setExpPaymentMode(pm)}
                    className={`ml-auto px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                      expPaymentMode === pm
                        ? 'bg-[#047857] text-white border-[#047857]'
                        : 'bg-white text-[#475569] border-[#DCE4F0]'
                    }`}
                  >
                    {pm}
                  </button>
                ))}
              </div>
              <input
                value={expAmountInr}
                onChange={(e) => setExpAmountInr(e.target.value)}
                type="number"
                min="1"
                placeholder="Amount ₹"
                required
                className="w-full px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-bold tabular-nums text-[#0F172A]"
              />

              <button
                type="submit"
                className="w-full py-3.5 rounded-full bg-gradient-to-r from-[#059669] to-[#047857] text-white font-bold text-sm shadow-lg"
              >
                Kharcha Save Karein
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
