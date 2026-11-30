import { formatShortIsoDate, getTodayIstIso } from './date';
import type { LineItem, SupportedLocale, TransactionType } from './types';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 0,
});

export function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `₹${inrFormatter.format(safe)}`;
}

export function buildUpiLink(
  upiId: string,
  shopName: string,
  amount: number,
  note: string,
): string {
  const cleanUpi = upiId.trim() || 'sharmaauto@okicici';
  const cleanShop = shopName.trim() || 'BoloKhata Shop';
  const safeAmount = Math.max(1, Math.round(amount));
  const cleanNote = note.trim() || 'Shop Payment';
  return (
    `upi://pay?pa=${encodeURIComponent(cleanUpi)}` +
    `&pn=${encodeURIComponent(cleanShop)}` +
    `&am=${safeAmount}&cu=INR` +
    `&tn=${encodeURIComponent(cleanNote)}`
  );
}

export function hasValidWhatsAppPhone(phone?: string | null): boolean {
  if (!phone) return false;
  return phone.replace(/\D/g, '').length >= 8;
}

export function buildWhatsAppUrl(
  phone: string | null | undefined,
  message: string,
): string | null {
  if (!hasValidWhatsAppPhone(phone)) {
    return null;
  }
  const encodedMsg = encodeURIComponent(message || '');
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length === 10) {
    return `https://wa.me/91${digits}?text=${encodedMsg}`;
  }
  if (digits.length >= 11 && digits.startsWith('91')) {
    return `https://wa.me/${digits}?text=${encodedMsg}`;
  }
  return `https://wa.me/${digits}?text=${encodedMsg}`;
}

export function formatItemsCompact(items: LineItem[]): string {
  if (!items || items.length === 0) return '';
  return items
    .filter((it) => it && typeof it.name === 'string' && it.name.trim().length > 0)
    .map((it) => (it.qty && it.qty > 0 ? `${it.qty}x ${it.name.trim()}` : it.name.trim()))
    .join(', ');
}

export interface BillMessageParams {
  shopName: string;
  upiId: string;
  customerName: string;
  type: TransactionType;
  totalAmount: number;
  items: LineItem[];
  dueDate: string | null;
  locale: SupportedLocale;
}

export function buildFallbackBillMessage(params: BillMessageParams): string {
  const {
    shopName,
    upiId,
    customerName,
    type,
    totalAmount,
    items,
    dueDate,
    locale,
  } = params;

  const amountStr = formatInr(totalAmount);
  const itemsStr = formatItemsCompact(items);
  const itemsSegment = itemsStr ? ` (${itemsStr})` : '';
  const upiLink = buildUpiLink(
    upiId,
    shopName,
    totalAmount,
    `${type === 'UDHAAR_GIVEN' ? 'Udhaar' : 'Bill'} ${customerName}`,
  );
  const dueSegment = dueDate ? ` (Due: ${formatShortIsoDate(dueDate)})` : '';

  if (type === 'UDHAAR_GIVEN') {
    switch (locale) {
      case 'kn-IN':
        return `Namaskara ${customerName} avare, ${shopName} nalli nimma ${amountStr} udhaar${itemsSegment}${dueSegment} record aagide. UPI pay maadalu: ${upiLink} — Dhanyavaadagalu!`;
      case 'ta-IN':
        return `Vanakkam ${customerName}, ${shopName} kadaiyil ungal ${amountStr} udhaar${itemsSegment}${dueSegment} pathivu seiyappattullathu. UPI payment link: ${upiLink} — Nandri!`;
      case 'mr-IN':
        return `Namaskar ${customerName}, ${shopName} madhe tumchi ${amountStr} udhaar nond${itemsSegment}${dueSegment} zali aahe. UPI payment sathi: ${upiLink} — Dhanyavaad!`;
      case 'en-IN':
        return `Hello ${customerName}, your credit entry of ${amountStr}${itemsSegment}${dueSegment} at ${shopName} has been noted. Pay easily via UPI: ${upiLink} — Thank you!`;
      case 'hi-IN':
      default:
        return `Namaste ${customerName}, ${shopName} par aapka ${amountStr} ka udhaar${itemsSegment}${dueSegment} likh diya gaya hai. UPI se pay karein: ${upiLink} — Dhanyavaad!`;
    }
  }

  if (type === 'UDHAAR_SETTLED') {
    switch (locale) {
      case 'kn-IN':
        return `Namaskara ${customerName} avare, ${shopName} nalli ${amountStr} udhaar jama aagide. Dhanyavaadagalu!`;
      case 'ta-IN':
        return `Vanakkam ${customerName}, ${shopName} udhaar ${amountStr} seluththappattathu. Nandri!`;
      case 'mr-IN':
        return `Namaskar ${customerName}, ${shopName} madhe ${amountStr} udhaar jama zale aahe. Dhanyavaad!`;
      case 'en-IN':
        return `Hello ${customerName}, thank you for settling ${amountStr} at ${shopName}. Payment received!`;
      case 'hi-IN':
      default:
        return `Namaste ${customerName}, ${shopName} mein aapka ${amountStr} udhaar jama ho gaya hai. Dhanyavaad!`;
    }
  }

  const modeLabel = type === 'SALE_UPI' ? 'UPI' : 'Cash';
  switch (locale) {
    case 'kn-IN':
      return `Namaskara ${customerName} avare, ${shopName} bill: ${amountStr}${itemsSegment} (${modeLabel} paid). Dhanyavaadagalu!`;
    case 'ta-IN':
      return `Vanakkam ${customerName}, ${shopName} bill: ${amountStr}${itemsSegment} (${modeLabel} paid). Nandri!`;
    case 'mr-IN':
      return `Namaskar ${customerName}, ${shopName} bill: ${amountStr}${itemsSegment} (${modeLabel} prapt). Dhanyavaad!`;
    case 'en-IN':
      return `Hello ${customerName}, ${shopName} receipt: ${amountStr}${itemsSegment} paid via ${modeLabel}. Thank you!`;
    case 'hi-IN':
    default:
      return `Namaste ${customerName}, ${shopName} bill: ${amountStr}${itemsSegment} (${modeLabel} mila). Dhanyavaad!`;
  }
}

