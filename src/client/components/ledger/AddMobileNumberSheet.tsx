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

  const initialDigits = (targetInitialParty?.phoneE164 ?? '')
    .replace(/^\+91/, '')
    .replace(/\D/g, '')
    .slice(0, 10);
  const [phoneDigits, setPhoneDigits] = useState(initialDigits);
  const [nameInput, setNameInput] = useState(
    targetInitialParty?.displayName ?? tx?.partyName ?? ''
  );
  const [tagInput, setTagInput] = useState(targetInitialParty?.disambiguatorTag ?? '');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const normalizedE164 = phoneDigits.length === 10 ? `+91${phoneDigits}` : null;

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
    <div className="fixed inset-0 z-50 bg-[#080C14]/70 backdrop-blur-xs flex items-end justify-center pt-[calc(env(safe-area-inset-top,0px)+12px)]">
      <div className="w-full max-w-md obsidian-glass rounded-t-[28px] border-t border-[#00F5A0]/50 p-4 pb-[max(env(safe-area-inset-bottom,0px),20px)] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-16px)] overflow-y-auto text-[#F8FAFC] space-y-3.5 shadow-2xl">
        <div className="w-10 h-1 rounded-full bg-[#94A3B8]/50 mx-auto" />
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#00F5A0]">
              WhatsApp &amp; Khata Link
            </div>
            <h3 className="font-display text-lg font-bold text-[#F8FAFC]">
              {targetInitialParty?.phoneE164 ? 'Mobile / Naam Update Karein' : 'Mobile Number Jodein'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mobile sheet"
            className="w-9 h-9 rounded-full bg-[#111827] border border-white/15 text-[#94A3B8] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 rounded-full bg-[#111827] border border-[#00F5A0]/60 px-4">
          <span className="font-display text-sm font-bold text-[#94A3B8] pr-2 border-r border-white/15 tabular-inr">
            +91
          </span>
          <Phone className="w-4 h-4 text-[#00F5A0] shrink-0" />
          <input
            type="tel"
            inputMode="numeric"
            autoFocus
            maxLength={10}
            value={phoneDigits}
            onChange={(e) => handlePhoneChange(e.target.value)}
            placeholder="9876543210"
            className="flex-1 py-3 bg-transparent text-lg font-display font-bold tabular-inr text-[#F8FAFC] outline-none placeholder:text-[#5C6B80]"
          />
        </div>

        {phoneMatchedParty && (
          <div className="p-3 rounded-[18px] bg-[#D1FAE5] text-[#064E3B] text-xs font-bold flex items-start gap-2">
            <UserCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Yeh number pehle se <strong>{phoneMatchedParty.fullLabel}</strong> par saved hai!
            </span>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          <input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Customer Naam"
            className="col-span-2 px-3.5 py-2.5 rounded-full bg-[#111827] border border-white/15 text-xs font-semibold text-[#F8FAFC] outline-none"
          />
          <input
            type="text"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            placeholder="Tag"
            className="px-3.5 py-2.5 rounded-full bg-[#111827] border border-white/15 text-xs font-semibold text-[#F8FAFC] outline-none"
          />
        </div>

        {errMsg && (
          <div className="p-2.5 rounded-[14px] bg-[#FFE4E6] text-[#881337] text-xs font-bold">
            {errMsg}
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => triggerSave(false)}
            className="flex-1 min-h-[48px] rounded-full bg-[#111827] border border-white/20 text-[#F8FAFC] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Check className="w-4 h-4 text-[#00F5A0]" />
            <span>Save Karein</span>
          </button>
          {tx && (
            <button
              type="button"
              onClick={() => triggerSave(true)}
              className="flex-1 min-h-[48px] rounded-full bg-[#047857] text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <MessageCircle className="w-4 h-4 text-[#00F5A0]" />
              <span>Save &amp; WhatsApp</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
