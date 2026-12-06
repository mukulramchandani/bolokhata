// src/client/state/quickSwitchActions.ts
import type {
  BootstrapDto,
  ExpenseDto,
  OptimisticQuickSwitchOption,
  TransactionCardDto,
} from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { Earcons } from '../adapters/media/earconsAndHaptics';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap } from './appStore';

export function performQuickSwitchAction(
  entityId: string,
  option: OptimisticQuickSwitchOption,
  hydrateDexie: (data: BootstrapDto) => Promise<void>
): void {
  const win = appStore.getState().quickSwitchWindowsByEntityId[entityId];
  const isExpense =
    win?.entityType === 'EXPENSE' ||
    appStore.getState().todayExpenses.some((e) => e.id === entityId);

  const snapshot = appStore.optimisticApplyQuickSwitchChoice(entityId, option);
  if (!snapshot) return;

  Earcons.committed();
  const activityId = `quick-switch:${entityId}:${option.id}`;

  if (isExpense && option.patchKind === 'PAYMENT_MODE') {
    const nextMode: 'CASH' | 'UPI' = option.patchValue === 'CASH' ? 'CASH' : 'UPI';
    appStore.beginLiveActivity(activityId, `Kharcha ${nextMode} pe shift ho raha hai...`);
    void apiFetchJson<ExpenseDto>(`/api/expenses/${encodeURIComponent(entityId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentMode: nextMode }),
    })
      .then(() => {
        appStore.finishLiveActivity(activityId, 'EMERALD', `Kharcha ${nextMode} update hua!`);
        void fetchAndHydrateBootstrap(hydrateDexie).catch(() => undefined);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snapshot);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Mode switch failed'
        );
      });
    return;
  }

  const tx = appStore.getState().todayTransactions.find((t) => t.id === entityId);
  if (!tx) return;

  let body: Record<string, unknown>;
  let successText: string;

  if (option.patchKind === 'PAYMENT_MODE') {
    const mode = option.patchValue as 'CASH' | 'UPI' | 'UDHAAR';
    body = {
      paymentLegs: [{ paymentMode: mode, amountPaise: tx.totalAmountPaise }],
    };
    successText = `Payment ${mode} par update hua (${formatInr(tx.totalAmountPaise)})`;
  } else {
    const nextTotalPaise = Math.max(100, tx.totalAmountPaise);
    body = {
      totalAmountPaise: nextTotalPaise,
    };
    successText = `Bill total ${formatInr(nextTotalPaise)} par update hua!`;
  }

  appStore.beginLiveActivity(activityId, `${option.label} par update ho raha hai...`);
  void apiFetchJson<TransactionCardDto>(`/api/transactions/${encodeURIComponent(entityId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
    .then((res) => {
      appStore.optimisticUpsertTransaction(res.data);
      appStore.finishLiveActivity(activityId, 'EMERALD', successText);
      void fetchAndHydrateBootstrap(hydrateDexie).catch(() => undefined);
    })
    .catch((err) => {
      appStore.restoreOptimisticSnapshot(snapshot);
      appStore.finishLiveActivity(
        activityId,
        'CRIMSON',
        err instanceof Error ? err.message : 'Update nahi ho paya — purana state wapas rakha gaya'
      );
    });
}