export interface ReminderMessageParams {
  shopName: string;
  upiId: string;
  customerName: string;
  amount: number;
  items: LineItem[];
  dueDate: string | null;
  locale: SupportedLocale;
  todayIst?: string;
}

export function buildReminderMessage(params: ReminderMessageParams): string {
  const {
    shopName,
    upiId,
    customerName,
    amount,
    items,
    dueDate,
    locale,
    todayIst = getTodayIstIso(),
  } = params;

  const amountStr = formatInr(amount);
  const itemsStr = formatItemsCompact(items);
  const itemsPart = itemsStr ? ` (${itemsStr})` : '';
  const upiLink = buildUpiLink(upiId, shopName, amount, `Udhaar ${customerName}`);
  const isDueOrOverdue = Boolean(dueDate && dueDate <= todayIst);

  switch (locale) {
    case 'kn-IN':
      return `Namaskara ${customerName} avare, ${shopName} nalli nimma ${amountStr} baaki${itemsPart} ${isDueOrOverdue ? 'ivattu due ide' : 'pending ide'}. Dayavittu anukoolavaadaga UPI moolaka pay maadi: ${upiLink} — Dhanyavaadagalu!`;
    case 'ta-IN':
      return `Vanakkam ${customerName}, ${shopName} kadaiyil ungal ${amountStr} baaki${itemsPart} ${isDueOrOverdue ? 'indru due aagirukku' : 'pending irukku'}. Thayavu seidhu UPI vazhiyaga anuppungal: ${upiLink} — Nandri!`;
    case 'mr-IN':
      return `Namaskar ${customerName}, ${shopName} yethil tumchi ${amountStr} baki${itemsPart} ${isDueOrOverdue ? 'aaj due aahe' : 'pending aahe'}. Krupaya UPI ne payment karave: ${upiLink} — Dhanyavaad!`;
    case 'en-IN':
      return `Hello ${customerName}, gentle reminder from ${shopName}: ${amountStr}${itemsPart} is ${isDueOrOverdue ? 'due today' : 'pending'}. Pay easily via UPI: ${upiLink} — Thank you!`;
    case 'hi-IN':
    default:
      return `Namaste ${customerName}, ${shopName} par aapka ${amountStr} ka udhaar${itemsPart} ${isDueOrOverdue ? 'aaj due hai' : 'pending hai'}. Kripya suvidha anusar UPI se payment karein: ${upiLink} — Dhanyavaad!`;
  }
}
