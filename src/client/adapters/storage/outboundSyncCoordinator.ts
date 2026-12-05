// src/client/adapters/storage/outboundSyncCoordinator.ts
// Lock-guarded strict FIFO outbound queue uploader with exponential backoff & idempotency deduplication

import type { ApiSuccessEnvelope, VoiceTurnResponseDto } from '@shared/contracts';
import type { ILocalStore } from '../interfaces';
import type { OutboundQueueRecord } from './dexieSchema';

export interface SyncCoordinatorEvents {
  onQueueChanged: (records: OutboundQueueRecord[]) => void;
  onItemSynced: (summary: { label: string; responseData?: unknown }) => void;
  onNeedsClarification: (record: OutboundQueueRecord) => void;
}

const RETRYABLE_HTTP_STATUS = new Set([408, 429, 500, 502, 503, 504]);

export class OutboundSyncCoordinator {
  private inMemoryLock: Promise<void> | null = null;
  private retryTimer: number | null = null;

  constructor(
    private readonly localStore: ILocalStore,
    private readonly events: SyncCoordinatorEvents
  ) {}

  async requestPersistentStorageIfSupported(): Promise<void> {
    try {
      if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
        await navigator.storage.persist();
      }
    } catch {
      // Ignore if unsupported
    }
  }

  async registerBackgroundSync(): Promise<void> {
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        const syncReg = reg as ServiceWorkerRegistration & {
          sync?: { register: (tag: string) => Promise<void> };
        };
        if (syncReg.sync) {
          await syncReg.sync.register('bolokhata-fifo-flush');
        }
      }
    } catch {
      // iOS Safari does not support BackgroundSync API — foreground listeners handle it
    }
  }

  async enqueueAndTryFlush(record: OutboundQueueRecord): Promise<void> {
    await this.localStore.enqueueOutbound(record);
    const updated = await this.localStore.listOutboundQueue(record.shopId);
    this.events.onQueueChanged(updated);

    if (typeof navigator !== 'undefined' && navigator.onLine) {
      await this.flushQueue(record.shopId);
    } else {
      await this.registerBackgroundSync();
    }
  }

  async retryDeadLetter(shopId: string, idempotencyKey: string): Promise<void> {
    await this.localStore.updateOutboundItem(idempotencyKey, {
      status: 'PENDING',
      retryCount: 0,
      nextRetryAtMs: Date.now(),
      lastErrorMessage: undefined,
    });
    const updated = await this.localStore.listOutboundQueue(shopId);
    this.events.onQueueChanged(updated);
    await this.flushQueue(shopId);
  }

  async discardQueueItem(shopId: string, idempotencyKey: string): Promise<void> {
    await this.localStore.deleteOutboundItem(idempotencyKey);
    const updated = await this.localStore.listOutboundQueue(shopId);
    this.events.onQueueChanged(updated);
  }

  async flushQueue(shopId: string): Promise<void> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const run = async () => {
      await this.drainFifo(shopId);
    };

    if (typeof navigator !== 'undefined' && navigator.locks?.request) {
      await navigator.locks.request('bk-queue-flush', { ifAvailable: true }, async (lock) => {
        if (!lock) return;
        await run();
      });
      return;
    }

    if (this.inMemoryLock) return;
    this.inMemoryLock = run().finally(() => {
      this.inMemoryLock = null;
    });
    await this.inMemoryLock;
  }

  private async drainFifo(shopId: string): Promise<void> {
    const items = await this.localStore.listOutboundQueue(shopId);
    this.events.onQueueChanged(items);

    const nowMs = Date.now();
    for (const item of items) {
      if (item.status === 'DEAD_LETTER' || item.status === 'NEEDS_USER_CLARIFICATION') {
        continue;
      }
      if (item.nextRetryAtMs > nowMs) {
        this.scheduleRetryWakeup(shopId, item.nextRetryAtMs - nowMs);
        break;
      }

      await this.localStore.updateOutboundItem(item.idempotencyKey, { status: 'IN_FLIGHT' });

      try {
        const res = await this.dispatchItem(item);
        if (res.ok) {
          const json = (await res.json()) as ApiSuccessEnvelope<unknown>;
          if (item.opType === 'VOICE_TURN') {
            const voiceData = json.data as VoiceTurnResponseDto;
            if (
              voiceData.gateOutcome === 'CLARIFICATION_ASKED' ||
              voiceData.gateOutcome === 'STAGED_FOR_VERIFY'
            ) {
              await this.localStore.updateOutboundItem(item.idempotencyKey, {
                status: 'NEEDS_USER_CLARIFICATION',
                clarificationDraft: voiceData as unknown as Record<string, unknown>,
                audioBlob: undefined,
              });
              const updatedList = await this.localStore.listOutboundQueue(shopId);
              this.events.onQueueChanged(updatedList);
              const target = updatedList.find((x) => x.idempotencyKey === item.idempotencyKey);
              if (target) this.events.onNeedsClarification(target);
              continue;
            }
          }

          await this.localStore.deleteOutboundItem(item.idempotencyKey);
          this.events.onItemSynced({ label: item.optimisticLabel, responseData: json.data });
        } else if (RETRYABLE_HTTP_STATUS.has(res.status)) {
          await this.handleRetryableFailure(shopId, item, res.status, `HTTP ${res.status}`);
          break;
        } else {
          // Non-retryable 4xx (except 408/429) -> dead letter for user inspection
          await this.localStore.updateOutboundItem(item.idempotencyKey, {
            status: 'DEAD_LETTER',
            lastHttpStatus: res.status,
            lastErrorMessage: `Server rejected (${res.status})`,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error';
        await this.handleRetryableFailure(shopId, item, undefined, msg);
        break;
      }
    }

    const remaining = await this.localStore.listOutboundQueue(shopId);
    this.events.onQueueChanged(remaining);
  }

  private async handleRetryableFailure(
    shopId: string,
    item: OutboundQueueRecord,
    httpStatus: number | undefined,
    errorMessage: string
  ): Promise<void> {
    const nextCount = item.retryCount + 1;
    if (nextCount >= 8) {
      await this.localStore.updateOutboundItem(item.idempotencyKey, {
        status: 'DEAD_LETTER',
        retryCount: nextCount,
        lastHttpStatus: httpStatus,
        lastErrorMessage: errorMessage,
      });
      await this.registerBackgroundSync();
      return;
    }

    const backoffMs =
      Math.min(60_000, 1500 * Math.pow(2, nextCount)) + Math.floor(Math.random() * 500);
    const nextRetryAtMs = Date.now() + backoffMs;
    await this.localStore.updateOutboundItem(item.idempotencyKey, {
      status: 'FAILED_RETRYABLE',
      retryCount: nextCount,
      nextRetryAtMs,
      lastHttpStatus: httpStatus,
      lastErrorMessage: errorMessage,
    });
    this.scheduleRetryWakeup(shopId, backoffMs);
  }

  private scheduleRetryWakeup(shopId: string, delayMs: number): void {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
    }
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      void this.flushQueue(shopId);
    }, Math.max(500, delayMs));
  }

  private async dispatchItem(item: OutboundQueueRecord): Promise<Response> {
    const headers: Record<string, string> = {
      'Idempotency-Key': item.idempotencyKey,
      'X-Offline-Queued': '1',
    };

    if (item.opType === 'VOICE_TURN' && item.audioBlob) {
      const fd = new FormData();
      fd.append('audio', item.audioBlob, 'voice.webm');
      fd.append(
        'meta',
        JSON.stringify({
          ...item.jsonPayload,
          idempotencyKey: item.idempotencyKey,
          businessDateIst: item.businessDateIst,
          clientRecordedAtMs: item.createdAtMs,
          audioDurationMs: item.audioDurationMs ?? 3000,
          audioSnrDb: item.audioSnrDb ?? 14,
          offlineReplayed: true,
        })
      );
      if (item.imageBlob) {
        fd.append('intakeImage', item.imageBlob, 'intake.webp');
      }
      return fetch('/api/voice/turn', { method: 'POST', headers, body: fd });
    }

    if (item.opType === 'SNAP_ANALYZE' && item.imageBlob) {
      const fd = new FormData();
      fd.append('image', item.imageBlob, 'parchi.webp');
      if (item.audioBlob) {
        fd.append('audio', item.audioBlob, 'context.webm');
      }
      fd.append(
        'meta',
        JSON.stringify({
          ...item.jsonPayload,
          idempotencyKey: item.idempotencyKey,
          businessDateIst: item.businessDateIst,
          offlineReplayed: true,
        })
      );
      return fetch('/api/snap/analyze', { method: 'POST', headers, body: fd });
    }

    if (item.opType === 'MANUAL_TRANSACTION') {
      return fetch('/api/transactions', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...item.jsonPayload, idempotencyKey: item.idempotencyKey }),
      });
    }

    if (item.opType === 'APPROVE_STOCK_IN') {
      const stagingId = String(item.jsonPayload.stagingId || '');
      return fetch(`/api/inventory/staging/${encodeURIComponent(stagingId)}/approve`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...item.jsonPayload, idempotencyKey: item.idempotencyKey }),
      });
    }

    if (item.opType === 'JOB_STAGE_TRANSITION') {
      const endpoint = String(item.jsonPayload.endpoint || '/api/job-cards');
      return fetch(endpoint, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(item.jsonPayload.body ?? {}),
      });
    }

    // UNDO_ENTITY
    const entityType = String(item.jsonPayload.entityType || 'TRANSACTION');
    const entityId = String(item.jsonPayload.entityId || '');
    const path =
      entityType === 'EXPENSE'
        ? `/api/expenses/${encodeURIComponent(entityId)}/undo`
        : `/api/transactions/${encodeURIComponent(entityId)}/undo`;
    return fetch(path, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ forceWindowOverride: true }),
    });
  }
}
