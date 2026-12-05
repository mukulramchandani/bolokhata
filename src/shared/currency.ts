// src/shared/currency.ts
// Integer paise formatting, deterministic half-even rounding & GST split math

export type GstRateBps = 0 | 500 | 1200 | 1800 | 2800;
export type SupplyType = 'INTRA_STATE' | 'INTER_STATE';

export function rupeesToPaise(inr: number): number {
  if (!Number.isFinite(inr)) return 0;
  return Math.round(inr * 100);
}

export function paiseToRupees(paise: number): number {
  return paise / 100;
}

export function formatInr(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const absPaise = Math.abs(Math.round(paise));
  const hasPaise = absPaise % 100 !== 0;
  const rupees = absPaise / 100;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: hasPaise ? 2 : 0,
  }).format(rupees);
  return `${sign}₹${formatted}`;
}

export function formatInrSigned(paise: number): string {
  if (paise > 0) return `+${formatInr(paise)}`;
  return formatInr(paise);
}

export function formatQtyMilli(qtyMilli: number): string {
  const val = qtyMilli / 1000;
  if (Number.isInteger(val)) return String(val);
  return Number(val.toFixed(3)).toString();
}

export function computeLineTotalPaise(qtyMilli: number, unitPricePaise: number): number {
  return Math.round((qtyMilli * unitPricePaise) / 1000);
}

/**
 * Deterministic IEEE-754 Banker's rounding (round half to even).
 */
export function roundHalfEven(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  const floor = Math.floor(abs);
  const frac = abs - floor;
  const eps = 1e-9;

  if (Math.abs(frac - 0.5) <= eps) {
    return sign * (floor % 2 === 0 ? floor : floor + 1);
  }
  return sign * Math.round(abs);
}

export interface GstSplitResult {
  totalTaxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
}

export function computeHalfEvenGstSplit(
  taxablePaise: number,
  gstRateBps: GstRateBps,
  supplyType: SupplyType
): GstSplitResult {
  if (gstRateBps === 0 || taxablePaise <= 0) {
    return { totalTaxPaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0 };
  }
  const totalTaxPaise = roundHalfEven((taxablePaise * gstRateBps) / 10000);
  if (supplyType === 'INTER_STATE') {
    return {
      totalTaxPaise,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: totalTaxPaise,
    };
  }
  const cgstPaise = roundHalfEven(totalTaxPaise / 2);
  const sgstPaise = totalTaxPaise - cgstPaise;
  return {
    totalTaxPaise,
    cgstPaise,
    sgstPaise,
    igstPaise: 0,
  };
}
