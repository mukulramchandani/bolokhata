import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceTurnResponse } from '../../shared/types';
import { ApiRequestError, sendVoiceTurn } from '../lib/api';
import {
  countOfflineClips,
  deleteOfflineClip,
  enqueueOfflineClip,
  getPendingClips,
  type QueuedAudioClip,
} from '../lib/idbQueue';

export interface UseOfflineSyncOptions {
  onClipSynced: (response: VoiceTurnResponse) => Promise<void> | void;
}

export function useOfflineSync(options: UseOfflineSyncOptions) {
  const { onClipSynced } = options;
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [queuedCount, setQueuedCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const syncingRef = useRef(false);

  const refreshCount = useCallback(async () => {
    const cnt = await countOfflineClips();
    setQueuedCount(cnt);
  }, []);

  const drainQueue = useCallback(async () => {
    if (syncingRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    syncingRef.current = true;
    setIsSyncing(true);

    try {
      const clips = await getPendingClips();
      for (const clip of clips) {
        try {
          const response = await sendVoiceTurn({
            blob: clip.blob,
            mimeType: clip.mimeType,
            shopId: clip.shopId,
            pendingTurnId: clip.pendingTurnId,
            clientNoiseDb: clip.clientNoiseDb,
            browserTranscript: clip.browserTranscript,
          });
          await deleteOfflineClip(clip.id);
          await refreshCount();
          await onClipSynced(response);
        } catch (err) {
          if (err instanceof ApiRequestError && err.isNetworkError) {
            break;
          }
          // Non-network permanent failure: remove corrupt clip so queue isn't wedged
          await deleteOfflineClip(clip.id);
          await refreshCount();
        }
      }
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
      await refreshCount();
    }
  }, [onClipSynced, refreshCount]);

  useEffect(() => {
    refreshCount();
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      drainQueue();
    }

    const handleOnline = () => {
      setIsOnline(true);
      drainQueue();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [drainQueue, refreshCount]);

  const enqueueClip = useCallback(
    async (clip: Omit<QueuedAudioClip, 'id' | 'createdAt'>) => {
      await enqueueOfflineClip({
        ...clip,
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        createdAt: Date.now(),
      });
      await refreshCount();
    },
    [refreshCount],
  );

  return {
    isOnline,
    queuedCount,
    isSyncing,
    enqueueClip,
    drainQueue,
  };
}
