// src/client/components/galla/GallaAndReportsScreen.tsx
import React, { useState } from 'react';
import { Calculator, FileSpreadsheet, AlertTriangle, CheckCircle2, Plus, X, TrendingUp, Package } from 'lucide-react';
import type { CaExportPackDto, ExpenseDto, GallaSummaryDto } from '@shared/contracts';
import { formatInr, formatInrSigned, rupeesToPaise } from '@shared/currency';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';
import { StoreAnalyticsView } from '../analytics/StoreAnalyticsView';
import { InventoryScreen } from '../inventory/InventoryScreen';

export const GallaAndReportsScreen: React.FC = () => {
  const { printBridge, localStore } = usePlatform();
  const { shop, todayGalla, gallaSubTab } = useAppState();
  const [countedInr, setCountedInr] = useState('');
  const [checkKind, setCheckKind] = useState<'CLOSING_COUNT' | 'OPENING_CASH'>('CLOSING_COUNT');
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [expDesc, setExpDesc] = useState('');
  const [expAmountInr, setExpAmountInr] = useState('');
  const [expCategory, setExpCategory] = useState<'TEA_SNACKS' | 'TRANSPORT_FREIGHT' | 'UTILITIES_RENT' | 'STAFF_WAGES' | 'SUPPLIES_MISC'>('TEA_SNACKS');

  const galla = todayGalla;
  const effectiveDate = galla?.businessDateIst ?? getCurrentIstDate();
  const showSpareStockTab = Boolean(shop?.primaryVerticalMode === 'SERVICE_JOB_CARDS' && shop?.enableInventory);
  const activeSubTab = !showSpareStockTab && gallaSubTab === 'STOCK' ? 'GALLA' : gallaSubTab;

  const handleReconcile = (e: React.FormEvent) => {
    e.preventDefault();
    const amountPaise = rupeesToPaise(Number(countedInr || 0));
    const snap = appStore.captureOptimisticSnapshot();
    const activityId = `reconcile:${effectiveDate}:${checkKind}`;

    if (galla) {
      const nextExpected =
        checkKind === 'OPENING_CASH'
          ? amountPaise +
            galla.cashSalesInPaise +
            galla.cashUdhaarCollectedPaise +
            galla.cashJobAdvancesInPaise -
            galla.cashExpensesOutPaise -
            galla.cashSupplierPaidOutPaise
          : galla.expectedClosingCashPaise;
      const variance = checkKind === 'CLOSING_COUNT' ? amountPaise - nextExpected : galla.variancePaise;
      const status =
        checkKind === 'CLOSING_COUNT'
          ? variance === 0
            ? 'MATCHED'
            : (variance ?? 0) < 0
              ? 'MISMATCH_SHORT'
              : 'MISMATCH_EXCESS'
          : galla.reconciliationStatus;

      const optimisticGalla: GallaSummaryDto = {
        ...galla,
        openingCashPaise: checkKind === 'OPENING_CASH' ? amountPaise : galla.openingCashPaise,
        expectedClosingCashPaise: nextExpected,
        actualCountedCashPaise:
          checkKind === 'CLOSING_COUNT' ? amountPaise : galla.actualCountedCashPaise,
        variancePaise: variance,
        reconciliationStatus: status,
      };
      appStore.setState({ todayGalla: optimisticGalla });
    }
    setCountedInr('');
    appStore.beginLiveActivity(activityId, 'Galla count save ho raha hai...');

    void apiFetchJson<GallaSummaryDto>('/api/galla/reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
            ? 'Galla bilkul match ho gaya!'
            : checkKind === 'OPENING_CASH'
              ? 'Opening cash save ho gaya!'
              : `Farak: ${formatInrSigned(res.data.variancePaise ?? 0)}`
        );
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snap);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Galla check failed'
        );
      });
  };

  const handleCreateExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = rupeesToPaise(Number(expAmountInr || 0));
    const desc = expDesc.trim();
    if (!desc || amt <= 0) return;

    const nowMs = Date.now();
    const idempotencyKey = generateUlid(nowMs);
    const optimisticExp: ExpenseDto = {
      id: idempotencyKey,
      category: expCategory,
      description: desc,
      amountPaise: amt,
      paymentMode: 'CASH',
      businessDateIst: effectiveDate,
      status: 'COMMITTED',
      createdAtMs: nowMs,
      undoExpiresAtMs: nowMs + 10_000,
    };

    const snap = appStore.captureOptimisticSnapshot();
    appStore.optimisticAddExpense(optimisticExp);
    setShowExpenseModal(false);
    setExpDesc('');
    setExpAmountInr('');
    appStore.showToast('EMERALD', 'Kharcha save ho gaya — Galla update hua!');

    void apiFetchJson<ExpenseDto>('/api/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey,
        category: expCategory,
        description: desc,
        amountPaise: amt,
        paymentMode: 'CASH',
        businessDateIst: effectiveDate,
      }),
    })
      .then(() => {
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snap);
        appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Expense failed');
      });
  };

  const handleCaExport = (format: 'CSV' | 'XLSX' | 'PDF') => {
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
          err instanceof Error ? err.message : 'Export failed'
        );
      });
  };

  return (
    <div className="space-y-3.5">
      {/* Sticky Sub-View Toggle */}
      <div
        className={`sticky top-[52px] lg:top-[68px] z-10 p-1 rounded-2xl bg-[#EAE5D9] border border-[#D7D1C3] grid gap-1 lg:max-w-lg ${
          showSpareStockTab ? 'grid-cols-3' : 'grid-cols-2'
        }`}
      >
        <button
          type="button"
          onClick={() => appStore.setState({ gallaSubTab: 'GALLA' })}
          className={`min-h-[42px] px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
            activeSubTab === 'GALLA'
              ? 'bg-white text-[#044B2D] shadow-xs'
              : 'text-[#3D474D]'
          }`}
        >
          <Calculator className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Aaj Ka Galla</span>
        </button>
        <button
          type="button"
          onClick={() => appStore.setState({ gallaSubTab: 'INSIGHTS' })}
          className={`min-h-[42px] px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
            activeSubTab === 'INSIGHTS'
              ? 'bg-white text-[#C2410C] shadow-xs'
              : 'text-[#3D474D]'
          }`}
        >
          <TrendingUp className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Bikri Insights</span>
        </button>
        {showSpareStockTab && (
          <button
            type="button"
            onClick={() => appStore.setState({ gallaSubTab: 'STOCK' })}
            className={`min-h-[42px] px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
              activeSubTab === 'STOCK'
                ? 'bg-white text-[#044B2D] shadow-xs'
                : 'text-[#3D474D]'
            }`}
          >
            <Package className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Spare Stock</span>
          </button>
        )}
      </div>

      {activeSubTab === 'INSIGHTS' ? (
        <StoreAnalyticsView />
      ) : activeSubTab === 'STOCK' ? (
        <InventoryScreen />
      ) : (
        <div className="space-y-3.5 lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start lg:space-y-0">
      <div className="space-y-3.5 lg:col-span-7">
      {galla?.isLateNightCarryover && (
        <div className="p-3 rounded-xl bg-[#FFF2E0] border border-[#B85600] text-[#7A3700] text-xs font-bold">
          Kal raat ({galla.businessDateIst}) ka galla check open hai — closing check usi din par save hoga.
        </div>
      )}

      {/* Live Cash Drawer Breakdown */}
      <section className="bg-white rounded-[14px] p-4 lg:p-5 shadow-card space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-base">
            <Calculator className="w-5 h-5 text-[#0A5C36]" />
            <span>Evening Galla Check ({effectiveDate})</span>
          </div>
          <button
            type="button"
            onClick={() => setShowExpenseModal(true)}
            className="px-2.5 py-1 rounded-lg bg-[#EFECE4] text-xs font-bold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Kharcha</span>
          </button>
        </div>

        <div className="space-y-1.5 text-sm border-t border-b border-[#EFECE4] py-2.5">
          <div className="flex justify-between">
            <span className="text-[#3D474D]">Opening Cash (Subah)</span>
            <span className="font-bold tabular-inr">{formatInr(galla?.openingCashPaise ?? 0)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#3D474D]">+ Cash Bikri</span>
            <span className="font-bold tabular-inr text-[#044B2D]">
              +{formatInr(galla?.cashSalesInPaise ?? 0)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#3D474D]">+ Cash Udhaar Jama</span>
            <span className="font-bold tabular-inr text-[#044B2D]">
              +{formatInr(galla?.cashUdhaarCollectedPaise ?? 0)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#3D474D]">+ Cash Job Advance</span>
            <span className="font-bold tabular-inr text-[#044B2D]">
              +{formatInr(galla?.cashJobAdvancesInPaise ?? 0)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#3D474D]">- Cash Kharcha</span>
            <span className="font-bold tabular-inr text-[#B91C1C]">
              -{formatInr(galla?.cashExpensesOutPaise ?? 0)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#3D474D]">- Supplier Cash Paid</span>
            <span className="font-bold tabular-inr text-[#B91C1C]">
              -{formatInr(galla?.cashSupplierPaidOutPaise ?? 0)}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <span className="font-bold text-sm">Expected Galla Cash</span>
          <span className="text-2xl font-extrabold tabular-inr text-[#111618]">
            {formatInr(galla?.expectedClosingCashPaise ?? 0)}
          </span>
        </div>

        {/* Reconciliation Status Card */}
        {galla && galla.actualCountedCashPaise !== null && (
          <div
            className={`p-3 rounded-xl border-2 flex items-center justify-between ${
              galla.reconciliationStatus === 'MATCHED'
                ? 'bg-[#E3F7ED] border-[#066E43] text-[#044B2D]'
                : 'bg-[#FEECEC] border-[#B91C1C] text-[#7F1D1D]'
            }`}
          >
            <div className="flex items-center gap-2 font-bold text-sm">
              {galla.reconciliationStatus === 'MATCHED' ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
              <span>
                Counted: {formatInr(galla.actualCountedCashPaise)} (
                {galla.reconciliationStatus === 'MATCHED'
                  ? 'Matched'
                  : `Farak ${formatInrSigned(galla.variancePaise ?? 0)}`}
                )
              </span>
            </div>
            {galla.reconciliationStatus !== 'MATCHED' && (
              <button
                type="button"
                onClick={() => setShowExpenseModal(true)}
                className="px-2.5 py-1 rounded-lg bg-[#B91C1C] text-white text-xs font-bold"
              >
                + Kharcha?
              </button>
            )}
          </div>
        )}

        {/* Reconcile Form */}
        <form onSubmit={handleReconcile} className="space-y-2 pt-1">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setCheckKind('CLOSING_COUNT')}
              className={`py-2 rounded-xl text-xs font-bold border ${
                checkKind === 'CLOSING_COUNT'
                  ? 'bg-[#0A5C36] text-white border-[#0A5C36]'
                  : 'border-[#C9C4B8]'
              }`}
            >
              Shaam Galla Count
            </button>
            <button
              type="button"
              onClick={() => setCheckKind('OPENING_CASH')}
              className={`py-2 rounded-xl text-xs font-bold border ${
                checkKind === 'OPENING_CASH'
                  ? 'bg-[#0A5C36] text-white border-[#0A5C36]'
                  : 'border-[#C9C4B8]'
              }`}
            >
              Subah Opening Cash
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="number"
              min="0"
              value={countedInr}
              onChange={(e) => setCountedInr(e.target.value)}
              placeholder="Galla mein kitna cash hai? (₹)"
              className="flex-1 px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-base font-bold tabular-inr"
            />
            <button
              type="submit"
              className="px-4 min-h-[46px] rounded-xl bg-[#0A5C36] text-white font-bold text-sm active:scale-95 transition-transform"
            >
              Match
            </button>
          </div>
        </form>
      </section>
      </div>

      {/* 1-Tap CA Export Pack (Right Column on Desktop) */}
      <section className="bg-white rounded-[14px] p-4 lg:p-5 shadow-card space-y-3 lg:col-span-5">
        <div className="flex items-center gap-2 font-bold text-base">
          <FileSpreadsheet className="w-5 h-5 text-[#0A5C36]" />
          <span>CA Export Pack (Is Mahine Ka)</span>
        </div>
        <p className="text-xs text-[#3D474D]">
          Sale Register, Purchase Register, Expenses aur Party Udhaar 100% phone par generate hota hai.
        </p>
        <div className="grid grid-cols-3 gap-2">
          {(['XLSX', 'CSV', 'PDF'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => handleCaExport(fmt)}
              className="min-h-[44px] rounded-xl bg-[#E3F7ED] border border-[#066E43] text-[#044B2D] font-bold text-sm active:scale-95 transition-transform"
            >
              {fmt}
            </button>
          ))}
        </div>
      </section>
        </div>
      )}

      {showExpenseModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end md:items-center justify-center md:p-6">
          <form
            onSubmit={handleCreateExpense}
            className="w-full max-w-md md:max-w-lg bg-white rounded-t-2xl md:rounded-2xl md:shadow-2xl p-4 md:p-6 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Cash Kharcha Likhein</h3>
              <button type="button" onClick={() => setShowExpenseModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <select
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value as typeof expCategory)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] bg-white text-sm font-semibold"
            >
              <option value="TEA_SNACKS">Chai / Nashta</option>
              <option value="TRANSPORT_FREIGHT">Tempo / Bhada</option>
              <option value="UTILITIES_RENT">Bijli / Rent</option>
              <option value="STAFF_WAGES">Staff Salary / Chai</option>
              <option value="SUPPLIES_MISC">Other Dukaan Kharcha</option>
            </select>
            <input
              type="text"
              required
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
              placeholder="Kis cheez ka kharcha? (e.g. Tempo bhada)"
              className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm"
            />
            <input
              type="number"
              required
              min="1"
              value={expAmountInr}
              onChange={(e) => setExpAmountInr(e.target.value)}
              placeholder="Amount ₹"
              className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-base font-bold tabular-inr"
            />
            <button
              type="submit"
              className="w-full min-h-[48px] rounded-xl bg-[#0A5C36] text-white font-bold text-base active:scale-[0.99] transition-transform"
            >
              Save Kharcha
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
