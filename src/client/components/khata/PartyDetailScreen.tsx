// src/client/components/khata/PartyDetailScreen.tsx
import React, { useEffect, useState } from 'react';
import { ArrowLeft, MessageCircle, QrCode, X } from 'lucide-react';
import type { PartySummaryDto, TransactionCardDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { usePlatform } from '../../adapters/PlatformProvider';
import { apiFetchJson, appStore, useAppState } from '../../state/appStore';
import { TransactionCard } from '../ledger/TransactionCard';

interface Props {
  partyId: string;
  onBack: () => void;
  onEditTx: (tx: TransactionCardDto) => void;
}

export const PartyDetailScreen: React.FC<Props> = ({ partyId, onBack, onEditTx }) => {
  const { shareBridge } = usePlatform();
  const { shop } = useAppState();
  const [party, setParty] = useState<PartySummaryDto | null>(null);
  const [txs, setTxs] = useState<TransactionCardDto[]>([]);
  const [reminderText, setReminderText] = useState('');
  const [upiUri, setUpiUri] = useState<string | null>(null);
  const [showReminderEditor, setShowReminderEditor] = useState(false);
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
        setReminderText(res.data.whatsappReminderText ?? '');
      })
      .catch((err) => {
        appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Ledger load error');
      })
      .finally(() => setLoading(false));
  }, [partyId]);

  if (!shop) return null;

  const handleSendWhatsAppReminder = async () => {
    if (!party) return;
    await shareBridge.openWhatsApp(party.phoneE164, reminderText);
    await apiFetchJson(`/api/parties/${encodeURIComponent(party.id)}/mark-reminded`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }).catch(() => undefined);
    setShowReminderEditor(false);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[42px] px-2.5 rounded-xl bg-white border border-[#C9C4B8] text-sm font-bold flex items-center gap-1.5"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Sab Khata</span>
        </button>
      </div>

      {loading || !party ? (
        <div className="bg-white rounded-[14px] p-6 shadow-card text-center text-sm text-[#3D474D]">
          Hisab load ho raha hai...
        </div>
      ) : (
        <>
          <div className="bg-white rounded-[14px] p-4 shadow-card space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xl font-bold text-[#111618]">{party.fullLabel}</div>
                <div className="text-xs text-[#3D474D]">{party.phoneE164 ?? 'No phone saved'}</div>
              </div>
              <div className="text-right">
                {party.receivablePaise > 0 ? (
                  <span className="px-2.5 py-1 rounded-lg bg-[#FFF2E0] text-[#7A3700] font-extrabold text-base tabular-inr">
                    Lena {formatInr(party.receivablePaise)}
                  </span>
                ) : party.payablePaise > 0 ? (
                  <span className="px-2.5 py-1 rounded-lg bg-[#FEECEC] text-[#7F1D1D] font-extrabold text-base tabular-inr">
                    Dena {formatInr(party.payablePaise)}
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-lg bg-[#E3F7ED] text-[#044B2D] font-bold text-sm">
                    Hisab Clear
                  </span>
                )}
              </div>
            </div>

            {party.receivablePaise > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowReminderEditor((v) => !v)}
                  className="flex-1 min-h-[46px] rounded-xl bg-[#0A5C36] text-white font-bold text-sm flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Polite WhatsApp Reminder</span>
                </button>
                {upiUri && (
                  <button
                    type="button"
                    onClick={() =>
                      appStore.setState({
                        activeQrModalUri: {
                          upiUri,
                          amountPaise: party.receivablePaise,
                          label: party.fullLabel,
                        },
                      })
                    }
                    className="min-h-[46px] px-3.5 rounded-xl bg-[#EFECE4] border border-[#C9C4B8] font-bold text-sm flex items-center gap-1"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>QR</span>
                  </button>
                )}
              </div>
            )}

            {showReminderEditor && (
              <div className="p-3 rounded-xl bg-[#F6F4EE] border border-[#C9C4B8] space-y-2">
                <div className="text-xs font-bold text-[#3D474D]">
                  WhatsApp Message Preview (Editable):
                </div>
                <textarea
                  rows={4}
                  value={reminderText}
                  onChange={(e) => setReminderText(e.target.value)}
                  className="w-full p-2.5 rounded-lg bg-white border border-[#C9C4B8] text-sm"
                />
                <button
                  type="button"
                  onClick={() => void handleSendWhatsAppReminder()}
                  className="w-full min-h-[44px] rounded-xl bg-[#066E43] text-white font-bold text-sm"
                >
                  WhatsApp par Bhejein
                </button>
              </div>
            )}
          </div>

          <div className="text-xs font-extrabold uppercase tracking-wider text-[#3D474D]">
            STATEMENT ({txs.length})
          </div>
          <div className="space-y-2.5">
            {txs.map((tx) => (
              <TransactionCard
                key={tx.id}
                tx={tx}
                shop={shop}
                partyPhoneE164={party.phoneE164}
                onEditTx={onEditTx}
                onViewProof={(u) => setProofUrl(u)}
              />
            ))}
          </div>
        </>
      )}

      {proofUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="relative max-w-md w-full bg-white rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setProofUrl(null)}
              className="absolute top-2 right-2 w-9 h-9 rounded-full bg-black/70 text-white flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
            <img src={proofUrl} alt="Parchi proof" className="w-full max-h-[75vh] object-contain" />
          </div>
        </div>
      )}
    </div>
  );
};
