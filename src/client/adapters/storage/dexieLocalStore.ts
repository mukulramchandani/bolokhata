// src/client/adapters/storage/dexieLocalStore.ts
import Dexie from 'dexie';
import type {
  BootstrapDto,
  GallaSummaryDto,
  InventoryItemDto,
  JobCardDto,
  PartySummaryDto,
  ShopProfileDto,
  StockStagingDto,
  TransactionCardDto,
} from '@shared/contracts';
import type { ILocalStore } from '../interfaces';
import { dexieDb, type OutboundQueueRecord } from './dexieSchema';

const META_STORAGE_KEY = 'bk_bootstrap_meta_v1';

export class DexieIndexedDbAdapter implements ILocalStore {
  async hydrateFromBootstrap(data: BootstrapDto): Promise<void> {
    await dexieDb.transaction(
      'rw',
      [
        dexieDb.shopProfile,
        dexieDb.parties,
        dexieDb.todayTransactions,
        dexieDb.openJobCards,
        dexieDb.inventoryItems,
        dexieDb.pendingStaging,
        dexieDb.todayGalla,
      ],
      async () => {
        await dexieDb.shopProfile.clear();
        await dexieDb.shopProfile.put(data.shop);

        await dexieDb.parties.clear();
        if (data.parties.length > 0) await dexieDb.parties.bulkPut(data.parties);

        await dexieDb.todayTransactions.clear();
        if (data.todayTransactions.length > 0) {
          await dexieDb.todayTransactions.bulkPut(data.todayTransactions);
        }

        await dexieDb.openJobCards.clear();
        if (data.openJobCards.length > 0) await dexieDb.openJobCards.bulkPut(data.openJobCards);

        await dexieDb.inventoryItems.clear();
        if (data.inventoryItems.length > 0) await dexieDb.inventoryItems.bulkPut(data.inventoryItems);

        await dexieDb.pendingStaging.clear();
        if (data.pendingStaging.length > 0) await dexieDb.pendingStaging.bulkPut(data.pendingStaging);

        await dexieDb.todayGalla.clear();
        await dexieDb.todayGalla.put(data.todayGalla);
      }
    );

    try {
      localStorage.setItem(
        META_STORAGE_KEY,
        JSON.stringify({
          quota: data.quota,
          todayExpenses: data.todayExpenses,
          totalReceivablePaise: data.totalReceivablePaise,
          lowStockCount: data.lowStockCount,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }

  async getCachedBootstrapSnapshot(): Promise<Partial<BootstrapDto> | null> {
    const shops = await dexieDb.shopProfile.toArray();
    const shop = shops[0];
    if (!shop) return null;

    const [parties, todayTransactions, openJobCards, inventoryItems, pendingStaging, gallaArr] =
      await Promise.all([
        dexieDb.parties.orderBy('lastActivityAtMs').reverse().toArray(),
        dexieDb.todayTransactions.orderBy('createdAtMs').reverse().toArray(),
        dexieDb.openJobCards.orderBy('updatedAtMs').reverse().toArray(),
        dexieDb.inventoryItems.orderBy('usageFrequency').reverse().toArray(),
        dexieDb.pendingStaging.orderBy('createdAtMs').reverse().toArray(),
        dexieDb.todayGalla.toArray(),
      ]);

    let meta: Partial<BootstrapDto> = {};
    try {
      const raw = localStorage.getItem(META_STORAGE_KEY);
      if (raw) meta = JSON.parse(raw) as Partial<BootstrapDto>;
    } catch {
      // ignore
    }

    return {
      shop,
      parties,
      todayTransactions,
      openJobCards,
      inventoryItems,
      pendingStaging,
      todayGalla: gallaArr[0],
      todayExpenses: meta.todayExpenses ?? [],
      quota: meta.quota,
      totalReceivablePaise: parties.reduce((acc, p) => acc + p.receivablePaise, 0),
      lowStockCount: inventoryItems.filter(
        (i) => i.trackQuantity && i.currentQtyMilli <= i.lowStockThresholdMilli
      ).length,
    };
  }

  async upsertTransaction(tx: TransactionCardDto): Promise<void> {
    await dexieDb.todayTransactions.put(tx);
  }

  async upsertParty(party: PartySummaryDto): Promise<void> {
    await dexieDb.parties.put(party);
  }

  async upsertJobCard(job: JobCardDto): Promise<void> {
    await dexieDb.openJobCards.put(job);
  }

  async upsertInventoryItems(items: InventoryItemDto[]): Promise<void> {
    if (items.length > 0) await dexieDb.inventoryItems.bulkPut(items);
  }

  async upsertStaging(staging: StockStagingDto): Promise<void> {
    await dexieDb.pendingStaging.put(staging);
  }

  async upsertGalla(galla: GallaSummaryDto): Promise<void> {
    await dexieDb.todayGalla.put(galla);
  }

  async upsertShopProfile(shop: ShopProfileDto): Promise<void> {
    await dexieDb.shopProfile.put(shop);
  }

  async enqueueOutbound(record: OutboundQueueRecord): Promise<void> {
    await dexieDb.outboundQueue.put(record);
  }

  async listOutboundQueue(shopId: string): Promise<OutboundQueueRecord[]> {
    return dexieDb.outboundQueue
      .where('[shopId+status]')
      .between([shopId, Dexie.minKey], [shopId, Dexie.maxKey])
      .sortBy('createdAtMs');
  }

  async updateOutboundItem(
    idempotencyKey: string,
    patch: Partial<OutboundQueueRecord>
  ): Promise<void> {
    await dexieDb.outboundQueue.update(idempotencyKey, patch);
  }

  async deleteOutboundItem(idempotencyKey: string): Promise<void> {
    await dexieDb.outboundQueue.delete(idempotencyKey);
  }

  async getAnalyticsCache<T>(cacheKey: string): Promise<T | null> {
    try {
      const row = await dexieDb.analyticsCache.get(cacheKey);
      if (!row) return null;
      return JSON.parse(row.payloadJson) as T;
    } catch {
      return null;
    }
  }

  async putAnalyticsCache<T>(cacheKey: string, payload: T): Promise<void> {
    if (payload === undefined) return;
    try {
      await dexieDb.analyticsCache.put({
        cacheKey,
        payloadJson: JSON.stringify(payload),
        updatedAtMs: Date.now(),
      });
    } catch {
      // ignore IndexedDB cache quota errors
    }
  }

  async clearAllShopData(): Promise<void> {
    await Promise.all([
      dexieDb.shopProfile.clear(),
      dexieDb.parties.clear(),
      dexieDb.todayTransactions.clear(),
      dexieDb.openJobCards.clear(),
      dexieDb.inventoryItems.clear(),
      dexieDb.pendingStaging.clear(),
      dexieDb.todayGalla.clear(),
      dexieDb.outboundQueue.clear(),
      dexieDb.analyticsCache.clear(),
    ]);
    try {
      localStorage.removeItem(META_STORAGE_KEY);
    } catch {
      // ignore
    }
    if (typeof caches !== 'undefined') {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((n) => n.startsWith('bk-'))
          .map((n) => caches.delete(n))
      );
    }
  }
}
