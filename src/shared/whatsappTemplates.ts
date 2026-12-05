// src/shared/whatsappTemplates.ts
// Zero-cost client device handoffs: upi://pay URIs and polite regional WhatsApp templates

import type { SupportedLocale } from './contracts';
import { formatInr, formatQtyMilli } from './currency';
import { formatIstDateDisplay } from './istDate';

export interface BuildUpiUriParams {
  upiVpa: string;
  payeeName: string;
  amountPaise: number;
  note?: string;
}

export function buildUpiUri(params: BuildUpiUriParams): string {
  const query = new URLSearchParams();
  query.set('pa', params.upiVpa.trim());
  query.set('pn', (params.payeeName || 'BoloKhata Shop').trim().slice(0, 50));
  if (params.amountPaise > 0) {
    query.set('am', (params.amountPaise / 100).toFixed(2));
  }
  query.set('cu', 'INR');
  if (params.note) {
    query.set('tn', params.note.trim().slice(0, 60));
  }
  return `upi://pay?${query.toString()}`;
}

export function buildWhatsAppUrl(phoneE164: string | null | undefined, messageBody: string): string {
  const digits = phoneE164 ? phoneE164.replace(/\D/g, '') : '';
  const encoded = encodeURIComponent(messageBody);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export interface BillMessageParams {
  locale: SupportedLocale;
  shopName: string;
  partyName: string | null;
  invoiceNumber: string | null;
  itemsSummary: string;
  totalPaise: number;
  paidPaise: number;
  udhaarBalancePaise: number;
  upiUri?: string;
}

export function buildWhatsAppBillMessage(p: BillMessageParams): string {
  const totalStr = formatInr(p.totalPaise);
  const paidStr = formatInr(p.paidPaise);
  const balStr = formatInr(p.udhaarBalancePaise);
  const party = p.partyName ? `${p.partyName}` : 'Customer';
  const inv = p.invoiceNumber ? ` (${p.invoiceNumber})` : '';
  const items = p.itemsSummary ? `\nItems: ${p.itemsSummary}` : '';
  const payLink = p.upiUri && p.udhaarBalancePaise > 0 ? `\nUPI Pay (${balStr}): ${p.upiUri}` : '';

  switch (p.locale) {
    case 'kn-IN':
      return `ನಮಸ್ಕಾರ ${party} ಅವರೆ,\n*${p.shopName}*${inv} ಬಿಲ್:\nಒಟ್ಟು ಮೊತ್ತ: ${totalStr}${items}\nಪಾವತಿ: ${paidStr} | ಬಾಕಿ ಉಧಾರ್: ${balStr}${payLink}\nಧನ್ಯವಾದಗಳು 🙏`;
    case 'ta-IN':
      return `வணக்கம் ${party},\n*${p.shopName}*${inv} பில் விவரம்:\nமொத்தம்: ${totalStr}${items}\nசெலுத்தியது: ${paidStr} | பாக்கி: ${balStr}${payLink}\nநன்றி 🙏`;
    case 'mr-IN':
      return `नमस्कार ${party},\n*${p.shopName}*${inv} बिल:\nएकूण रक्कम: ${totalStr}${items}\nजमा: ${paidStr} | बाकी उधार: ${balStr}${payLink}\nधन्यवाद 🙏`;
    case 'gu-IN':
      return `નમસ્તે ${party},\n*${p.shopName}*${inv} બિલ:\nકુલ રકમ: ${totalStr}${items}\nજમા: ${paidStr} | બાકી ઉધાર: ${balStr}${payLink}\nઆભાર 🙏`;
    case 'en-IN':
      return `Namaste ${party},\nReceipt from *${p.shopName}*${inv}:\nTotal: ${totalStr}${items}\nPaid: ${paidStr} | Balance Due: ${balStr}${payLink}\nThank you!`;
    case 'hi-IN':
    default:
      return `नमस्ते ${party} जी,\n*${p.shopName}*${inv} का बिल:\nकुल रकम: ${totalStr}${items}\nजमा: ${paidStr} | बाकी उधार: ${balStr}${payLink}\nधन्यवाद 🙏`;
  }
}

export interface UdhaarReminderParams {
  locale: SupportedLocale;
  shopName: string;
  partyName: string;
  receivablePaise: number;
  dueDateIst?: string | null;
  upiUri?: string;
}

export function buildWhatsAppUdhaarReminder(p: UdhaarReminderParams): string {
  const amt = formatInr(p.receivablePaise);
  const dueNote = p.dueDateIst ? ` (${formatIstDateDisplay(p.dueDateIst)})` : '';
  const payLine = p.upiUri ? `\nUPI se turant pay karein: ${p.upiUri}` : '';

  switch (p.locale) {
    case 'kn-IN':
      return `ನಮಸ್ಕಾರ ${p.partyName} ಅವರೆ 🙏\n*${p.shopName}* ನಲ್ಲಿ ನಿಮ್ಮ ${amt} ಉಧಾರ್ ಬಾಕಿ${dueNote} ಇದೆ. ಅನುಕೂಲವಾದಾಗ ಕಳುಹಿಸಿ ಕೊಡಿ.${payLine}\nಧನ್ಯವಾದಗಳು!`;
    case 'ta-IN':
      return `வணக்கம் ${p.partyName} 🙏\n*${p.shopName}* கடையில் உங்கள் ${amt} பாக்கி${dueNote} உள்ளது. வசதியானபோது அனுப்பி வைக்கவும்.${payLine}\nநன்றி!`;
    case 'mr-IN':
      return `नमस्कार ${p.partyName} 🙏\n*${p.shopName}* कडे तुमची ${amt} उधारी बाकी${dueNote} आहे. सवडीनुसार जमा करावी ही विनंती.${payLine}\nधन्यवाद!`;
    case 'gu-IN':
      return `નમસ્તે ${p.partyName} 🙏\n*${p.shopName}* માં તમારી ${amt} ઉધારી બાકી${dueNote} છે. અનુકૂળતાએ જમા કરાવવા વિનંતી.${payLine}\nઆભાર!`;
    case 'en-IN':
      return `Namaste ${p.partyName} 🙏\nGentle reminder from *${p.shopName}*: your balance of ${amt} is pending${dueNote}. Kindly pay at your convenience.${p.upiUri ? `\nPay via UPI: ${p.upiUri}` : ''}\nThank you!`;
    case 'hi-IN':
    default:
      return `नमस्ते ${p.partyName} जी 🙏\n*${p.shopName}* पर आपका ${amt} का हिसाब बाकी${dueNote} है। सुविधा अनुसार पेमेंट कर दें।${payLine}\nधन्यवाद!`;
  }
}

export interface JobReadyMessageParams {
  locale: SupportedLocale;
  shopName: string;
  customerName: string;
  jobCode: string;
  subjectDescription: string;
  items: Array<{ description: string; qtyMilli: number; unitLabel: string; lineTotalPaise: number }>;
  effectiveTotalPaise: number;
  advancePaidPaise: number;
  balanceDuePaise: number;
  upiUri?: string;
}

export function buildWhatsAppJobReadyMessage(p: JobReadyMessageParams): string {
  const totalStr = formatInr(p.effectiveTotalPaise);
  const advStr = formatInr(p.advancePaidPaise);
  const balStr = formatInr(p.balanceDuePaise);
  const lineSummary = p.items
    .map((it) => `• ${it.description} (${formatQtyMilli(it.qtyMilli)} ${it.unitLabel}): ${formatInr(it.lineTotalPaise)}`)
    .join('\n');
  const payLink = p.upiUri && p.balanceDuePaise > 0 ? `\nUPI Balance (${balStr}): ${p.upiUri}` : '';

  switch (p.locale) {
    case 'kn-IN':
      return `ನಮಸ್ಕಾರ ${p.customerName} ಅವರೆ,\n*${p.shopName}* (${p.jobCode}): ನಿಮ್ಮ *${p.subjectDescription}* ರೆಡಿಯಾಗಿದೆ! ✅\n${lineSummary}\nಒಟ್ಟು: ${totalStr} | ಅಡ್ವಾನ್ಸ್: ${advStr}\n*ಬಾಕಿ ಮೊತ್ತ: ${balStr}*${payLink}\nಬಂದು ತೆಗೆದುಕೊಂಡು ಹೋಗಿ 🙏`;
    case 'ta-IN':
      return `வணக்கம் ${p.customerName},\n*${p.shopName}* (${p.jobCode}): உங்கள் *${p.subjectDescription}* தயாராகிவிட்டது! ✅\n${lineSummary}\nமொத்தம்: ${totalStr} | முன்பணம்: ${advStr}\n*மீதி தொகை: ${balStr}*${payLink}\nநன்றி 🙏`;
    case 'mr-IN':
      return `नमस्कार ${p.customerName},\n*${p.shopName}* (${p.jobCode}): तुमचे *${p.subjectDescription}* काम तयार आहे! ✅\n${lineSummary}\nएकूण: ${totalStr} | अॅडव्हान्स: ${advStr}\n*बाकी रक्कम: ${balStr}*${payLink}\nधन्यवाद 🙏`;
    case 'gu-IN':
      return `નમસ્તે ${p.customerName},\n*${p.shopName}* (${p.jobCode}): તમારું *${p.subjectDescription}* તૈયાર છે! ✅\n${lineSummary}\nકુલ: ${totalStr} | એડવાન્સ: ${advStr}\n*બાકી રકમ: ${balStr}*${payLink}\nઆભાર 🙏`;
    case 'en-IN':
      return `Namaste ${p.customerName},\nYour *${p.subjectDescription}* (${p.jobCode}) is READY at *${p.shopName}*! ✅\n${lineSummary}\nTotal: ${totalStr} | Advance: ${advStr}\n*Balance Due: ${balStr}*${payLink}\nPlease pick it up at your convenience.`;
    case 'hi-IN':
    default:
      return `नमस्ते ${p.customerName} जी,\n*${p.shopName}* (${p.jobCode}): आपका *${p.subjectDescription}* काम रेडी हो गया है! ✅\n${lineSummary}\nकुल: ${totalStr} | एडवांस जमा: ${advStr}\n*बाकी पेमेंट: ${balStr}*${payLink}\nकृपया पिकअप कर लें 🙏`;
  }
}

export interface SupplierReorderMessageParams {
  locale: SupportedLocale;
  shopName: string;
  supplierName: string;
  items: Array<{
    canonicalName: string;
    orderQtyMilli: number;
    unitLabel: string;
  }>;
}

export function buildSupplierReorderWhatsappMessage(p: SupplierReorderMessageParams): string {
  const lines = p.items
    .map((it) => `• ${it.canonicalName}: ${formatQtyMilli(it.orderQtyMilli)} ${it.unitLabel}`)
    .join('\n');

  switch (p.locale) {
    case 'kn-IN':
      return `ನಮಸ್ಕಾರ ${p.supplierName} ಅವರೆ 🙏\n*${p.shopName}* ನಿಂದ ಹೊಸ ಸ್ಟಾಕ್ ಆರ್ಡರ್:\n${lines}\nದಯವಿಟ್ಟು ಲಭ್ಯತೆ ಮತ್ತು ರೇಟ್ ತಿಳಿಸಿ. ಧನ್ಯವಾದಗಳು!`;
    case 'ta-IN':
      return `வணக்கம் ${p.supplierName} 🙏\n*${p.shopName}* கடையின் புதிய ஆர்டர்:\n${lines}\nதயவுசெய்து இருப்பு மற்றும் விலை விவரம் அனுப்பவும். நன்றி!`;
    case 'mr-IN':
      return `नमस्कार ${p.supplierName} 🙏\n*${p.shopName}* कडून नवीन स्टॉक ऑर्डर:\n${lines}\nकृपया माल व रेट कळवावे ही विनंती. धन्यवाद!`;
    case 'gu-IN':
      return `નમસ્તે ${p.supplierName} 🙏\n*${p.shopName}* તરફથી નવો સ્ટોક ઓર્ડર:\n${lines}\nકૃપા કરીને ઉપલબ્ધતા અને ભાવ જણાવશો. આભાર!`;
    case 'en-IN':
      return `Namaste ${p.supplierName} 🙏\nStock reorder from *${p.shopName}*:\n${lines}\nPlease confirm availability and rate. Thank you!`;
    case 'hi-IN':
    default:
      return `नमस्ते ${p.supplierName} जी 🙏\n*${p.shopName}* से नया माल ऑर्डर करना है:\n${lines}\nकृपया स्टॉक और रेट कन्फर्म कर दें। धन्यवाद!`;
  }
}
