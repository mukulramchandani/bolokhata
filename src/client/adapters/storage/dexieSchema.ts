// src/client/adapters/storage/dexieSchema.ts
import Dexie, { type Table } from 'dexie';
import type {
  ShopProfileDto,
  PartySummaryDto,
  TransactionCardDto,
  JobCardDto,
  InventoryItemDto,
  StockStagingDto,
  GallaSummaryDto,
} from '@shared/contracts';

export type OutboundOpType =
  | 'VOICE_TURN'
  | 'SNAP_ANALYZE'
  | 'MANUAL_TRANSACTION'
  | 'JOB_STAGE_TRANSITION'
  | 'APPROVE_STOCK_IN'
  | 'UNDO_ENTITY';

export type QueueItemStatus =
  | 'PENDING'
  | 'IN_FLIGHT'
  | 'FAILED_RETRYABLE'
  | 'NEEDS_USER_CLARIFICATION'
  | 'DEAD_LETTER';

export interface OutboundQueueRecord {
  idempotencyKey: string; // Primary Key (26-char ULID minted at capture time)
  shopId: string;
  opType: OutboundOpType;
  businessDateIst: string; // 'YYYY-MM-DD' captured at moment of utterance
  createdAtMs: number;
  audioBlob?: Blob; // Ephemeral local blob deleted immediately upon 200 OK flush
  audioMimeType?: string;
  audioDurationMs?: number;
  audioSnrDb?: number;
  imageBlob?: Blob;
  imageMimeType?: string;
  jsonPayload: Record<string, unknown>;
  optimisticLabel: string;
  status: QueueItemStatus;
  retryCount: number;
  nextRetryAtMs: number;
  lastHttpStatus?: number;
  lastErrorMessage?: string;
  clarificationDraft?: Record<string, unknown>;
}

export interface AnalyticsCacheRecord {
  cacheKey: string; // Primary Key e.g. 'overview:7D', 'items:30D:FAST_QTY', 'reorder:14', 'aging:30D'
  payloadJson: string;
  updatedAtMs: number;
}

export class BoloKhataDexieDB extends Dexie {
  shopProfile!: Table<ShopProfileDto, string>;
  parties!: Table<PartySummaryDto, string>;
  todayTransactions!: Table<TransactionCardDto, string>;
  openJobCards!: Table<JobCardDto, string>;
  inventoryItems!: Table<InventoryItemDto, string>;
  pendingStaging!: Table<StockStagingDto, string>;
  todayGalla!: Table<GallaSummaryDto, string>;
  outboundQueue!: Table<OutboundQueueRecord, string>;
  analyticsCache!: Table<AnalyticsCacheRecord, string>;

  constructor() {
    super('bolokhata_pwa_v1');
    this.version(1).stores({
      shopProfile: 'id',
      parties: 'id, partyType, normalizedName, receivablePaise, nextDueDateIst, lastActivityAtMs',
      todayTransactions: 'id, businessDateIst, partyId, status, createdAtMs',
      openJobCards: 'id, status, promisedDateIst, partyId, updatedAtMs',
      inventoryItems: 'id, normalizedKey, trackQuantity, currentQtyMilli, usageFrequency',
      pendingStaging: 'id, status, createdAtMs',
      todayGalla: 'businessDateIst',
      outboundQueue: 'idempotencyKey, [shopId+status], createdAtMs, nextRetryAtMs',
    });
    this.version(2).stores({
      analyticsCache: 'cacheKey, updatedAtMs',
    });
  }
}

export const dexieDb = new BoloKhataDexieDB();
