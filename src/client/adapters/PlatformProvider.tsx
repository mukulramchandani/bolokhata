// src/client/adapters/PlatformProvider.tsx
// React Context DI Container isolating browser APIs from UI screens (Phase 1.5 Capacitor Seam)

import React, { createContext, useContext, useEffect, useMemo } from 'react';
import type { IAudioRecorder, ICameraBridge, ILocalStore, IPrintBridge, IShareBridge } from './interfaces';
import { WebMediaRecorderAdapter } from './media/webAudioRecorder';
import { WebCameraCanvasAdapter } from './media/webCameraBridge';
import { DexieIndexedDbAdapter } from './storage/dexieLocalStore';
import { OutboundSyncCoordinator } from './storage/outboundSyncCoordinator';
import { BrowserPrintPdfAdapter } from './output/browserPrintAdapter';
import { WhatsAppDeepLinkWebShareAdapter } from './output/whatsappShareAdapter';
import { appStore, fetchAndHydrateBootstrap } from '../state/appStore';

export interface PlatformServices {
  audioRecorder: IAudioRecorder;
  cameraBridge: ICameraBridge;
  localStore: ILocalStore;
  printBridge: IPrintBridge;
  shareBridge: IShareBridge;
  syncCoordinator: OutboundSyncCoordinator;
}

const PlatformContext = createContext<PlatformServices | null>(null);

export const PlatformProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const services = useMemo<PlatformServices>(() => {
    const localStore = new DexieIndexedDbAdapter();
    const syncCoordinator = new OutboundSyncCoordinator(localStore, {
      onQueueChanged(records) {
        appStore.setState({ outboundQueue: records });
      },
      onItemSynced(summary) {
        const resp = summary.responseData as
          | {
              intent?: string;
              stockQueryItems?: import('@shared/contracts').InventoryItemDto[];
              updatedInventoryItems?: import('@shared/contracts').InventoryItemDto[];
            }
          | undefined;
        const invUpdates =
          resp?.updatedInventoryItems && resp.updatedInventoryItems.length > 0
            ? resp.updatedInventoryItems
            : resp?.intent === 'WALK_TALK_STOCK' && resp.stockQueryItems && resp.stockQueryItems.length > 0
              ? resp.stockQueryItems
              : [];
        if (invUpdates.length > 0) {
          appStore.upsertInventoryItemsLocally(invUpdates);
          void localStore.upsertInventoryItems(invUpdates).catch(() => undefined);
        }
        appStore.showToast('EMERALD', `Sync ho gaya: ${summary.label}`);
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      },
      onNeedsClarification(record) {
        appStore.showToast('AMBER', `Check karein: ${record.optimisticLabel}`);
      },
    });

    return {
      audioRecorder: new WebMediaRecorderAdapter(),
      cameraBridge: new WebCameraCanvasAdapter(),
      localStore,
      printBridge: new BrowserPrintPdfAdapter(),
      shareBridge: new WhatsAppDeepLinkWebShareAdapter(),
      syncCoordinator,
    };
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      appStore.setState({ isOnline: true });
      const shopId = appStore.getState().shop?.id;
      if (shopId) {
        void services.syncCoordinator.flushQueue(shopId);
      }
    };
    const handleOffline = () => {
      appStore.setState({ isOnline: false });
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        const shopId = appStore.getState().shop?.id;
        if (shopId) {
          void services.syncCoordinator.flushQueue(shopId);
        }
      }
    };
    const handleSwMessage = (ev: MessageEvent<{ type?: string }>) => {
      if (ev.data?.type === 'FLUSH_OUTBOUND_QUEUE') {
        const shopId = appStore.getState().shop?.id;
        if (shopId) {
          void services.syncCoordinator.flushQueue(shopId);
        }
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [services]);

  return <PlatformContext.Provider value={services}>{children}</PlatformContext.Provider>;
};

export function usePlatform(): PlatformServices {
  const ctx = useContext(PlatformContext);
  if (!ctx) {
    throw new Error('usePlatform must be used within PlatformProvider');
  }
  return ctx;
}
