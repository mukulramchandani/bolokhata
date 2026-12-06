// src/client/components/khata/PartyDetailScreen.tsx
// Screen 6 Expanded Party Polite Reminder Sheet + Statement
import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  MessageCircle,
  Pencil,
  Phone,
  QrCode,
  Send,
  X,
} from 'lucide-react';
import type { PartySummaryDto, SupportedLocale, TransactionCardDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { buildWhatsAppUdhaarReminder } from '@shared/whatsappTemplates';
import { usePlatform } from '../../adapters/PlatformProvider';
import { useVoiceCapture } from '../../hooks/useVoiceCapture';
import { apiFetchJson, appStore, useAppState } from '../../state/appStore';
import { BoloKhataMicEmblem } from '../layout/BoloKhataLogo';
import { TransactionCard } from '../ledger/TransactionCard';
import { AddMobileNumberSheet } from '../ledger/AddMobileNumberSheet';
import { VoiceTurnStatusStrip } from '../voice/VoiceTurnStatusStrip';

interface Props {
  partyId: string;
  onBack: () => void;
  onEditTx: (tx: TransactionCardDto) => void;
  embeddedDesktop?: boolean;
}

const REMINDER_LANG_OPTIONS: Array<{ locale: SupportedLocale; label: string }> = [
  { locale: 'en-IN', label: 'Hinglish' },
  { locale: 'hi-IN', label: 'हिंदी' },
  { locale: 'kn-IN', label: 'ಕನ್ನಡ' },
  { locale: 'ta-IN', label: 'தமிழ்' },
  { locale: 'mr-IN', label: 'मराठी' },
  { locale: 'gu-IN', label: 'ગુજરાતી' },
];

export const PartyDetailScreen: React.FC<Props> = ({ partyId, onBack, onEditTx }) => {
  const { shareBridge } = usePlatform();
  const { triggerTapVoice } = useVoiceCapture();
  const { shop, todayTransactions, parties } = useAppState();
  const [party, setParty] = useState<PartySummaryDto | null>(null);
  const [txs, setTxs] = useState<TransactionCardDto[]>([]);
  const [reminderLocale, setReminderLocale] = useState<SupportedLocale>('hi-IN');
  const [reminderText, setReminderText] = useState('');
  const [upiUri, setUpiUri] = useState<string | null>(null);
  const [showMobileSheet, setShowMobileSheet] = useState(false);
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiFetchJson<{
      party: PartySummaryDto;
      transactions: TransactionCardDto[];
      upiUri: string | null;
      whatsappReminderText: string | null;
    }>(`/api/parties/${encodeURIComponent(partyId)}/ledger`)
      .then((res) => {
        setParty(res.data.party);
        setTxs(res.data.transactions);
        setUpiUri(res.data.upiUri);
        setReminderLocale(
          res.data.party.preferredLocale ?? shop?.preferredLocale ?? 'hi-IN'
        );
        setReminderText(res.data.whatsappReminderText ?? '');
      })
      .catch((err) => {
        appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Ledger load error');
      })
      .finally(() => setLoading(false));
  }, [partyId, shop?.preferredLocale]);

  const liveParty = parties.find((p) => p.id === partyId) ?? party;
  const displayedTxs = txs
    .filter((t) => {
      const storeHasDay = todayTransactions.some((st) => st.businessDateIst === t.businessDateIst);
      if (!storeHasDay) return true;
      return todayTransactions.some((st) => st.id === t.id && st.partyId === partyId);
    })
    .map((t) => todayTransactions.find((st) => st.id === t.id) ?? t);

  if (!shop) return null;

  const latestProofTx = displayedTxs.find((t) => Boolean(t.proofPhotoUrl)) ?? null;

  const handleSwitchReminderLang = (loc: SupportedLocale) => {
    setReminderLocale(loc);
    if (!liveParty || liveParty.receivablePaise <= 0) return;
    setReminderText(
      buildWhatsAppUdhaarReminder({
        locale: loc,
        shopName: shop.shopName,
        partyName: liveParty.fullLabel,
        receivablePaise: liveParty.receivablePaise,
        dueDateIst: liveParty.nextDueDateIst,
        upiUri: upiUri ?? undefined,
      })
    );
  };

  const handleSendWhatsAppReminder = async () => {
    if (!liveParty) return;
    if (!liveParty.phoneE164) {
      setShowMobileSheet(true);
      return;
    }
    await shareBridge.openWhatsApp(liveParty.phoneE164, reminderText);
    await apiFetchJson(`/api/parties/${encodeURIComponent(liveParty.id)}/mark-reminded`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }).catch(() => undefined);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="px-3.5 py-2 rounded-full bg-white border border-[#DCE4F0] text-xs font-bold text-[#0F172A] flex items-center gap-1.5 shadow-xs cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Sab Khata</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void triggerTapVoice({ screenContextOverride: 'PARTY_DETAIL' })}
            className="px-3 py-2 rounded-full obsidian-glass border border-[#00E5FF]/50 text-xs font-bold text-[#00F5A0] flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <BoloKhataMicEmblem size={16} rupeeColor="#00A870" />
            <span>Bolein</span>
          </button>

          {upiUri && liveParty && liveParty.receivablePaise > 0 && (
            <button
              type="button"
              onClick={() =>
                appStore.setState({
                  activeQrModalUri: {
                    upiUri,
                    amountPaise: liveParty.receivablePaise,
                    label: liveParty.fullLabel,
                  },
                })
              }
              className="px-3.5 py-2 rounded-full bg-[#E8EEF7] border border-[#DCE4F0] text-xs font-bold text-[#047857] flex items-center gap-1 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>QR Pass</span>
            </button>
          )}
        </div>
      </div>

      <VoiceTurnStatusStrip currentScreen="PARTY_DETAIL" />

      {loading || !liveParty ? (
        <div className="frosted-alabaster rounded-[24px] p-6 border border-[#DCE4F0] text-center text-sm font-semibold text-[#475569]">
          Hisab load ho raha hai...
        </div>
      ) : (
        <>
          {/* Party Header Summary */}
          <section className="frosted-alabaster rounded-[24px] p-4 border border-[#DCE4F0] flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-[20px] font-bold text-[#0F172A] truncate">
                {liveParty.fullLabel}
              </h2>
              <button
                type="button"
                onClick={() => setShowMobileSheet(true)}
                className="mt-1 text-xs font-bold text-[#475569] flex items-center gap-1 hover:text-[#0F172A] cursor-pointer"
              >
                <Phone className="w-3 h-3 text-[#047857]" />
                <span>{liveParty.phoneE164 ?? '+ Mobile No. jodein'}</span>
                <Pencil className="w-3 h-3 text-[#047857]" />
              </button>
            </div>

            <div className="text-right shrink-0">
              {liveParty.receivablePaise > 0 ? (
                <span className="inline-flex px-3 py-1 rounded-full bg-[#FEF3C7] text-[#78350F] font-display font-bold text-base tabular-inr">
                  Lena {formatInr(liveParty.receivablePaise)}
                </span>
              ) : liveParty.payablePaise > 0 ? (
                <span className="inline-flex px-3 py-1 rounded-full bg-[#FFE4E6] text-[#881337] font-display font-bold text-base tabular-inr">
                  Dena {formatInr(liveParty.payablePaise)}
                </span>
              ) : (
                <span className="inline-flex px-3 py-1 rounded-full bg-[#D1FAE5] text-[#064E3B] font-bold text-xs">
                  Hisab Clear
                </span>
              )}
            </div>
          </section>

          {/* Expanded Obsidian Polite Reminder Sheet (Screen 6) */}
          {liveParty.receivablePaise > 0 && (
            <section className="obsidian-glass rounded-[24px] p-4 border border-[#059669] text-[#F8FAFC] space-y-3 shadow-xl">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {latestProofTx?.proofPhotoUrl && (
                    <button
                      type="button"
                      onClick={() => setProofUrl(latestProofTx.proofPhotoUrl!)}
                      className="shrink-0 cursor-pointer"
                    >
                      <img
                        src={latestProofTx.proofPhotoUrl}
                        alt="Paper proof"
                        className="w-11 h-11 rounded-[12px] object-cover border border-[#00E5FF]"
                      />
                    </button>
                  )}
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#00E5FF]">
                      {latestProofTx?.proofPhotoUrl
                        ? 'Paper Proof Attached'
                        : '1-Tap Polite Recovery'}
                    </span>
                    <h3 className="text-[15px] font-semibold text-[#F8FAFC] truncate">
                      Polite Reminder • {liveParty.displayName}
                    </h3>
                  </div>
                </div>
              </div>

              {/* Multi-Language Pill Switcher */}
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {REMINDER_LANG_OPTIONS.map((opt) => (
                  <button
                    key={opt.locale}
                    type="button"
                    onClick={() => handleSwitchReminderLang(opt.locale)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 cursor-pointer ${
                      reminderLocale === opt.locale
                        ? 'bg-[#047857] text-white'
                        : 'bg-[#111827] text-[#94A3B8]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <textarea
                rows={3}
                value={reminderText}
                onChange={(e) => setReminderText(e.target.value)}
                className="w-full rounded-[16px] bg-[#111827] border border-[#CBD5E1]/25 p-3 text-xs font-medium text-[#E2E8F0] outline-none"
              />

              <button
                type="button"
                onClick={() => void handleSendWhatsAppReminder()}
                className="w-full min-h-[48px] rounded-full bg-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-transform cursor-pointer"
              >
                {liveParty.phoneE164 ? (
                  <>
                    <Send className="w-4 h-4 text-[#00F5A0]" />
                    <span>Send Polite WhatsApp Reminder</span>
                  </>
                ) : (
                  <>
                    <MessageCircle className="w-4 h-4 text-[#00F5A0]" />
                    <span>Mobile Number Jodkar Bhejein</span>
                  </>
                )}
              </button>
            </section>
          )}

          <div className="font-mono-telemetry text-[11px] font-bold uppercase tracking-wider text-[#5C6B80]">
            Statement ({displayedTxs.length})
          </div>
          <div className="space-y-2.5">
            {displayedTxs.map((tx) => (
              <TransactionCard
                key={tx.id}
                tx={tx}
                shop={shop}
                partyPhoneE164={liveParty.phoneE164}
                onEditTx={onEditTx}
                onAddMobile={() => setShowMobileSheet(true)}
                onViewProof={(u) => setProofUrl(u)}
              />
            ))}
          </div>
        </>
      )}

      {showMobileSheet && liveParty && (
        <AddMobileNumberSheet
          party={liveParty}
          onClose={() => setShowMobileSheet(false)}
          onPartyUpdated={(updated) => {
            setParty(updated);
            setTxs((prev) =>
              prev.map((t) =>
                t.partyId === updated.id ? { ...t, partyName: updated.fullLabel } : t
              )
            );
          }}
        />
      )}

      {proofUrl && (
        <div className="fixed inset-0 z-50 bg-[#080C14]/85 backdrop-blur-xs flex items-center justify-center p-4 pt-[calc(env(safe-area-inset-top,0px)+16px)] pb-[max(env(safe-area-inset-bottom,0px),16px)]">
          <div className="relative max-w-md w-full obsidian-glass rounded-[24px] overflow-hidden border border-[#00E5FF]/50 shadow-2xl">
            <button
              type="button"
              onClick={() => setProofUrl(null)}
              className="absolute top-3 right-3 w-9 h-9 rounded-full bg-[#080C14]/80 border border-white/20 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img src={proofUrl} alt="Parchi proof" className="w-full max-h-[75vh] object-contain" />
          </div>
        </div>
      )}
    </div>
  );
};
