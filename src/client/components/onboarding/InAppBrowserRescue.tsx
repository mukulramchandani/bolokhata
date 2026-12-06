// src/client/components/onboarding/InAppBrowserRescue.tsx
import React, { useState } from 'react';
import { ExternalLink, Copy, Check, Smartphone } from 'lucide-react';
import type { InAppBrowserInfo } from '../../utils/inAppBrowserDetector';
import { BoloKhataLogo } from '../layout/BoloKhataLogo';

interface Props {
  info: InAppBrowserInfo;
  onContinueAnyway: () => void;
}

export const InAppBrowserRescue: React.FC<Props> = ({ info, onContinueAnyway }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="min-h-[100dvh] w-full overflow-x-clip bg-[#F2F5FA] text-[#0F172A]">
      <div className="max-w-md w-full mx-auto min-h-[100dvh] overflow-x-clip ambient-mesh-emerald flex flex-col justify-between px-4 pt-[calc(env(safe-area-inset-top,0px)+18px)] pb-[max(env(safe-area-inset-bottom,0px),20px)] pl-[max(env(safe-area-inset-left,0px),16px)] pr-[max(env(safe-area-inset-right,0px),16px)] gap-6">
        <div className="space-y-5 pt-4">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full obsidian-glass text-[#F8FAFC] border border-white/15">
              <BoloKhataLogo size={24} />
              <span className="font-display font-bold text-sm">BoloKhata OS</span>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FEF3C7] text-[#78350F] text-xs font-bold border border-[#F59E0B]/40">
              <Smartphone className="w-3.5 h-3.5" />
              <span>{info.hostApp ?? 'App'} Browser</span>
            </span>
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-[26px] font-bold leading-tight text-[#0F172A]">
              Mic aur Bill Save karne ke liye{' '}
              <span className="text-[#047857]">
                {info.platform === 'IOS' ? 'Safari' : 'Chrome'}
              </span>{' '}
              mein kholein
            </h1>
            <p className="text-sm font-medium text-[#475569] leading-relaxed">
              {info.hostApp ?? 'In-app'} browser mein voice mic aur offline khata save band rehta hai.
              1 tap mein {info.platform === 'IOS' ? 'Safari' : 'Chrome'} mein open karein.
            </p>
          </div>

          <div className="frosted-alabaster rounded-[24px] p-4 border border-[#DCE4F0] space-y-4">
            {info.platform === 'ANDROID' ? (
              <a
                href={info.androidChromeIntentUrl}
                className="w-full min-h-[54px] rounded-full bg-[#047857] text-white font-bold text-base flex items-center justify-center gap-2 shadow-lg active:scale-[0.97] transition-transform"
              >
                <ExternalLink className="w-5 h-5 text-[#00F5A0]" />
                <span>Chrome mein Kholein (1-Tap)</span>
              </a>
            ) : (
              <div className="space-y-3">
                <p className="text-sm font-bold text-[#0F172A]">iPhone Safari Steps:</p>
                <ol className="list-decimal list-inside text-sm text-[#475569] space-y-1.5">
                  <li>
                    Neeche ya upar <strong>••• / Compass (Safari)</strong> icon dabayein
                  </li>
                  <li>&ldquo;Open in Safari&rdquo; chunein — ya link copy karein:</li>
                </ol>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="w-full min-h-[50px] rounded-full bg-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2"
                >
                  {copied ? <Check className="w-4 h-4 text-[#00F5A0]" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'Link Copy Ho Gaya!' : 'BoloKhata Link Copy Karein'}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onContinueAnyway}
          className="w-full py-3 rounded-full frosted-alabaster border border-[#DCE4F0] text-xs font-bold text-[#475569]"
        >
          Yahin Continue Karein (Limited Mic)
        </button>
      </div>
    </div>
  );
};
