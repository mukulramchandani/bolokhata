import { BellRing, Check, MessageCircle, Wallet, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatIstDueBadge } from '../../shared/date';
import type { ReminderItemDTO, ShopDTO } from '../../shared/types';
import {
  buildReminderMessage,
  buildUpiLink,
  buildWhatsAppUrl,
  formatInr,
} from '../../shared/whatsapp';

interface ReminderSheetProps {
  isOpen: boolean;
  shop: ShopDTO | null;
  reminders: ReminderItemDTO[];
  todayIst: string;
  onClose: () => void;
  onPersistShopUpi: (upiId: string) => Promise<void>;
}

export function ReminderSheet({
  isOpen,
  shop,
  reminders,
  todayIst,
  onClose,
  onPersistShopUpi,
}: ReminderSheetProps) {
  const [upiDraft, setUpiDraft] = useState(shop?.upiId || 'sharmaauto@okicici');
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (shop?.upiId) {
      setUpiDraft(shop.upiId);
    }
  }, [shop?.upiId]);

  const effectiveUpi = upiDraft.trim() || shop?.upiId || 'sharmaauto@okicici';
  const shopName = shop?.name || 'Sharma Auto & Hardware';

  const liveReminders = useMemo(() => {
    return reminders.map((item) => {
      const upiLink = buildUpiLink(
        effectiveUpi,
        shopName,
        item.amount,
        `Udhaar ${item.customerName}`,
      );
      const message = buildReminderMessage({
        shopName,
        upiId: effectiveUpi,
        customerName: item.customerName,
        amount: item.amount,
        items: item.items,
        dueDate: item.dueDate,
        locale: item.detectedLanguage,
        todayIst,
      });
      const whatsappUrl = buildWhatsAppUrl(item.customerPhone, message);
      return {
        ...item,
        upiLink,
        whatsappMessage: message,
        whatsappUrl,
      };
    });
  }, [effectiveUpi, reminders, shopName, todayIst]);

  if (!isOpen) return null;

  const handleSaveUpi = async () => {
    if (!effectiveUpi.includes('@')) return;
    if (effectiveUpi === shop?.upiId) return;
    await onPersistShopUpi(effectiveUpi);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Due Udhaar Reminders"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up flex max-h-[88dvh] w-full max-w-[460px] flex-col rounded-t-3xl border-t border-slate-300 bg-slate-50 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag Handle & Header */}
        <div className="rounded-t-3xl border-b border-slate-200 bg-white px-4 pt-2.5 pb-3.5">
          <div className="mx-auto mb-2.5 h-1.5 w-12 rounded-full bg-slate-300" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-100 text-red-700">
                <BellRing className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Udhaar Reminders ({liveReminders.length})
                </h2>
                <p className="text-xs font-semibold text-slate-500">
                  Polite regional WhatsApp messages with instant UPI pay link
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close reminders drawer"
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Inline Editable Shop UPI ID */}
          <div className="mt-3 rounded-2xl border border-slate-300 bg-slate-50 p-2.5">
            <label className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-slate-700 uppercase">
              <Wallet className="h-3.5 w-3.5 text-orange-600" />
              <span>Shop UPI ID (Live-updates all links)</span>
            </label>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                type="text"
                value={upiDraft}
                onChange={(e) => setUpiDraft(e.target.value)}
                onBlur={handleSaveUpi}
                placeholder="yourshop@okicici"
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm font-bold text-slate-900 focus:border-orange-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveUpi}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-extrabold text-slate-800 hover:bg-slate-100"
              >
                {savedNotice ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" />
                    <span className="text-emerald-700">Saved</span>
                  </>
                ) : (
                  <span>Update</span>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Reminders List */}
        <div className="pb-safe flex-1 space-y-3 overflow-y-auto p-3.5">
          {liveReminders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <p className="text-sm font-bold text-slate-800">
                Sabka hisaab clear hai!
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Abhi koi bhi pending udhaar baki nahi hai.
              </p>
            </div>
          ) : (
            liveReminders.map((item) => {
              const dueBadge = formatIstDueBadge(item.dueDate, todayIst);
              return (
                <div
                  key={item.transactionId}
                  className="rounded-2xl border-[1.5px] border-slate-300 bg-white p-3.5 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">
                        {item.customerName}
                      </h3>
                      <p className="text-xs font-semibold text-slate-500">
                        {item.customerPhone || 'WhatsApp contact picker'}
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-xl font-extrabold text-amber-900 tabular-nums">
                        {formatInr(item.amount)}
                      </div>
                      {dueBadge && (
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                            dueBadge.isOverdueOrDue
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {dueBadge.label}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Preview */}
                  <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs leading-relaxed font-medium text-slate-700">
                    {item.whatsappMessage}
                  </div>

                  <div className="mt-3">
                    <a
                      href={item.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#16A34A] px-4 text-sm font-extrabold text-white shadow-xs transition hover:bg-green-700 active:scale-[0.98]"
                    >
                      <MessageCircle className="h-4 w-4" />
                      <span>Send on WhatsApp</span>
                    </a>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
