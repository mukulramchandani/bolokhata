// src/shared/quickSwitch.ts
import type { OptimisticQuickSwitchDto, OptimisticQuickSwitchOption } from './contracts';
import { formatInr } from './currency';

export function buildPaymentModeQuickSwitch(params: {
  entityType: OptimisticQuickSwitchDto['entityType'];
  entityId: string;
  selectedMode: 'UPI' | 'CASH' | 'UDHAAR';
  includeUdhaar: boolean;
  assumedReason: string;
  extraMismatchTotalPaise?: number | null;
  nowMs?: number;
  windowMs?: number;
}): OptimisticQuickSwitchDto {
  const now = params.nowMs ?? Date.now();
  const options: OptimisticQuickSwitchOption[] = [
    {
      id: 'mode_upi',
      label: 'UPI',
      isSelected: params.selectedMode === 'UPI',
      tone: 'CYAN',
      patchKind: 'PAYMENT_MODE',
      patchValue: 'UPI',
    },
    {
      id: 'mode_cash',
      label: 'Cash',
      isSelected: params.selectedMode === 'CASH',
      tone: 'EMERALD',
      patchKind: 'PAYMENT_MODE',
      patchValue: 'CASH',
    },
  ];

  if (params.includeUdhaar) {
    options.push({
      id: 'mode_udhaar',
      label: 'Udhaar',
      isSelected: params.selectedMode === 'UDHAAR',
      tone: 'AMBER',
      patchKind: 'PAYMENT_MODE',
      patchValue: 'UDHAAR',
    });
  }

  if (params.extraMismatchTotalPaise && params.extraMismatchTotalPaise > 0) {
    options.push({
      id: 'total_handwritten',
      label: `Slip ${formatInr(params.extraMismatchTotalPaise)}`,
      isSelected: false,
      tone: 'AMBER',
      patchKind: 'TOTAL_AMOUNT',
      patchValue: String(params.extraMismatchTotalPaise),
    });
  }

  return {
    entityType: params.entityType,
    entityId: params.entityId,
    assumedReason: params.assumedReason,
    expiresAtMs: now + (params.windowMs ?? 10_000),
    options,
  };
}
