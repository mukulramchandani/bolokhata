// src/client/components/khata/KhataListScreen.tsx
// Screen 6: Unified Udhaar Khata & Duplicate-Safe Smart Party Bento Cards
import React, { useState } from 'react';
import {
  Check,
  MessageCircle,
  Plus,
  Search,
  Send,
  Sparkles,
  Tag,
  UserCheck,
  X,
  Phone,
} from 'lucide-react';
import type { PartySummaryDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { generateUlid } from '@shared/ulid';
import { formatIstDateDisplay, getCurrentIstDate, toIstDateString } from '@shared/istDate';
import { BoloKhataMicEmblem } from '../layout/BoloKhataLogo';
import { buildUpiUri, buildWhatsAppUdhaarReminder } from '@shared/whatsappTemplates';
import { usePlatform } from '../../adapters/PlatformProvider';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';
import { useVoiceCapture } from '../../hooks/useVoiceCapture';
import { VoiceTurnStatusStrip } from '../voice/VoiceTurnStatusStrip';

interface Props {
  onSelectParty: (partyId: string) => void;
  selectedPartyId?: string | null;
}

export const KhataListScreen: React.FC<Props> = ({ onSelectParty }) => {
  const { localStore, shareBridge } = usePlatform();
  const { parties, shop, totalReceivablePaise } = useAppState();
  const { triggerTapVoice } = useVoiceCapture();

  const [filter, setFilter] = useState<'ALL' | 'DUE_TODAY' | 'LENA' | 'DENA'>('ALL');
  const [query, setQuery] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [tag, setTag] = useState('');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [partyType, setPartyType] = useState<'CUSTOMER' | 'SUPPLIER'>('CUSTOMER');

  const todayIst = getCurrentIstDate();
  const totalPayablePaise = parties.reduce((sum, p) => sum + (p.payablePaise ?? 0), 0);
  const dueTodayCount = parties.filter(
    (p) => p.receivablePaise > 0 && Boolean(p.nextDueDateIst && p.nextDueDateIst <= todayIst)
  ).length;

  const filtered = parties.filter((p) => {
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      if (!p.fullLabel.toLowerCase().includes(q) && !(p.phoneE164 ?? '').includes(q)) {
        return false;
      }
    }
    if (filter === 'LENA') return p.receivablePaise > 0 || p.partyType === 'CUSTOMER';
    if (filter === 'DENA') return p.payablePaise > 0 || p.partyType === 'SUPPLIER';
    if (filter === 'DUE_TODAY') {
      return p.receivablePaise > 0 && Boolean(p.nextDueDateIst && p.nextDueDateIst <= todayIst);
    }
    return true;
  });

  const cleanNewDigits = phoneDigits.replace(/\D/g, '').slice(0, 10);
  const matchedExistingByPhone =
    cleanNewDigits.length === 10
      ? parties.find((p) => p.phoneE164 === `+91${cleanNewDigits}`) ?? null
      : null;

  const markPartyReminded = (partyId: string) => {
    const nowMs = Date.now();
    appStore.setState((prev) => ({
      ...prev,
      parties: prev.parties.map((item) =>
        item.id === partyId ? { ...item, lastReminderSentAtMs: nowMs } : item,
      ),
    }));
    void apiFetchJson(`/api/parties/${encodeURIComponent(partyId)}/mark-reminded`, {
      method: 'POST',
    }).catch(() => {
      // Non-critical cooldown timestamp sync
    });
  };

  const handleQuickRemind = (e: React.MouseEvent, party: PartySummaryDto) => {
    e.stopPropagation();
    if (!shop) return;
    if (!party.phoneE164) {
      onSelectParty(party.id);
      return;
    }
    const upiUri =
      shop.upiVpa && party.receivablePaise > 0
        ? buildUpiUri({
            upiVpa: shop.upiVpa,
            payeeName: shop.upiPayeeName || shop.shopName,
            amountPaise: party.receivablePaise,
            note: `${shop.shopName} Khata`,
          })
        : undefined;
    const msg = buildWhatsAppUdhaarReminder({
      locale: party.preferredLocale ?? shop.preferredLocale,
      shopName: shop.shopName,
      partyName: party.fullLabel,
      receivablePaise: party.receivablePaise,
      dueDateIst: party.nextDueDateIst,
      upiUri,
    });
    markPartyReminded(party.id);
    void shareBridge.openWhatsApp(party.phoneE164, msg);
  };

  const sprintCandidates = parties
    .filter(
      (p) =>
        p.receivablePaise > 0 &&
        Boolean(p.phoneE164) &&
        !(p.lastReminderSentAtMs && toIstDateString(p.lastReminderSentAtMs) === todayIst),
    )
    .sort((a, b) => {
      const aDue = a.nextDueDateIst && a.nextDueDateIst <= todayIst ? 1 : 0;
      const bDue = b.nextDueDateIst && b.nextDueDateIst <= todayIst ? 1 : 0;
      return bDue - aDue || b.receivablePaise - a.receivablePaise;
    });
  const sprintTotalPaise = sprintCandidates.reduce((s, p) => s + p.receivablePaise, 0);
  const sprintTarget = sprintCandidates[0] ?? null;

  const handleCreateParty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() && !matchedExistingByPhone) return;

    if (matchedExistingByPhone) {
      setShowAdd(false);
      onSelectParty(matchedExistingByPhone.id);
      appStore.showToast('EMERALD', `${matchedExistingByPhone.fullLabel} khol diya gaya.`);
      return;
    }

    const nowMs = Date.now();
    const cleanName = displayName.trim();
    const cleanTag = tag.trim() || null;
    const phoneE164 = cleanNewDigits.length === 10 ? `+91${cleanNewDigits}` : null;
    const tempId = generateUlid(nowMs);
    const optimisticParty: PartySummaryDto = {
      id: tempId,
      partyType,
      displayName: cleanName,
      disambiguatorTag: cleanTag,
      fullLabel: cleanTag ? `${cleanName} (${cleanTag})` : cleanName,
      normalizedName: cleanName.toLowerCase(),
      phoneE164,
      preferredLocale: 'hi-IN',
      gstin: null,
      receivablePaise: 0,
      payablePaise: 0,
      nextDueDateIst: null,
      lastReminderSentAtMs: null,
      lastActivityAtMs: nowMs,
    };

    const snap = appStore.captureOptimisticSnapshot();
    appStore.optimisticUpsertParty(optimisticParty);
    setShowAdd(false);
    setDisplayName('');
    setTag('');
    setPhoneDigits('');
    appStore.showToast('EMERALD', `${optimisticParty.fullLabel} add ho gayi!`);

    void apiFetchJson<PartySummaryDto>('/api/parties', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        partyType,
        displayName: cleanName,
        disambiguatorTag: cleanTag,
        phoneE164,
      }),
    })
      .then(async (res) => {
        appStore.optimisticUpsertParty(res.data, undefined, tempId);
        await localStore.upsertParty(res.data);
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snap);
        appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Party error');
      });
  };

  return (
    <div className="space-y-3">
      {/* Top Dual Glass Summary: KUL LENA & KUL DENA */}
      <section className="grid grid-cols-2 gap-2.5">
        <article className="frosted-alabaster rounded-[24px] p-3.5 border border-[#059669]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#047857]">
            Kul Lena
          </span>
          <p className="font-display text-[24px] font-bold text-[#0F172A] tabular-inr leading-tight mt-0.5">
            {formatInr(totalReceivablePaise)}
          </p>
        </article>
        <article className="frosted-alabaster rounded-[24px] p-3.5 border border-[#F59E0B]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#78350F]">
            Kul Dena
          </span>
          <p className="font-display text-[24px] font-bold text-[#0F172A] tabular-inr leading-tight mt-0.5">
            {formatInr(totalPayablePaise)}
          </p>
        </article>
      </section>

      {/* Morning Vasooli Sprint Deck (Cooldown-Aware 1-by-1 Collection) */}
      {sprintTarget && (
        <section className="obsidian-glass rounded-[24px] p-3.5 border border-[#00F5A0]/45 text-[#F8FAFC] shadow-lg">
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#00F5A0] flex items-center gap-1 truncate">
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>
                  Morning Vasooli ({sprintCandidates.length} • {formatInr(sprintTotalPaise)})
                </span>
              </div>
              <p className="text-xs text-[#E2E8F0] mt-0.5 truncate">
                Next:{' '}
                <strong className="text-white">
                  {sprintTarget.displayName || sprintTarget.fullLabel}
                </strong>{' '}
                •{' '}
                <span className="font-display font-bold text-[#FF9900] tabular-inr">
                  {formatInr(sprintTarget.receivablePaise)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={(e) => handleQuickRemind(e, sprintTarget)}
              className="px-3.5 py-2 rounded-full bg-gradient-to-r from-[#00F5A0] to-[#059669] text-[#080C14] font-bold text-xs flex items-center gap-1.5 shrink-0 shadow-md active:scale-95 transition-transform cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send &amp; Next</span>
            </button>
          </div>
        </section>
      )}

      {/* Glowing Voice Command Search Bar + Add Button */}
      <div className="flex items-center gap-2">
        <div className="flex-1 obsidian-glass rounded-full px-3 py-2 flex items-center gap-2 border border-[#00E5FF]">
          <button
            type="button"
            onClick={() => void triggerTapVoice({ screenContextOverride: 'KHATA' })}
            aria-label="Speak Khata query"
            className="w-6 h-6 rounded-full liquid-orb-emerald flex items-center justify-center shrink-0 cursor-pointer"
          >
            <BoloKhataMicEmblem size={16} rupeeColor="#00A870" />
          </button>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Speak or search: "Raju Plumber"'
            className="w-full bg-transparent text-xs font-medium text-[#F8FAFC] placeholder:text-[#94A3B8] outline-none min-w-0"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="text-[#94A3B8] shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <Sparkles className="w-3.5 h-3.5 text-[#00F5A0] shrink-0" />
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowAdd(true)}
          aria-label="Add new party"
          className="h-10 px-3.5 rounded-full bg-[#047857] text-white font-bold text-xs flex items-center gap-1 shrink-0 shadow-sm active:scale-95 transition-transform cursor-pointer"
        >
          <Plus className="w-4 h-4 text-[#00F5A0]" />
          <span>Add</span>
        </button>
      </div>

      <VoiceTurnStatusStrip currentScreen="KHATA" />

      {/* Filter Capsules */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        <button
          type="button"
          onClick={() => setFilter('ALL')}
          className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer ${
            filter === 'ALL'
              ? 'bg-[#080C14] text-[#F8FAFC]'
              : 'bg-white border border-[#DCE4F0] text-[#475569]'
          }`}
        >
          All ({parties.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('DUE_TODAY')}
          className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 flex items-center gap-1.5 cursor-pointer ${
            filter === 'DUE_TODAY'
              ? 'bg-[#881337] text-white'
              : 'bg-[#FFE4E6] text-[#881337]'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              filter === 'DUE_TODAY' ? 'bg-white' : 'bg-[#F43F5E]'
            }`}
          />
          <span>Due Today ({dueTodayCount})</span>
        </button>
        <button
          type="button"
          onClick={() => setFilter('LENA')}
          className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer ${
            filter === 'LENA'
              ? 'bg-[#047857] text-white'
              : 'bg-white border border-[#DCE4F0] text-[#475569]'
          }`}
        >
          Customers
        </button>
        <button
          type="button"
          onClick={() => setFilter('DENA')}
          className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer ${
            filter === 'DENA'
              ? 'bg-[#78350F] text-white'
              : 'bg-white border border-[#DCE4F0] text-[#475569]'
          }`}
        >
          Suppliers
        </button>
      </div>

      {/* Duplicate-Safe Smart Party Bento Cards */}
      {filtered.length === 0 ? (
        <div className="frosted-alabaster rounded-[24px] p-6 border border-[#DCE4F0] text-center space-y-1.5">
          <Search className="w-6 h-6 text-[#5C6B80] mx-auto" />
          <p className="text-sm font-semibold text-[#475569]">
            Koi party nahi mili. Voice se bill bolein ya + Add tap karein.
          </p>
        </div>
      ) : (
        <section className="space-y-2.5">
          {filtered.map((p) => {
            const isDueToday =
              p.receivablePaise > 0 && Boolean(p.nextDueDateIst && p.nextDueDateIst <= todayIst);
            const remindedToday = Boolean(
              p.lastReminderSentAtMs && toIstDateString(p.lastReminderSentAtMs) === todayIst,
            );
            return (
              <article
                key={p.id}
                onClick={() => onSelectParty(p.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && onSelectParty(p.id)}
                className={`frosted-alabaster rounded-[24px] p-3.5 flex items-center justify-between gap-2.5 cursor-pointer active:scale-[0.99] transition-transform ${
                  isDueToday ? 'border border-[#F43F5E]' : 'border border-[#DCE4F0]'
                }`}
              >
                <div className="flex flex-col gap-1.5 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h2 className="font-display text-[17px] font-bold text-[#0F172A] truncate">
                      {p.displayName || p.fullLabel}
                    </h2>
                    {p.disambiguatorTag && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E8EEF7] border border-[#DCE4F0] text-[11px] font-bold text-[#0F172A]">
                        <Tag className="w-2.5 h-2.5 text-[#047857]" />
                        <span>{p.disambiguatorTag}</span>
                      </span>
                    )}
                    {remindedToday && (
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[10px] font-bold">
                        <Check className="w-2.5 h-2.5" /> Sent Today
                      </span>
                    )}
                  </div>

                  {p.receivablePaise > 0 ? (
                    isDueToday ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FFE4E6] text-[#881337] text-[11px] font-bold w-fit">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#F43F5E]" />
                        <span>Due Today</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#78350F] text-[11px] font-bold w-fit">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />
                        <span>
                          {p.nextDueDateIst
                            ? `Due ${formatIstDateDisplay(p.nextDueDateIst)}`
                            : 'Pending Udhaar'}
                        </span>
                      </span>
                    )
                  ) : p.payablePaise > 0 ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FFE4E6] text-[#881337] text-[11px] font-bold w-fit">
                      Dena Baaki
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[11px] font-bold w-fit">
                      <UserCheck className="w-3 h-3" />
                      <span>Settled ₹0</span>
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {p.receivablePaise > 0 ? (
                    <>
                      <span
                        className={`font-display text-[20px] font-bold tabular-inr ${
                          isDueToday ? 'text-[#881337]' : 'text-[#0F172A]'
                        }`}
                      >
                        {formatInr(p.receivablePaise)}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleQuickRemind(e, p)}
                        aria-label={`Send WhatsApp reminder to ${p.displayName}`}
                        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-transform ${
                          isDueToday
                            ? 'bg-[#047857] text-white'
                            : 'bg-[#E8EEF7] border border-[#DCE4F0] text-[#047857]'
                        }`}
                      >
                        <MessageCircle className="w-4 h-4" />
                      </button>
                    </>
                  ) : p.payablePaise > 0 ? (
                    <span className="font-display text-[20px] font-bold tabular-inr text-[#881337]">
                      {formatInr(p.payablePaise)}
                    </span>
                  ) : null}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Add Party Bottom Sheet */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-[#080C14]/70 backdrop-blur-xs flex items-end justify-center pt-[calc(env(safe-area-inset-top,0px)+12px)]">
          <form
            onSubmit={handleCreateParty}
            className="w-full max-w-md frosted-alabaster rounded-t-[28px] border-t border-[#DCE4F0] p-4 pb-[max(env(safe-area-inset-bottom,0px),20px)] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-16px)] overflow-y-auto space-y-3 shadow-2xl"
          >
            <div className="w-10 h-1 rounded-full bg-[#CBD5E1] mx-auto" />
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#0F172A]">Nayi Party Jodein</h3>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="w-8 h-8 rounded-full bg-[#E8EEF7] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['CUSTOMER', 'SUPPLIER'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setPartyType(t)}
                  className={`py-2.5 rounded-full text-xs font-bold border cursor-pointer ${
                    partyType === t
                      ? 'bg-[#080C14] border-[#059669] text-[#00F5A0]'
                      : 'bg-white border-[#DCE4F0] text-[#475569]'
                  }`}
                >
                  {t === 'CUSTOMER' ? 'Customer (Lena)' : 'Supplier (Dena)'}
                </button>
              ))}
            </div>

            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Naam (e.g. Raju)"
              className="w-full px-4 py-2.5 rounded-full border border-[#DCE4F0] bg-white text-sm font-semibold outline-none"
            />
            <input
              type="text"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              placeholder="Pehchaan Tag (e.g. Plumber • Indiranagar)"
              className="w-full px-4 py-2.5 rounded-full border border-[#DCE4F0] bg-white text-sm outline-none"
            />
            <div className="relative">
              <Phone className="w-4 h-4 text-[#5C6B80] absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                inputMode="numeric"
                value={phoneDigits}
                onChange={(e) => setPhoneDigits(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10-digit WhatsApp Number (Optional)"
                className="w-full pl-10 pr-4 py-2.5 rounded-full border border-[#DCE4F0] bg-white text-sm tabular-inr outline-none"
              />
            </div>

            {matchedExistingByPhone && (
              <div className="p-3 rounded-[18px] bg-[#D1FAE5] text-xs font-bold text-[#064E3B] flex items-center justify-between gap-2">
                <span>Pehle se saved: {matchedExistingByPhone.fullLabel}</span>
                <button
                  type="button"
                  onClick={() => {
                    setShowAdd(false);
                    onSelectParty(matchedExistingByPhone.id);
                  }}
                  className="px-3 py-1 rounded-full bg-[#047857] text-white"
                >
                  Kholein
                </button>
              </div>
            )}

            <button
              type="submit"
              className="w-full min-h-[50px] rounded-full bg-[#047857] text-white font-bold text-sm shadow-lg cursor-pointer"
            >
              {matchedExistingByPhone ? `${matchedExistingByPhone.fullLabel} Kholein` : 'Party Save Karein'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
