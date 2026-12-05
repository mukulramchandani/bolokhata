// src/client/components/khata/KhataListScreen.tsx
import React, { useState } from 'react';
import { Search, Plus, UserCheck, Clock, X, Phone } from 'lucide-react';
import type { PartySummaryDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate, formatIstDateDisplay } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';

interface Props {
  onSelectParty: (partyId: string) => void;
  selectedPartyId?: string | null;
}

export const KhataListScreen: React.FC<Props> = ({ onSelectParty, selectedPartyId }) => {
  const { localStore } = usePlatform();
  const { parties } = useAppState();
  const [filter, setFilter] = useState<'ALL' | 'LENA' | 'DENA' | 'DUE_TODAY'>('ALL');
  const [query, setQuery] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [tag, setTag] = useState('');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [partyType, setPartyType] = useState<'CUSTOMER' | 'SUPPLIER'>('CUSTOMER');

  const todayIst = getCurrentIstDate();
  const filtered = parties.filter((p) => {
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      if (!p.fullLabel.toLowerCase().includes(q) && !(p.phoneE164 ?? '').includes(q)) {
        return false;
      }
    }
    if (filter === 'LENA') return p.receivablePaise > 0;
    if (filter === 'DENA') return p.payablePaise > 0;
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
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#3D474D] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Naam ya tag khojein (e.g. Raju Plumber)"
            className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-[#C9C4B8] text-sm font-medium"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="min-h-[42px] px-3 rounded-xl bg-[#0A5C36] text-white font-bold text-xs flex items-center gap-1 shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add</span>
        </button>
      </div>

      {/* Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {(
          [
            ['ALL', 'Sab'],
            ['LENA', 'Lena (Udhaar)'],
            ['DENA', 'Dena (Supplier)'],
            ['DUE_TODAY', 'Due Today'],
          ] as const
        ).map(([code, label]) => (
          <button
            key={code}
            type="button"
            onClick={() => setFilter(code)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
              filter === code
                ? 'bg-[#0A5C36] text-white border-[#0A5C36]'
                : 'bg-white text-[#3D474D] border-[#C9C4B8]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-[14px] p-6 shadow-card text-center text-sm text-[#3D474D]">
          Koi party nahi mili. Voice se bill bolein ya + Add tap karein.
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((p) => {
            const isSelectedDesktop = selectedPartyId === p.id;
            return (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectParty(p.id)}
              className={`w-full bg-white rounded-[14px] p-3.5 shadow-card text-left flex items-center justify-between gap-2 active:scale-[0.99] transition-colors cursor-pointer ${
                isSelectedDesktop
                  ? 'lg:ring-2 lg:ring-[#066E43] lg:bg-[#E3F7ED]/35'
                  : 'hover:bg-[#FAF9F5]'
              }`}
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-bold text-base text-[#111618]">{p.displayName}</span>
                  {p.disambiguatorTag && (
                    <span className="px-2 py-0.5 rounded-md bg-[#EFECE4] text-[#3D474D] text-xs font-bold">
                      {p.disambiguatorTag}
                    </span>
                  )}
                </div>
                <div className="text-xs text-[#3D474D] flex items-center gap-2">
                  <span>{p.phoneE164 ?? p.partyType}</span>
                  {p.nextDueDateIst && p.receivablePaise > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-[#7A3700] font-semibold">
                      <Clock className="w-3 h-3" />
                      Due {formatIstDateDisplay(p.nextDueDateIst)}
                    </span>
                  )}
                </div>
              </div>

              <div className="text-right shrink-0">
                {p.receivablePaise > 0 ? (
                  <div>
                    <div className="text-lg font-extrabold tabular-inr text-[#7A3700]">
                      {formatInr(p.receivablePaise)}
                    </div>
                    <div className="text-[10px] font-bold uppercase text-[#7A3700]">Lena</div>
                  </div>
                ) : p.payablePaise > 0 ? (
                  <div>
                    <div className="text-lg font-extrabold tabular-inr text-[#B91C1C]">
                      {formatInr(p.payablePaise)}
                    </div>
                    <div className="text-[10px] font-bold uppercase text-[#B91C1C]">Dena</div>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E3F7ED] text-[#044B2D] text-xs font-bold">
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </span>
                )}
              </div>
            </button>
            );
          })}
        </div>
      )}

      {showAdd && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end md:items-center justify-center md:p-6">
          <form
            onSubmit={handleCreateParty}
            className="w-full max-w-md md:max-w-lg bg-white rounded-t-2xl md:rounded-2xl md:shadow-2xl p-4 md:p-6 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Nayi Party Jodein</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['CUSTOMER', 'SUPPLIER'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setPartyType(t)}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    partyType === t
                      ? 'bg-[#E3F7ED] border-[#066E43] text-[#044B2D]'
                      : 'border-[#C9C4B8]'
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
              className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm font-semibold"
            />
            <input
              type="text"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              placeholder="Pehchaan Tag (e.g. Plumber / Indiranagar)"
              className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm"
            />
            <div className="relative">
              <Phone className="w-4 h-4 text-[#3D474D] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                inputMode="numeric"
                value={phoneDigits}
                onChange={(e) => setPhoneDigits(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10-digit WhatsApp Number (Optional)"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[#C9C4B8] text-sm tabular-inr"
              />
            </div>
            {matchedExistingByPhone && (
              <div className="p-2.5 rounded-xl bg-[#E3F7ED] border border-[#066E43]/30 text-xs font-bold text-[#044B2D] flex items-center justify-between gap-2">
                <span>Pehle se saved: {matchedExistingByPhone.fullLabel}</span>
                <button
                  type="button"
                  onClick={() => {
                    setShowAdd(false);
                    onSelectParty(matchedExistingByPhone.id);
                  }}
                  className="px-2 py-1 rounded-lg bg-[#0A5C36] text-white"
                >
                  Kholein
                </button>
              </div>
            )}
            <button
              type="submit"
              className="w-full min-h-[48px] rounded-xl bg-[#0A5C36] text-white font-bold text-base"
            >
              {matchedExistingByPhone ? `${matchedExistingByPhone.fullLabel} Kholein` : 'Party Save Karein'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
