// src/client/components/ledger/ManualEntrySheet.tsx
import React, { useState } from 'react';
import { X, Trash2 } from 'lucide-react';
import type { TransactionCardDto } from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate } from '@shared/istDate';
import { rupeesToPaise } from '@shared/currency';
import { usePlatform } from '../../adapters/PlatformProvider';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';

interface Props {
  editingTx: TransactionCardDto | null;
  onClose: () => void;
}

export const ManualEntrySheet: React.FC<Props> = ({ editingTx, onClose }) => {
  const { localStore, syncCoordinator } = usePlatform();
  const { shop, parties, isOnline } = useAppState();

  const [txType, setTxType] = useState<'SALE_BILL' | 'UDHAAR_GIVEN' | 'UDHAAR_RECEIVED'>(
    (editingTx?.txType as 'SALE_BILL' | 'UDHAAR_GIVEN' | 'UDHAAR_RECEIVED') || 'SALE_BILL'
  );
  const [partyId, setPartyId] = useState<string>(editingTx?.partyId ?? '');
  const [newPartyName, setNewPartyName] = useState('');
  const [newPartyTag, setNewPartyTag] = useState('');
  const [itemName, setItemName] = useState(editingTx?.itemsSummary ?? 'Counter Sale');
  const [cashInr, setCashInr] = useState(
    editingTx ? String(editingTx.cashPaidPaise / 100) : ''
  );
  const [upiInr, setUpiInr] = useState(
    editingTx ? String(editingTx.upiPaidPaise / 100) : ''
  );
  const [udhaarInr, setUdhaarInr] = useState(
    editingTx ? String(editingTx.udhaarBalancePaise / 100) : ''
  );
  const [dueDateIst, setDueDateIst] = useState(editingTx?.dueDateIst ?? '');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const cashP = rupeesToPaise(Number(cashInr || 0));
  const upiP = rupeesToPaise(Number(upiInr || 0));
  const udhaarP = rupeesToPaise(Number(udhaarInr || 0));
  const totalP = cashP + upiP + udhaarP;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (totalP <= 0) {
      setErrMsg('Kam se kam ek payment amount daalein');
      return;
    }
    if (udhaarP > 0 && !partyId && !newPartyName.trim()) {
      setErrMsg('Udhaar ke liye customer ka naam chunein ya likhein');
      return;
    }

    const paymentLegs: Array<{ paymentMode: 'CASH' | 'UPI' | 'UDHAAR'; amountPaise: number; dueDateIst?: string | null }> = [];
    if (cashP > 0) paymentLegs.push({ paymentMode: 'CASH', amountPaise: cashP });
    if (upiP > 0) paymentLegs.push({ paymentMode: 'UPI', amountPaise: upiP });
    if (udhaarP > 0) paymentLegs.push({ paymentMode: 'UDHAAR', amountPaise: udhaarP, dueDateIst: dueDateIst || null });

    setBusy(true);
    setErrMsg(null);
    try {
      if (editingTx) {
        await apiFetchJson(`/api/transactions/${encodeURIComponent(editingTx.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            totalAmountPaise: totalP,
            paymentLegs,
            partyId: partyId || null,
            dueDateIst: dueDateIst || null,
          }),
        });
        appStore.showToast('EMERALD', 'Entry update ho gayi!');
      } else {
        const idempotencyKey = generateUlid();
        const body = {
          idempotencyKey,
          txType,
          businessDateIst: getCurrentIstDate(),
          partyId: partyId || null,
          newPartyName: !partyId && newPartyName.trim() ? newPartyName.trim() : null,
          newPartyTag: !partyId && newPartyTag.trim() ? newPartyTag.trim() : null,
          items:
            txType === 'SALE_BILL'
              ? [
                  {
                    itemName: itemName.trim() || 'Counter Sale',
                    qtyMilli: 1000,
                    unitLabel: 'pcs',
                    unitPricePaise: totalP,
                    gstRateBps: shop?.gstEnabled ? shop.defaultGstRateBps : 0,
                  },
                ]
              : [],
          totalAmountPaise: totalP,
          paymentLegs,
          isGstInvoice: Boolean(shop?.gstEnabled),
        };

        if (!isOnline && shop) {
          await syncCoordinator.enqueueAndTryFlush({
            idempotencyKey,
            shopId: shop.id,
            opType: 'MANUAL_TRANSACTION',
            businessDateIst: body.businessDateIst,
            createdAtMs: Date.now(),
            jsonPayload: body,
            optimisticLabel: `Manual ${txType} ₹${totalP / 100}`,
            status: 'PENDING',
            retryCount: 0,
            nextRetryAtMs: Date.now(),
          });
          appStore.showToast('AMBER', 'Offline save ho gaya — network aate hi sync hoga.');
          onClose();
          return;
        }

        await apiFetchJson('/api/transactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        appStore.setState({ firstBillSavedOnce: true });
        appStore.showToast('EMERALD', 'Bill save ho gaya!');
      }

      await fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d));
      onClose();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Save error');
    } finally {
      setBusy(false);
    }
  };

  const handleVoidUndo = async () => {
    if (!editingTx) return;
    setBusy(true);
    try {
      await apiFetchJson(`/api/transactions/${encodeURIComponent(editingTx.id)}/undo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceWindowOverride: true, reason: 'manual_edit_void' }),
      });
      await fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d));
      appStore.showToast('AMBER', 'Bill reverse kar diya gaya.');
      onClose();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Undo error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center">
      <div className="w-full max-w-md bg-white rounded-t-2xl p-4 max-h-[90vh] overflow-y-auto space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">
            {editingTx ? 'Bill Sudharein (Edit)' : 'Naya Manual Bill / Udhaar'}
          </h2>
          <button type="button" onClick={onClose} className="p-1.5 text-[#3D474D]">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {!editingTx && (
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['SALE_BILL', 'Bikri Bill'],
                  ['UDHAAR_GIVEN', 'Udhaar Diya'],
                  ['UDHAAR_RECEIVED', 'Udhaar Jama'],
                ] as const
              ).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setTxType(code)}
                  className={`min-h-[42px] rounded-xl text-xs font-bold border ${
                    txType === code
                      ? 'bg-[#E3F7ED] border-[#066E43] text-[#044B2D]'
                      : 'bg-white border-[#C9C4B8] text-[#3D474D]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#3D474D] mb-1">
              Customer / Party
            </label>
            <select
              value={partyId}
              onChange={(e) => setPartyId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] bg-white text-sm font-semibold"
            >
              <option value="">-- Naya / Walk-in Customer --</option>
              {parties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullLabel}
                </option>
              ))}
            </select>
          </div>

          {!partyId && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={newPartyName}
                onChange={(e) => setNewPartyName(e.target.value)}
                placeholder="Customer Naam"
                className="px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm"
              />
              <input
                type="text"
                value={newPartyTag}
                onChange={(e) => setNewPartyTag(e.target.value)}
                placeholder="Tag (e.g. Plumber)"
                className="px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm"
              />
            </div>
          )}

          {!editingTx && txType === 'SALE_BILL' && (
            <div>
              <label className="block text-xs font-bold text-[#3D474D] mb-1">
                Samaan / Item Details
              </label>
              <input
                type="text"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm"
              />
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-bold text-[#044B2D] mb-1">Cash (₹)</label>
              <input
                type="number"
                min="0"
                step="1"
                value={cashInr}
                onChange={(e) => setCashInr(e.target.value)}
                placeholder="0"
                className="w-full px-2.5 py-2.5 rounded-xl border border-[#C9C4B8] text-base font-bold tabular-inr"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#044B2D] mb-1">UPI (₹)</label>
              <input
                type="number"
                min="0"
                step="1"
                value={upiInr}
                onChange={(e) => setUpiInr(e.target.value)}
                placeholder="0"
                className="w-full px-2.5 py-2.5 rounded-xl border border-[#C9C4B8] text-base font-bold tabular-inr"
              />
            </div>
            {txType !== 'UDHAAR_RECEIVED' && (
              <div>
                <label className="block text-xs font-bold text-[#7A3700] mb-1">Udhaar (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={udhaarInr}
                  onChange={(e) => setUdhaarInr(e.target.value)}
                  placeholder="0"
                  className="w-full px-2.5 py-2.5 rounded-xl border border-[#C9C4B8] text-base font-bold tabular-inr"
                />
              </div>
            )}
          </div>

          {udhaarP > 0 && (
            <div>
              <label className="block text-xs font-bold text-[#3D474D] mb-1">
                Due Date Reminder (Optional)
              </label>
              <input
                type="date"
                value={dueDateIst}
                onChange={(e) => setDueDateIst(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#C9C4B8] text-sm"
              />
            </div>
          )}

          {errMsg && (
            <div className="p-2.5 rounded-xl bg-[#FEECEC] text-[#7F1D1D] text-xs font-bold">
              {errMsg}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            {editingTx && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleVoidUndo()}
                className="min-h-[48px] px-3.5 rounded-xl bg-[#FEECEC] text-[#7F1D1D] font-bold text-sm flex items-center gap-1"
              >
                <Trash2 className="w-4 h-4" />
                <span>Hatao</span>
              </button>
            )}
            <button
              type="submit"
              disabled={busy}
              className="flex-1 min-h-[50px] rounded-xl bg-[#0A5C36] text-white font-bold text-base"
            >
              {busy ? 'Saving...' : `Save Karein (₹${(totalP / 100).toFixed(0)})`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
