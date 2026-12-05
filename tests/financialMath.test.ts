// tests/financialMath.test.ts
import { describe, expect, it } from 'vitest';
import {
  computeHalfEvenGstSplit,
  computeLineTotalPaise,
  formatInr,
  formatInrSigned,
  roundHalfEven,
  rupeesToPaise,
} from '../src/shared/currency';
import {
  addDaysIst,
  getCurrentIstDate,
  resolveGallaEffectiveDateIst,
  resolveRelativeIstDate,
  toIstDateString,
} from '../src/shared/istDate';
import { generateUlid, isValidUlid } from '../src/shared/ulid';
import {
  buildUpiUri,
  buildWhatsAppBillMessage,
  buildWhatsAppJobReadyMessage,
  buildWhatsAppUdhaarReminder,
} from '../src/shared/whatsappTemplates';
import type { SupportedLocale } from '../src/shared/contracts';

describe('Integer Paise Currency & Half-Even GST Math', () => {
  it('formats whole rupee and fractional paise amounts cleanly in en-IN', () => {
    expect(formatInr(45000)).toBe('₹450');
    expect(formatInr(45050)).toBe('₹450.50');
    expect(formatInr(1145000)).toBe('₹11,450');
    expect(formatInrSigned(-40000)).toBe('-₹400');
    expect(formatInrSigned(2000)).toBe('+₹20');
  });

  it('computes exact fractional line totals in integer math without float drift', () => {
    // 0.25 kg * ₹150 = ₹37.50 = 3750 paise
    expect(computeLineTotalPaise(250, rupeesToPaise(150))).toBe(3750);
    // 1.25 ltr * ₹64 = ₹80 = 8000 paise
    expect(computeLineTotalPaise(1250, 6400)).toBe(8000);
  });

  it('splits intra-state CGST + SGST via half-even rounding with zero single-paisa drift', () => {
    expect(roundHalfEven(2.5)).toBe(2);
    expect(roundHalfEven(3.5)).toBe(4);

    // 5% GST on ₹125 (12500 paise) = 625 paise -> 312 + 313 = 625
    const intra = computeHalfEvenGstSplit(12500, 500, 'INTRA_STATE');
    expect(intra.totalTaxPaise).toBe(625);
    expect(intra.cgstPaise + intra.sgstPaise).toBe(625);
    expect(intra.igstPaise).toBe(0);

    // Inter-state 18% GST on ₹1000
    const inter = computeHalfEvenGstSplit(100000, 1800, 'INTER_STATE');
    expect(inter.cgstPaise).toBe(0);
    expect(inter.sgstPaise).toBe(0);
    expect(inter.igstPaise).toBe(18000);
  });
});

describe('IST Business Date & Late-Night Galla Carryover Math', () => {
  it('computes IST business date across UTC midnight boundaries', () => {
    // 2026-12-05T19:00:00Z = 2026-12-06 00:30 AM IST!
    const utcMs = Date.parse('2026-12-05T19:00:00Z');
    expect(toIstDateString(utcMs)).toBe('2026-12-06');
    expect(getCurrentIstDate(utcMs)).toBe('2026-12-06');
  });

  it('resolves relative Hindi & regional due dates accurately', () => {
    // 2026-12-05 is Saturday
    expect(resolveRelativeIstDate('kal', '2026-12-05')).toBe('2026-12-06');
    expect(resolveRelativeIstDate('parso', '2026-12-05')).toBe('2026-12-07');
    expect(resolveRelativeIstDate('Monday', '2026-12-05')).toBe('2026-12-07');
    expect(resolveRelativeIstDate('Somwar', '2026-12-05')).toBe('2026-12-07');
    expect(addDaysIst('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('carries over open Galla date between 00:00 and 03:59 AM IST when today has zero sales', () => {
    // 2026-12-05T18:45:00Z = 2026-12-06 00:15 AM IST
    const afterMidnightIstMs = Date.parse('2026-12-05T18:45:00Z');
    const carryover = resolveGallaEffectiveDateIst(afterMidnightIstMs, 'OPEN', 0);
    expect(carryover).toEqual({ effectiveDateIst: '2026-12-05', isLateNightCarryover: true });

    const normal = resolveGallaEffectiveDateIst(afterMidnightIstMs, 'MATCHED', 0);
    expect(normal).toEqual({ effectiveDateIst: '2026-12-06', isLateNightCarryover: false });
  });
});

describe('Monotonic ULID & Regional WhatsApp / UPI Templates', () => {
  it('generates valid strictly monotonic 26-char Crockford ULIDs', () => {
    const fixedTime = 1764900000000;
    const ids = Array.from({ length: 20 }, () => generateUlid(fixedTime));
    for (let i = 0; i < ids.length; i++) {
      expect(isValidUlid(ids[i]!)).toBe(true);
      if (i > 0) expect(ids[i]! > ids[i - 1]!).toBe(true);
    }
  });

  it('builds valid amount-locked UPI URIs and polite WhatsApp messages across all 6 locales', () => {
    const upiUri = buildUpiUri({
      upiVpa: 'rameshbike@ybl',
      payeeName: 'Ramesh Bike Point',
      amountPaise: 133000,
      note: 'JC-104 Activa',
    });
    expect(upiUri).toContain('upi://pay?');
    expect(upiUri).toContain('pa=rameshbike%40ybl');
    expect(upiUri).toContain('am=1330.00');
    expect(upiUri).toContain('cu=INR');

    const locales: SupportedLocale[] = ['hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'gu-IN'];
    for (const locale of locales) {
      const bill = buildWhatsAppBillMessage({
        locale,
        shopName: 'Ramesh Bike Point',
        partyName: 'Karthik',
        invoiceNumber: 'BK-2026-0001',
        itemsSummary: '1x Clutch Wire',
        totalPaise: 45000,
        paidPaise: 20000,
        udhaarBalancePaise: 25000,
        upiUri,
      });
      expect(bill).toContain('Ramesh Bike Point');
      expect(bill).toContain('₹450');

      const rem = buildWhatsAppUdhaarReminder({
        locale,
        shopName: 'Ramesh Bike Point',
        partyName: 'Karthik',
        receivablePaise: 25000,
        dueDateIst: '2026-12-07',
        upiUri,
      });
      expect(rem).toContain('₹250');

      const jobReady = buildWhatsAppJobReadyMessage({
        locale,
        shopName: 'Ramesh Bike Point',
        customerName: 'Karthik',
        jobCode: 'JC-104',
        subjectDescription: 'Activa KA-01',
        items: [{ description: 'Clutch Wire + Service', qtyMilli: 1000, unitLabel: 'service', lineTotalPaise: 163000 }],
        effectiveTotalPaise: 163000,
        advancePaidPaise: 30000,
        balanceDuePaise: 133000,
        upiUri,
      });
      expect(jobReady).toContain('₹1,330');
    }
  });
});
