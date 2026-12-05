// src/client/components/ledger/AddMobileNumberSheet.tsx
import React, { useMemo, useState } from 'react';
import { Phone, MessageCircle, UserCheck, X, Check } from 'lucide-react';
import type { PartySummaryDto, TransactionCardDto } from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import { buildUpiUri, buildWhatsAppBillMessage } from '@shared/whatsappTemplates';
import { usePlatform } from '../../adapters/PlatformProvider';
import {
  apiFetchJson,
  appStore,
  fetchAndHydrateBootstrap,
  useAppState,
} from '../../state/appStore';

interface Props {
  tx?: TransactionCardDto | null;
  party?: PartySummaryDto | null;
  onClose: () => void;
  onPartyUpdated?: (party: PartySummaryDto) => void;
}

export const AddMobileNumberSheet: React.FC<Props> = ({
  tx,
  party: explicitParty,
  onClose,
  onPartyUpdated,
}) => {
  const { localStore, shareBridge } = usePlatform();
  const { shop, parties } = useAppState();

  const existingTxParty = tx?.partyId
    ? parties.find((p) => p.id === tx.partyId) ?? null
    : null;
  const targetInitialParty = explicitParty ?? existingTxParty;

  const initialDigits = (targetInitialParty?.phoneE164 ?? '').replace(/^\+91/, '').replace(/\D/g, '').slice(0, 10);
  const [phoneDigits, setPhoneDigits] = useState(initialDigits);
  const [nameInput, setNameInput] = useState(
    targetInitialParty?.displayName ?? tx?.partyName ?? ''
  );
  const [tagInput, setTagInput] = useState(targetInitialParty?.disambiguatorTag ?? '');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const normalizedE164 = phoneDigits.length === 10 ? `+91${phoneDigits}` : null;

  // Detect if entered 10-digit mobile already belongs to a saved shop customer/supplier
  const phoneMatchedParty = useMemo(() => {
    if (!normalizedE164) return null;
    return parties.find((p) => p.phoneE164 === normalizedE164) ?? null;
  }, [normalizedE164, parties]);

  const handlePhoneChange = (raw: string) => {
    const clean = raw.replace(/\D/g, '').slice(0, 10);
    setPhoneDigits(clean);
    setErrMsg(null);
    if (clean.length === 10) {
      const e164 = `+91${clean}`;
      const match = parties.find((p) => p.phoneE164 === e164);
      if (match) {
        setNameInput(match.displayName);
        setTagInput(match.disambiguatorTag ?? '');
      }
    }
  };

  const triggerSave = (andSendWhatsApp: boolean) => {
    if (!normalizedE164) {
      setErrMsg('10-digit mobile number daalein (e.g. 9876543210)');
      return;
    }

    const activeTargetParty = phoneMatchedParty ?? targetInitialParty;
    const resolvedName =
      nameInput.trim() ||
      activeTargetParty?.displayName ||
      `Customer ${phoneDigits.slice(-4)}`;
    const resolvedTag = tagInput.trim() || null;
    const fullLabel = resolvedTag ? `${resolvedName} (${resolvedTag})` : resolvedName;

    const activityId = `mobile:${tx?.id ?? activeTargetParty?.id ?? Date.now()}`;
    const snapshot = appStore.captureOptimisticSnapshot();
    const nowMs = Date.now();
    const tempPartyId = activeTargetParty?.id ?? generateUlid(nowMs);

    const optimisticParty: PartySummaryDto = activeTargetParty
      ? {
          ...activeTargetParty,
          displayName: resolvedName,
          disambiguatorTag: resolvedTag,
          fullLabel,
          normalizedName: resolvedName.toLowerCase(),
          phoneE164: normalizedE164,
          lastActivityAtMs: nowMs,
        }
      : {
          id: tempPartyId,
          partyType: tx?.txType === 'SUPPLIER_PURCHASE' ? 'SUPPLIER' : 'CUSTOMER',
          displayName: resolvedName,
          disambiguatorTag: resolvedTag,
          fullLabel,
          normalizedName: resolvedName.toLowerCase(),
          phoneE164: normalizedE164,
          preferredLocale: shop?.preferredLocale ?? 'hi-IN',
          gstin: null,
          receivablePaise: 0,
          payablePaise: 0,
          nextDueDateIst: null,
          lastReminderSentAtMs: null,
          lastActivityAtMs: nowMs,
        };

    // 1. Apply optimistic update & close immediately (zero UI block)
    appStore.beginLiveActivity(activityId, `${resolvedName} ka mobile save ho raha hai...`);
    appStore.optimisticUpsertParty(optimisticParty, tx?.id);
    onPartyUpdated?.(optimisticParty);
    onClose();

    if (andSendWhatsApp && tx && shop) {
      const unpaidAmount = tx.udhaarBalancePaise > 0 ? tx.udhaarBalancePaise : tx.totalAmountPaise;
      const upiUri = shop.upiVpa
        ? buildUpiUri({
            upiVpa: shop.upiVpa,
            payeeName: shop.upiPayeeName || shop.shopName,
            amountPaise: unpaidAmount,
            note: tx.invoiceNumber ?? tx.itemsSummary,
          })
        : undefined;
      const msg = buildWhatsAppBillMessage({
        locale: shop.preferredLocale,
        shopName: shop.shopName,
        partyName: fullLabel,
        invoiceNumber: tx.invoiceNumber,
        itemsSummary: tx.itemsSummary,
        totalPaise: tx.totalAmountPaise,
        paidPaise: tx.cashPaidPaise + tx.upiPaidPaise + tx.advanceAdjustedPaise,
        udhaarBalancePaise: tx.udhaarBalancePaise,
        upiUri,
      });
      void shareBridge.openWhatsApp(normalizedE164, msg);
    }

    // 2. Sync to Edge Worker D1 in background
    void (async () => {
      try {
        let savedParty: PartySummaryDto;
        if (activeTargetParty) {
          const needsPartyUpdate =
            activeTargetParty.phoneE164 !== normalizedE164 ||
            activeTargetParty.displayName !== resolvedName ||
            (activeTargetParty.disambiguatorTag ?? null) !== resolvedTag;

          if (needsPartyUpdate) {
            const pRes = await apiFetchJson<PartySummaryDto>(
              `/api/parties/${encodeURIComponent(activeTargetParty.id)}`,
              {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  displayName: resolvedName,
                  disambiguatorTag: resolvedTag,
                  phoneE164: normalizedE164,
                }),
              }
            );
            savedParty = pRes.data;
          } else {
            savedParty = activeTargetParty;
          }
        } else {
          const cRes = await apiFetchJson<PartySummaryDto>('/api/parties', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              partyType: tx?.txType === 'SUPPLIER_PURCHASE' ? 'SUPPLIER' : 'CUSTOMER',
              displayName: resolvedName,
              disambiguatorTag: resolvedTag,
              phoneE164: normalizedE164,
            }),
          });
          savedParty = cRes.data;
        }

        if (tx && tx.partyId !== savedParty.id) {
          await apiFetchJson(`/api/transactions/${encodeURIComponent(tx.id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ partyId: savedParty.id }),
          });
        }

        appStore.optimisticUpsertParty(savedParty, tx?.id, tempPartyId);
        await localStore.upsertParty(savedParty);
        onPartyUpdated?.(savedParty);
        appStore.finishLiveActivity(
          activityId,
          'EMERALD',
          `${savedParty.fullLabel} • Mobile number save hua`
        );
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      } catch (err) {
        appStore.restoreOptimisticSnapshot(snapshot);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Mobile number save nahi ho paya'
        );
      }
    })();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-end md:items-center justify-center md:p-6">
      <div className="w-full max-w-md md:max-w-lg bg-white rounded-t-2xl md:rounded-2xl md:shadow-2xl p-4 pb-6 md:p-6 space-y-3.5 shadow-dock">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#C2410C]">
              WHATSAPP &amp; KHATA LINK
            </div>
            <h3 className="text-lg font-extrabold text-[#111618]">
              {targetInitialParty?.phoneE164 ? 'Mobile / Naam Update Karein' : 'Mobile Number Jodein'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mobile sheet"
            className="w-9 h-9 rounded-full bg-[#EFECE4] text-[#3D474D] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-[#3D474D]">
            10-Digit Mobile Number
          </label>
          <div className="flex items-center gap-2">
            <span className="px-3 py-3 rounded-xl bg-[#EFECE4] text-sm font-extrabold text-[#111618] tabular-inr">
              +91
            </span>
            <div className="relative flex-1">
              <Phone className="w-4 h-4 text-[#3D474D] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                inputMode="numeric"
                autoFocus
                maxLength={10}
                value={phoneDigits}
                onChange={(e) => handlePhoneChange(e.target.value)}
                placeholder="9876543210"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border-2 border-[#066E43] text-lg font-extrabold tabular-inr text-[#111618]"
              />
            </div>
          </div>
        </div>

        {phoneMatchedParty && (
          <div className="p-3 rounded-xl bg-[#E3F7ED] border border-[#066E43]/30 text-xs font-bold text-[#044B2D] flex items-start gap-2">
            <UserCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Yeh number pehle se <strong>{phoneMatchedParty.fullLabel}</strong> par saved hai — unka naam apne aap select ho gaya! Chaahein toh neeche update karein.
            </span>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2 space-y-1">
            <label className="block text-xs font-bold text-[#3D474D]">Customer Naam</label>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="e.g. Ramesh Sharma"
              className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm font-semibold text-[#111618]"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-bold text-[#3D474D]">Tag (Opt.)</label>
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="Plumber"
              className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm font-semibold text-[#111618]"
            />
          </div>
        </div>

        {errMsg && (
          <div className="p-2.5 rounded-xl bg-[#FEECEC] text-[#7F1D1D] text-xs font-bold">
            {errMsg}
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => triggerSave(false)}
            className="flex-1 min-h-[48px] rounded-xl bg-[#EFECE4] border border-[#C9C4B8] text-[#111618] font-extrabold text-sm flex items-center justify-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>Save Karein</span>
          </button>
          {tx && (
            <button
              type="button"
              onClick={() => triggerSave(true)}
              className="flex-1 min-h-[48px] rounded-xl bg-[#0A5C36] text-white font-extrabold text-sm flex items-center justify-center gap-1.5"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Save &amp; WhatsApp</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
