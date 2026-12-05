// src/shared/munimBriefing.ts
// Deterministic 20-second "Munim-AI" Evening Galla Audio Briefing Generator

import type { GallaSummaryDto, JobCardDto, SupportedLocale } from './contracts';
import { formatInr } from './currency';

export interface MunimBriefingInput {
  locale: SupportedLocale;
  shopName: string;
  galla: GallaSummaryDto | null;
  billCount: number;
  expenseCount: number;
  totalReceivablePaise: number;
  openJobCards: JobCardDto[];
  lowStockCount: number;
}

export function buildMunimAiBriefingText(input: MunimBriefingInput): string {
  const { locale, shopName, galla, billCount, totalReceivablePaise, openJobCards, lowStockCount } = input;
  const cashSales = galla?.cashSalesInPaise ?? 0;
  const upiIn = galla?.upiTotalInPaise ?? 0;
  const newUdhaar = galla?.newUdhaarGivenPaise ?? 0;
  const expectedCash = galla?.expectedClosingCashPaise ?? 0;
  const totalSales = cashSales + upiIn + newUdhaar;
  const readyJobs = openJobCards.filter((j) => j.status === 'READY').length;

  const salesStr = formatInr(totalSales);
  const upiStr = formatInr(upiIn);
  const expectedStr = formatInr(expectedCash);
  const udhaarStr = formatInr(totalReceivablePaise);

  const varianceNote =
    galla && galla.actualCountedCashPaise !== null && galla.variancePaise !== null
      ? galla.variancePaise === 0
        ? locale === 'en-IN'
          ? 'Your cash drawer is 100% matched.'
          : 'Galla bilkul match hai.'
        : galla.variancePaise < 0
          ? locale === 'en-IN'
            ? `Cash is short by ${formatInr(Math.abs(galla.variancePaise))}.`
            : `Galla mein ${formatInr(Math.abs(galla.variancePaise))} kam hai.`
          : locale === 'en-IN'
            ? `Cash is excess by ${formatInr(galla.variancePaise)}.`
            : `Galla mein ${formatInr(galla.variancePaise)} zyada hai.`
      : '';

  const alertPart =
    readyJobs > 0
      ? locale === 'en-IN'
        ? `${readyJobs} jobs are ready for pickup.`
        : `${readyJobs} kaam pickup ke liye ready hain.`
      : lowStockCount > 0
        ? locale === 'en-IN'
          ? `${lowStockCount} items are running low on stock.`
          : `${lowStockCount} maal kam bacha hai.`
        : '';

  switch (locale) {
    case 'en-IN':
      return `Namaste from ${shopName} Munim AI. Today you closed ${billCount} bills totaling ${salesStr}, including ${upiStr} via UPI. Expected cash in drawer is ${expectedStr}. Total market udhaar pending is ${udhaarStr}. ${varianceNote} ${alertPart}`.trim();
    case 'kn-IN':
      return `${shopName} ಮುನಿಮ್ AI ವರದಿ. ಇಂದು ${billCount} ಬಿಲ್‌ಗಳಿಂದ ಒಟ್ಟು ${salesStr} ವ್ಯಾಪಾರ, UPI ${upiStr}. ಗಲ್ಲಾದಲ್ಲಿ ${expectedStr} ಕ್ಯಾಶ್ ಇರಬೇಕು. ಒಟ್ಟು ಬಾಕಿ ಉಧಾರ್ ${udhaarStr}. ${varianceNote}`.trim();
    case 'ta-IN':
      return `${shopName} முனிம் AI சுருக்கம். இன்று ${billCount} பில்களில் மொத்தம் ${salesStr} விற்பனை, UPI ${upiStr}. கல்லாவில் ${expectedStr} இருக்க வேண்டும். மொத்த பாக்கி ${udhaarStr}. ${varianceNote}`.trim();
    case 'mr-IN':
      return `${shopName} मुनीम AI हिशोब. आज ${billCount} बिलांतून एकूण ${salesStr} विक्री, UPI ${upiStr}. गल्ल्यात ${expectedStr} रोख असावेत. एकूण येणे उधार ${udhaarStr}. ${varianceNote}`.trim();
    case 'gu-IN':
      return `${shopName} મુનીમ AI હિસાબ. આજે ${billCount} બિલમાં કુલ ${salesStr} વેચાણ, UPI ${upiStr}. ગલ્લામાં ${expectedStr} કેશ હોવા જોઈએ. કુલ લેણું ઉધાર ${udhaarStr}. ${varianceNote}`.trim();
    case 'hi-IN':
    default:
      return `Namaste! ${shopName} ka aaj ka hisaab: ${billCount} bills mein kul ${salesStr} bikri hui, jisme ${upiStr} UPI se aaya. Galla mein ${expectedStr} cash hona chahiye. Bazaar mein kul ${udhaarStr} udhaar baaki hai. ${varianceNote} ${alertPart}`.trim();
  }
}
