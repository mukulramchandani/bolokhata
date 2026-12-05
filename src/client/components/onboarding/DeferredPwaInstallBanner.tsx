// src/client/components/onboarding/DeferredPwaInstallBanner.tsx
import React, { useEffect, useState } from 'react';
import { Download, Share, PlusSquare, X } from 'lucide-react';
import { appStore, useAppState } from '../../state/appStore';
import { BoloKhataLogo } from '../layout/BoloKhataLogo';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const DeferredPwaInstallBanner: React.FC<{ allowWithoutFirstBill?: boolean }> = ({
  allowWithoutFirstBill = false,
}) => {
  const { firstBillSavedOnce } = useAppState();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true);

  const isIosSafari =
    typeof navigator !== 'undefined' &&
    /iPhone|iPad|iPod/i.test(navigator.userAgent) &&
    !/CriOS|FxiOS/i.test(navigator.userAgent);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (isStandalone || dismissed || (!allowWithoutFirstBill && !firstBillSavedOnce)) return null;
  if (!deferredPrompt && !isIosSafari) return null;

  const handleInstallAndroid = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const res = await deferredPrompt.userChoice;
    if (res.outcome === 'accepted') {
      appStore.showToast('EMERALD', 'BoloKhata Home Screen par add ho gaya!');
    }
    setDeferredPrompt(null);
    setDismissed(true);
  };

  return (
    <div className="p-3 rounded-[14px] bg-[#E3F7ED] border border-[#066E43]/40 text-[#044B2D] shadow-sm flex items-start justify-between gap-2">
      <div className="flex items-start gap-2.5">
        <BoloKhataLogo size={32} className="mt-0.5" />
        <div className="space-y-1 text-sm">
          <div className="font-bold">Phone Home Screen par BoloKhata lagayein</div>
        {deferredPrompt ? (
          <button
            type="button"
            onClick={handleInstallAndroid}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A5C36] text-white font-bold text-xs mt-1"
          >
            <Download className="w-4 h-4" />
            <span>Install App (1-Tap)</span>
          </button>
        ) : (
          <div className="text-xs space-y-1">
            <div className="flex items-center gap-1">
              <span>1. Safari ke</span>
              <Share className="w-3.5 h-3.5 inline" />
              <strong>Share</strong>
              <span>button par tap karein</span>
            </div>
            <div className="flex items-center gap-1">
              <span>2.</span>
              <PlusSquare className="w-3.5 h-3.5 inline" />
              <strong>Add to Home Screen</strong>
              <span>chunein</span>
            </div>
          </div>
        )}
        </div>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Close install banner"
        className="p-1 text-[#044B2D]"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
