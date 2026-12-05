// src/client/components/onboarding/DeferredPwaInstallBanner.tsx
import React, { useEffect, useState } from 'react';
import { Download, Share, PlusSquare, X } from 'lucide-react';
import { appStore, useAppState } from '../../state/appStore';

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
    <div className="frosted-alabaster rounded-full px-3.5 py-2 border border-[#059669] flex items-center justify-between gap-2 shadow-card">
      <div className="min-w-0 flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-[#10B981] shrink-0" />
        {deferredPrompt ? (
          <span className="text-xs font-bold text-[#0F172A] truncate">
            First Bill Ready! Home pe lagayein
          </span>
        ) : (
          <span className="text-[11px] font-semibold text-[#0F172A] flex items-center gap-1 truncate">
            <Share className="w-3.5 h-3.5 text-[#047857] shrink-0" />
            <span>Share →</span>
            <PlusSquare className="w-3.5 h-3.5 text-[#047857] shrink-0" />
            <span className="truncate">Add to Home</span>
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {deferredPrompt && (
          <button
            type="button"
            onClick={() => void handleInstallAndroid()}
            className="px-3 py-1 rounded-full bg-[#047857] text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3 h-3 text-[#00F5A0]" />
            <span>Add App to Home</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Close install banner"
          className="p-1 text-[#475569] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
