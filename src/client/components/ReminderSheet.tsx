import {
  BellRing,
  Check,
  Loader2,
  MessageCircle,
  Phone,
  Wallet,
  X,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { formatIstDueBadge } from '../../shared/date';
import type { ReminderItemDTO, ShopDTO } from '../../shared/types';
import {
  buildReminderMessage,
  buildUpiLink,
  buildWhatsAppUrl,
  formatInr,
  hasValidWhatsAppPhone,
} from '../../shared/whatsapp';

interface ReminderSheetProps {
  isOpen: boolean;
  shop: ShopDTO | null;
  reminders: ReminderItemDTO[];
  todayIst: string;
  onClose: () => void;
  onPersistShopUpi: (upiId: string) => Promise<void>;
  onSaveCustomerPhone: (txId: string, phone: string) => Promise<void>;
}

export function ReminderSheet({
  isOpen,
  shop,
  reminders,
  todayIst,
  onClose,
  onPersistShopUpi,
  onSaveCustomerPhone,
}: ReminderSheetProps) {
  const [upiDraft, setUpiDraft] = useState(shop?.upiId || 'sharmaauto@okicici');
  const [savedNotice, setSavedNotice] = useState(false);
  const [phoneDrafts, setPhoneDrafts] = useState<Record<string, string>>({});
  const [savingTxId, setSavingTxId] = useState<string | null>(null);
  const [phoneErrors, setPhoneErrors] = useState<Record<string, string>>({});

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

  const handlePhoneSubmit = async (e: FormEvent, txId: string) => {
    e.preventDefault();
    const raw = (phoneDrafts[txId] || '').trim();
    if (!hasValidWhatsAppPhone(raw)) {
      setPhoneErrors((prev) => ({
        ...prev,
        [txId]: 'Enter a valid 10-digit mobile number.',
      }));
      return;
    }
    setPhoneErrors((prev) => ({ ...prev, [txId]: '' }));
    setSavingTxId(txId);
    try {
      await onSaveCustomerPhone(txId, raw);
      setPhoneDrafts((prev) => ({ ...prev, [txId]: '' }));
    } catch {
      setPhoneErrors((prev) => ({
        ...prev,
        [txId]: 'Could not save mobile number. Try again.',
      }));
    } finally {
      setSavingTxId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Due Udhaar Reminders"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up flex max-h-[88dvh] w-full max-w-[540px] flex-col rounded-t-3xl border border-slate-300 bg-slate-50 shadow-2xl dark:border-slate-800 dark:bg-slate-950 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag Handle & Header */}
        <div className="rounded-t-3xl border-b border-slate-200 bg-white px-5 pt-3 pb-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 text-red-700 dark:bg-rose-500/15 dark:text-rose-300">
                <BellRing className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  Udhaar Reminders ({liveReminders.length})
                </h2>
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Customers with pending udhaar &amp; UPI reminder link
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close reminders drawer"
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Inline Editable Shop UPI ID */}
          <div className="mt-3.5 rounded-2xl border border-slate-300 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/70">
            <label className="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-slate-700 uppercase dark:text-slate-300">
              <Wallet className="h-4 w-4 text-orange-600 dark:text-orange-400" />
              <span>Your Shop UPI ID (For Payment Link)</span>
            </label>
            <div className="mt-2 flex items-center gap-2">
              <input
                type="text"
                value={upiDraft}
                onChange={(e) => setUpiDraft(e.target.value)}
                onBlur={handleSaveUpi}
                placeholder="yourshop@okicici"
                className="min-h-[46px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-sm font-bold text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handleSaveUpi}
                className="inline-flex min-h-[46px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-4 text-sm font-extrabold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                {savedNotice ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-emerald-700 dark:text-emerald-400">
                      Saved
                    </span>
                  </>
                ) : (
                  <span>Update</span>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Reminders List */}
        <div className="pb-safe flex-1 space-y-3.5 overflow-y-auto p-4">
          {liveReminders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
              <p className="text-base font-bold text-slate-800 dark:text-slate-100">
                Sabka hisaab clear hai!
              </p>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Abhi koi bhi pending udhaar baki nahi hai.
              </p>
            </div>
          ) : (
            liveReminders.map((item) => {
              const dueBadge = formatIstDueBadge(item.dueDate, todayIst);
              const hasPhone =
                hasValidWhatsAppPhone(item.customerPhone) &&
                Boolean(item.whatsappUrl);

              return (
                <div
                  key={item.transactionId}
                  className="rounded-2xl border-[1.5px] border-slate-300 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                        {item.customerName}
                      </h3>
                      <p className="mt-0.5 flex items-center gap-1 text-xs font-bold text-slate-500 dark:text-slate-400 sm:text-sm">
                        <Phone className="h-3.5 w-3.5" />
                        <span>
                          {item.customerPhone || 'No mobile number added'}
                        </span>
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-2xl font-extrabold text-amber-900 tabular-nums dark:text-amber-300">
                        {formatInr(item.amount)}
                      </div>
                      {dueBadge && (
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                            dueBadge.isOverdueOrDue
                              ? 'bg-red-100 text-red-800 dark:bg-rose-500/20 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                          }`}
                        >
                          {dueBadge.label}
                        </span>
                      )}
                    </div>
                  </div>

                  {hasPhone && item.whatsappUrl ? (
                    <>
                      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                        {item.whatsappMessage}
                      </div>

                      <div className="mt-3.5">
                        <a
                          href={item.whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#16A34A] px-4 text-base font-extrabold text-white shadow-xs transition hover:bg-green-700 active:scale-[0.98] dark:bg-emerald-600 dark:hover:bg-emerald-500"
                        >
                          <MessageCircle className="h-5 w-5" />
                          <span>Send WhatsApp Reminder</span>
                        </a>
                      </div>
                    </>
                  ) : (
                    <form
                      onSubmit={(e) => handlePhoneSubmit(e, item.transactionId)}
                      className="mt-3.5 space-y-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60"
                    >
                      <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-300">
                        Add Mobile No. to enable WhatsApp reminder
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="tel"
                          inputMode="numeric"
                          value={phoneDrafts[item.transactionId] ?? ''}
                          onChange={(e) =>
                            setPhoneDrafts((prev) => ({
                              ...prev,
                              [item.transactionId]: e.target.value,
                            }))
                          }
                          placeholder="10-digit WhatsApp no."
                          className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-900 tabular-nums focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                        <button
                          type="submit"
                          disabled={savingTxId === item.transactionId}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
                        >
                          {savingTxId === item.transactionId ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Check className="h-4 w-4" />
                          )}
                          <span>Save</span>
                        </button>
                      </div>
                      {phoneErrors[item.transactionId] && (
                        <p className="text-xs font-bold text-red-700 dark:text-rose-300">
                          {phoneErrors[item.transactionId]}
                        </p>
                      )}
                    </form>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
