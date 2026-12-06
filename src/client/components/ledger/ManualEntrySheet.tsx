// src/client/components/ledger/ManualEntrySheet.tsx
import React, { useMemo, useState } from 'react';
import { X, Trash2, Phone, UserCheck } from 'lucide-react';
import type { PartySummaryDto, TransactionCardDto } from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate } from '@shared/istDate';
import { rupeesToPaise } from '@shared/currency';
import { usePlatform } from '../../adapters/PlatformProvider';
import { Earcons } from '../../adapters/media/earconsAndHaptics';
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
  const [newPartyPhoneDigits, setNewPartyPhoneDigits] = useState('');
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
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const cashP = rupeesToPaise(Number(cashInr || 0));
  const upiP = rupeesToPaise(Number(upiInr || 0));
  const udhaarP = rupeesToPaise(Number(udhaarInr || 0));
  const totalP = cashP + upiP + udhaarP;

  const phoneMatchedParty = useMemo(() => {
    if (partyId || newPartyPhoneDigits.length !== 10) return null;
    const e164 = `+91${newPartyPhoneDigits}`;
    return parties.find((p) => p.phoneE164 === e164) ?? null;
  }, [partyId, newPartyPhoneDigits, parties]);

  const handleNewPhoneChange = (raw: string) => {
    const clean = raw.replace(/\D/g, '').slice(0, 10);
    setNewPartyPhoneDigits(clean);
    if (clean.length === 10) {
      const e164 = `+91${clean}`;
      const match = parties.find((p) => p.phoneE164 === e164);
      if (match) {
        setPartyId(match.id);
        setNewPartyName('');
        setNewPartyTag('');
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (totalP <= 0) {
      setErrMsg('Kam se kam ek payment amount daalein');
      return;
    }
    const cleanPhone = newPartyPhoneDigits.replace(/\D/g, '');
    const phoneE164 = cleanPhone.length === 10 ? `+91${cleanPhone}` : null;
    const resolvedMatchedParty =
      (partyId ? parties.find((p) => p.id === partyId) : null) ?? phoneMatchedParty;

    if (udhaarP > 0 && !resolvedMatchedParty && !newPartyName.trim()) {
      setErrMsg('Udhaar ke liye customer ka naam chunein ya likhein');
      return;
    }

    const paymentLegs: Array<{
      paymentMode: 'CASH' | 'UPI' | 'UDHAAR';
      amountPaise: number;
      dueDateIst?: string | null;
    }> = [];
    if (cashP > 0) paymentLegs.push({ paymentMode: 'CASH', amountPaise: cashP });
    if (upiP > 0) paymentLegs.push({ paymentMode: 'UPI', amountPaise: upiP });
    if (udhaarP > 0) {
      paymentLegs.push({ paymentMode: 'UDHAAR', amountPaise: udhaarP, dueDateIst: dueDateIst || null });
    }

    const nowMs = Date.now();
    const businessDateIst = editingTx?.businessDateIst ?? getCurrentIstDate(nowMs);
    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = editingTx ? `tx-patch:${editingTx.id}` : `tx-add:${nowMs}`;

    if (editingTx) {
      const targetParty = partyId ? parties.find((p) => p.id === partyId) ?? null : null;
      const optimisticTx: TransactionCardDto = {
        ...editingTx,
        partyId: partyId || null,
        partyName: partyId ? (targetParty?.fullLabel ?? editingTx.partyName) : null,
        totalAmountPaise: totalP,
        subtotalPaise: totalP,
        cashPaidPaise: cashP,
        upiPaidPaise: upiP,
        udhaarBalancePaise: udhaarP,
        dueDateIst: dueDateIst || null,
      };

      Earcons.committed();
      appStore.beginLiveActivity(activityId, 'Bill update ho raha hai...');
      appStore.optimisticUpsertTransaction(optimisticTx);
      onClose();

      void apiFetchJson<TransactionCardDto>(`/api/transactions/${encodeURIComponent(editingTx.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          totalAmountPaise: totalP,
          paymentLegs,
          partyId: partyId || null,
          dueDateIst: dueDateIst || null,
        }),
      })
        .then(async (res) => {
          appStore.optimisticUpsertTransaction(res.data);
          await localStore.upsertTransaction(res.data);
          appStore.finishLiveActivity(activityId, 'EMERALD', 'Entry update ho gayi!');
          void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
        })
        .catch((err) => {
          appStore.restoreOptimisticSnapshot(snapshot);
          appStore.finishLiveActivity(
            activityId,
            'CRIMSON',
            err instanceof Error ? err.message : 'Update nahi ho paya — purana bill wapas rakha gaya'
          );
        });
      return;
    }

    const idempotencyKey = generateUlid(nowMs);
    const tempTxId = generateUlid(nowMs + 1);
    const createdPartyName = newPartyName.trim() || (phoneE164 ? `Customer ${cleanPhone.slice(-4)}` : '');
    const createdFullLabel = newPartyTag.trim()
      ? `${createdPartyName} (${newPartyTag.trim()})`
      : createdPartyName;

    const summaryText =
      txType === 'SALE_BILL'
        ? itemName.trim() || 'Counter Sale'
        : txType === 'UDHAAR_GIVEN'
          ? 'Udhaar Entry'
          : 'Udhaar Jama';

    const optimisticNewTx: TransactionCardDto = {
      id: tempTxId,
      txType,
      invoiceNumber: null,
      partyId: resolvedMatchedParty?.id ?? null,
      partyName: resolvedMatchedParty?.fullLabel ?? (createdFullLabel || null),
      sourceChannel: 'MANUAL',
      businessDateIst,
      isGstInvoice: Boolean(shop?.gstEnabled),
      subtotalPaise: totalP,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalAmountPaise: totalP,
      cashPaidPaise: cashP,
      upiPaidPaise: upiP,
      advanceAdjustedPaise: 0,
      udhaarBalancePaise: udhaarP,
      dueDateIst: dueDateIst || null,
      proofPhotoUrl: null,
      itemsSummary: summaryText,
      status: 'COMMITTED',
      undoExpiresAtMs: nowMs + 10_000,
      createdAtMs: nowMs,
    };

    const body = {
      idempotencyKey,
      txType,
      businessDateIst,
      partyId: resolvedMatchedParty?.id ?? null,
      newPartyName: !resolvedMatchedParty && createdPartyName ? createdPartyName : null,
      newPartyTag: !resolvedMatchedParty && newPartyTag.trim() ? newPartyTag.trim() : null,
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
      Earcons.offlineQueued();
      appStore.optimisticUpsertTransaction(optimisticNewTx);
      appStore.finishLiveActivity(activityId, 'AMBER', 'Offline save — network aate hi sync hoga');
      onClose();
      void syncCoordinator.enqueueAndTryFlush({
        idempotencyKey,
        shopId: shop.id,
        opType: 'MANUAL_TRANSACTION',
        businessDateIst,
        createdAtMs: nowMs,
        jsonPayload: body,
        optimisticLabel: `Manual ${txType} ₹${Math.round(totalP / 100)}`,
        status: 'PENDING',
        retryCount: 0,
        nextRetryAtMs: nowMs,
      });
      return;
    }

    Earcons.committed();
    appStore.beginLiveActivity(activityId, `Bill (₹${Math.round(totalP / 100)}) save ho raha hai...`);
    appStore.optimisticUpsertTransaction(optimisticNewTx);
    onClose();

    void (async () => {
      try {
        let finalBody = body;
        if (!resolvedMatchedParty && phoneE164) {
          const pRes = await apiFetchJson<PartySummaryDto>('/api/parties', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              partyType: 'CUSTOMER',
              displayName: createdPartyName || `Customer ${cleanPhone.slice(-4)}`,
              disambiguatorTag: newPartyTag.trim() || null,
              phoneE164,
            }),
          });
          appStore.optimisticUpsertParty(pRes.data, tempTxId);
          finalBody = {
            ...body,
            partyId: pRes.data.id,
            newPartyName: null,
            newPartyTag: null,
          };
        }

        const txRes = await apiFetchJson<TransactionCardDto>('/api/transactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(finalBody),
        });
        appStore.optimisticUpsertTransaction(txRes.data, tempTxId);
        await localStore.upsertTransaction(txRes.data);
        appStore.finishLiveActivity(
          activityId,
          'EMERALD',
          `${txRes.data.partyName || 'Bill'} • ₹${Math.round(totalP / 100)} save hua`
        );
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      } catch (err) {
        const status = (err as { status?: number }).status;
        if ((!status || status >= 500) && shop) {
          await syncCoordinator.enqueueAndTryFlush({
            idempotencyKey,
            shopId: shop.id,
            opType: 'MANUAL_TRANSACTION',
            businessDateIst,
            createdAtMs: nowMs,
            jsonPayload: body,
            optimisticLabel: `Manual ${txType} ₹${Math.round(totalP / 100)}`,
            status: 'PENDING',
            retryCount: 0,
            nextRetryAtMs: Date.now() + 2000,
          });
          appStore.finishLiveActivity(activityId, 'AMBER', 'Offline queue mein surakshit hai');
        } else {
          appStore.restoreOptimisticSnapshot(snapshot);
          appStore.finishLiveActivity(
            activityId,
            'CRIMSON',
            err instanceof Error ? err.message : 'Bill save nahi ho paya'
          );
        }
      }
    })();
  };

  const handleVoidUndo = () => {
    if (!editingTx) return;
    Earcons.undoTapped();
    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = `delete:${editingTx.id}`;

    appStore.beginLiveActivity(
      activityId,
      `${editingTx.partyName || 'Bill'} hataya ja raha hai...`
    );
    appStore.removeCommittedEntityLocally('TRANSACTION', editingTx.id);
    onClose();

    void apiFetchJson(`/api/transactions/${encodeURIComponent(editingTx.id)}/undo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ forceWindowOverride: true, reason: 'manual_edit_void' }),
    })
      .then(() => {
        appStore.finishLiveActivity(activityId, 'AMBER', 'Bill hata diya gaya.');
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snapshot);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Bill hataya nahi ja saka — wapas rakha gaya'
        );
      });
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#080C14]/70 backdrop-blur-xs flex items-end justify-center pt-[calc(env(safe-area-inset-top,0px)+12px)]">
      <div className="w-full max-w-md frosted-alabaster rounded-t-[28px] border-t border-[#DCE4F0] p-4 pb-[max(env(safe-area-inset-bottom,0px),20px)] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-16px)] overflow-y-auto space-y-3 shadow-2xl">
        <div className="w-10 h-1 rounded-full bg-[#CBD5E1] mx-auto" />
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-[#0F172A]">
            {editingTx ? 'Bill Sudharein (Edit)' : 'Naya Manual Bill / Udhaar'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close manual entry"
            className="w-9 h-9 rounded-full bg-[#E8EEF7] border border-[#DCE4F0] flex items-center justify-center text-[#0F172A] cursor-pointer"
          >
            <X className="w-4 h-4" />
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
                  className={`min-h-[40px] rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                    txType === code
                      ? 'bg-[#080C14] text-[#00F5A0] border-[#059669]'
                      : 'bg-white border-[#DCE4F0] text-[#475569]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <select
            value={partyId}
            onChange={(e) => setPartyId(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-full border border-[#DCE4F0] bg-white text-sm font-semibold text-[#0F172A] outline-none"
          >
            <option value="">-- Naya / Walk-in Customer --</option>
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullLabel} {p.phoneE164 ? `(${p.phoneE164})` : ''}
              </option>
            ))}
          </select>

          {!partyId && !editingTx && (
            <div className="space-y-2 p-3 rounded-[20px] bg-[#E8EEF7] border border-[#DCE4F0]">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newPartyName}
                  onChange={(e) => setNewPartyName(e.target.value)}
                  placeholder="Customer Naam"
                  className="px-3 py-2 rounded-full border border-[#DCE4F0] bg-white text-xs font-semibold"
                />
                <input
                  type="text"
                  value={newPartyTag}
                  onChange={(e) => setNewPartyTag(e.target.value)}
                  placeholder="Tag (Plumber)"
                  className="px-3 py-2 rounded-full border border-[#DCE4F0] bg-white text-xs font-semibold"
                />
              </div>
              <div className="relative">
                <Phone className="w-3.5 h-3.5 text-[#5C6B80] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={newPartyPhoneDigits}
                  onChange={(e) => handleNewPhoneChange(e.target.value)}
                  placeholder="10-digit Mobile (Optional)"
                  className="w-full pl-9 pr-3 py-2 rounded-full border border-[#DCE4F0] bg-white text-xs font-semibold tabular-inr"
                />
              </div>
              {phoneMatchedParty && (
                <div className="text-xs font-bold text-[#064E3B] flex items-center gap-1">
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Pehle se saved: {phoneMatchedParty.fullLabel}</span>
                </div>
              )}
            </div>
          )}

          {!editingTx && txType === 'SALE_BILL' && (
            <input
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="Samaan / Item Details"
              className="w-full px-3.5 py-2.5 rounded-full border border-[#DCE4F0] bg-white text-sm font-medium"
            />
          )}

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-[18px] bg-[#D1FAE5]/55 border border-[#059669]/30 p-2.5">
              <label className="block text-[10px] font-bold uppercase text-[#064E3B] mb-1">
                Cash (₹)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={cashInr}
                onChange={(e) => setCashInr(e.target.value)}
                placeholder="0"
                className="w-full bg-transparent text-lg font-display font-bold tabular-inr text-[#0F172A] outline-none"
              />
            </div>
            <div className="rounded-[18px] bg-[#E8EEF7] border border-[#006875]/30 p-2.5">
              <label className="block text-[10px] font-bold uppercase text-[#006875] mb-1">
                UPI (₹)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={upiInr}
                onChange={(e) => setUpiInr(e.target.value)}
                placeholder="0"
                className="w-full bg-transparent text-lg font-display font-bold tabular-inr text-[#0F172A] outline-none"
              />
            </div>
            {txType !== 'UDHAAR_RECEIVED' && (
              <div className="rounded-[18px] bg-[#FEF3C7]/70 border border-[#F59E0B]/40 p-2.5">
                <label className="block text-[10px] font-bold uppercase text-[#78350F] mb-1">
                  Udhaar (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={udhaarInr}
                  onChange={(e) => setUdhaarInr(e.target.value)}
                  placeholder="0"
                  className="w-full bg-transparent text-lg font-display font-bold tabular-inr text-[#0F172A] outline-none"
                />
              </div>
            )}
          </div>

          {udhaarP > 0 && (
            <input
              type="date"
              value={dueDateIst}
              onChange={(e) => setDueDateIst(e.target.value)}
              className="w-full px-3.5 py-2 rounded-full border border-[#DCE4F0] bg-white text-xs font-semibold"
            />
          )}

          {errMsg && (
            <div className="p-2.5 rounded-[14px] bg-[#FFE4E6] text-[#881337] text-xs font-bold">
              {errMsg}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            {editingTx && (
              <button
                type="button"
                onClick={handleVoidUndo}
                className="min-h-[48px] px-4 rounded-full bg-[#FFE4E6] text-[#881337] border border-[#F43F5E]/40 font-bold text-xs flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Hatao</span>
              </button>
            )}
            <button
              type="submit"
              className="flex-1 min-h-[52px] rounded-full bg-[#047857] text-white font-bold text-sm shadow-lg active:scale-[0.98] transition-transform cursor-pointer"
            >
              Save Karein (₹{(totalP / 100).toFixed(0)})
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
