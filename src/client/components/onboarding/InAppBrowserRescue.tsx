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
    <div className="min-h-screen bg-[#F6F4EE] text-[#111618] flex flex-col justify-between lg:justify-center p-5 max-w-md lg:max-w-lg mx-auto">
      <div className="pt-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <BoloKhataLogo size={36} />
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#FFF2E0] text-[#7A3700] font-semibold text-sm border border-[#B85600]/30">
            <Smartphone className="w-4 h-4" />
            <span>{info.hostApp ?? 'App'} Browser Detected</span>
          </div>
        </div>

        <h1 className="text-2xl font-bold leading-snug">
          Mic aur Bill Save karne ke liye{' '}
          <span className="text-[#066E43]">
            {info.platform === 'IOS' ? 'Safari' : 'Chrome'}
          </span>{' '}
          mein kholein
        </h1>

        <p className="text-[17px] text-[#3D474D]">
          {info.hostApp ?? 'In-app'} browser mein voice mic aur offline khata save band rehta hai.
          Bas 1 tap mein {info.platform === 'IOS' ? 'Safari' : 'Chrome'} mein open karein.
        </p>

        <div className="bg-white rounded-[14px] p-4 shadow-card space-y-4">
          {info.platform === 'ANDROID' ? (
            <a
              href={info.androidChromeIntentUrl}
              className="w-full min-h-[54px] rounded-xl bg-[#0A5C36] text-white font-bold text-lg flex items-center justify-center gap-2 shadow-sm active:scale-[0.98]"
            >
              <ExternalLink className="w-5 h-5" />
              <span>Chrome mein Kholein (1-Tap)</span>
            </a>
          ) : (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-[#111618]">
                iPhone Safari Steps:
              </p>
              <ol className="list-decimal list-inside text-[15px] text-[#3D474D] space-y-1.5">
                <li>Neeche ya upar <strong>••• / Compass (Safari)</strong> icon dabayein</li>
                <li>&ldquo;Open in Safari&rdquo; chunein — ya link copy karein:</li>
              </ol>
              <button
                type="button"
                onClick={handleCopy}
                className="w-full min-h-[50px] rounded-xl bg-[#0A5C36] text-white font-bold text-base flex items-center justify-center gap-2"
              >
                {copied ? <Check className="w-5 h-5" /> : <Copy className="w-5 h-5" />}
                <span>{copied ? 'Link Copy Ho Gaya!' : 'BoloKhata Link Copy Karein'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onContinueAnyway}
        className="w-full py-3 text-sm font-semibold text-[#3D474D] underline"
      >
        Yahin Continue Karein (Limited Mic)
      </button>
    </div>
  );
};
