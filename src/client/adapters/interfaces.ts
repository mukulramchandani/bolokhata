// src/client/adapters/interfaces.ts
// Strict DI contracts isolating browser/PWA hardware from React UI for Phase 1.5 Capacitor wrapping

import type {
  BootstrapDto,
  CaExportPackDto,
  GallaSummaryDto,
  InventoryItemDto,
  JobCardDto,
  PartySummaryDto,
  ShopProfileDto,
  StockStagingDto,
  TransactionCardDto,
  TtsResponsePayload,
} from '@shared/contracts';
import type { OutboundQueueRecord } from './storage/dexieSchema';

export interface RecordedAudioClip {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  snrDb: number;
  discardedAsShortTap: boolean;
}

export interface IAudioRecorder {
  unlockAudioSync(): void;
  startRecording(callbacks: {
    onRmsTick: (rmsDb: number, speechDetected: boolean, silenceElapsedMs: number) => void;
    onAutoStop: () => void;
  }): Promise<void>;
  stopRecording(): Promise<RecordedAudioClip>;
  cancelRecording(): Promise<void>;
  playTtsPayload(tts: TtsResponsePayload): Promise<'BUFFER' | 'WEBSPEECH' | 'SUPPRESSED'>;
  stopTtsPlayback(): void;
}

export interface ScannedUpiStandee {
  upiVpa: string;
  payeeName: string;
  rawUri: string;
}

export interface ICameraBridge {
  compressShopPhotoUnder300KB(file: File | Blob): Promise<{ blob: Blob; mimeType: string }>;
  scanUpiStandeeFromImage(file: File | Blob): Promise<ScannedUpiStandee | null>;
  scanUpiStandeeFromVideoElement(video: HTMLVideoElement): Promise<ScannedUpiStandee | null>;
}

export interface ILocalStore {
  hydrateFromBootstrap(data: BootstrapDto): Promise<void>;
  getCachedBootstrapSnapshot(): Promise<Partial<BootstrapDto> | null>;
  upsertTransaction(tx: TransactionCardDto): Promise<void>;
  upsertParty(party: PartySummaryDto): Promise<void>;
  upsertJobCard(job: JobCardDto): Promise<void>;
  upsertInventoryItems(items: InventoryItemDto[]): Promise<void>;
  upsertStaging(staging: StockStagingDto): Promise<void>;
  upsertGalla(galla: GallaSummaryDto): Promise<void>;
  upsertShopProfile(shop: ShopProfileDto): Promise<void>;
  enqueueOutbound(record: OutboundQueueRecord): Promise<void>;
  listOutboundQueue(shopId: string): Promise<OutboundQueueRecord[]>;
  updateOutboundItem(
    idempotencyKey: string,
    patch: Partial<OutboundQueueRecord>
  ): Promise<void>;
  deleteOutboundItem(idempotencyKey: string): Promise<void>;
  getAnalyticsCache<T>(cacheKey: string): Promise<T | null>;
  putAnalyticsCache<T>(cacheKey: string, payload: T): Promise<void>;
  clearAllShopData(): Promise<void>;
}

export interface PrintableReceiptData {
  shopName: string;
  shopPhone: string | null;
  gstin: string | null;
  invoiceNumber: string | null;
  businessDateIst: string;
  partyName: string | null;
  items: Array<{
    itemName: string;
    qtyMilli: number;
    unitLabel: string;
    unitPricePaise: number;
    lineTotalPaise: number;
  }>;
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalAmountPaise: number;
  cashPaidPaise: number;
  upiPaidPaise: number;
  udhaarBalancePaise: number;
  upiUri?: string;
  paperFormat: '80MM' | 'A4';
}

export interface IPrintBridge {
  generateUpiQrSvg(upiUri: string): Promise<string>;
  printReceipt(receipt: PrintableReceiptData): Promise<void>;
  exportCaPack(pack: CaExportPackDto, format: 'CSV' | 'XLSX' | 'PDF'): Promise<void>;
}

export interface IShareBridge {
  openWhatsApp(phoneE164: string | null | undefined, messageBody: string): Promise<void>;
  shareTextOrFile(params: { title: string; text: string; url?: string }): Promise<boolean>;
}
