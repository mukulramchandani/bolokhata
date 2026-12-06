// src/client/components/onboarding/StartupPermissionsSheet.tsx
import React, { useEffect, useState } from 'react';
import { Camera, CheckCircle2, Mic, ShieldCheck, X } from 'lucide-react';
import { usePlatform } from '../../adapters/PlatformProvider';
import { unlockSharedAudioContextSync } from '../../adapters/media/earconsAndHaptics';
import { appStore } from '../../state/appStore';

const PERM_STORAGE_KEY = 'bk_permissions_resolved_v1';

type PermState = 'pending' | 'granted' | 'blocked';

async function queryPermissionState(name: 'microphone' | 'camera'): Promise<PermissionState | 'unknown'> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    return status.state;
  } catch {
    return 'unknown';
  }
}

export const StartupPermissionsSheet: React.FC = () => {
  const { syncCoordinator } = usePlatform();
  const [visible, setVisible] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [micStatus, setMicStatus] = useState<PermState>('pending');
  const [camStatus, setCamStatus] = useState<PermState>('pending');
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function checkStartupPermissions() {
      if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
      if (!navigator.mediaDevices?.getUserMedia) return;

      const saved = window.localStorage.getItem(PERM_STORAGE_KEY);
      const [micPerm, camPerm] = await Promise.all([
        queryPermissionState('microphone'),
        queryPermissionState('camera'),
      ]);

      if (!active) return;

      if (micPerm === 'granted') setMicStatus('granted');
      else if (micPerm === 'denied') setMicStatus('blocked');

      if (camPerm === 'granted') setCamStatus('granted');
      else if (camPerm === 'denied') setCamStatus('blocked');

      const micReady = micPerm === 'granted';
      const camReadyOrUnavailable = camPerm === 'granted';

      if (micReady && camReadyOrUnavailable) {
        window.localStorage.setItem(PERM_STORAGE_KEY, '1');
        return;
      }

      if (saved === '1' || saved === 'skipped') {
        return;
      }

      setVisible(true);
    }

    void checkStartupPermissions();
    return () => {
      active = false;
    };
  }, []);

  const dismissPrompt = (markResolved: boolean) => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(PERM_STORAGE_KEY, markResolved ? '1' : 'skipped');
    }
    setVisible(false);
  };

  const handleAllowAll = async () => {
    if (requesting || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      dismissPrompt(false);
      return;
    }

    setRequesting(true);
    setNote(null);

    try {
      unlockSharedAudioContextSync();
    } catch {
      // Ignore AudioContext restriction if unavailable
    }

    let nextMic: PermState = micStatus;
    let nextCam: PermState = camStatus;

    try {
      // Combined prompt triggers a single OS/browser Allow flow for Voice + Camera where supported
      const combinedStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: { facingMode: { ideal: 'environment' } },
      });
      combinedStream.getTracks().forEach((track) => track.stop());
      nextMic = 'granted';
      nextCam = 'granted';
    } catch {
      // Fall back separately so Microphone (primary) still activates cleanly even without camera
      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        audioStream.getTracks().forEach((track) => track.stop());
        nextMic = 'granted';
      } catch {
        nextMic = 'blocked';
      }

      try {
        const videoStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
        });
        videoStream.getTracks().forEach((track) => track.stop());
        nextCam = 'granted';
      } catch {
        nextCam = 'blocked';
      }
    }

    setMicStatus(nextMic);
    setCamStatus(nextCam);

    void syncCoordinator.requestPersistentStorageIfSupported().catch(() => undefined);

    if (nextMic === 'granted') {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(PERM_STORAGE_KEY, '1');
      }
      appStore.showToast(
        'EMERALD',
        nextCam === 'granted'
          ? 'Voice (Mic) aur Camera permissions chalu ho gayi!'
          : 'Voice (Mic) permission chalu hai! Parchi ke liye Gallery bhi ready hai.',
      );
      setRequesting(false);
      setVisible(false);
      return;
    }

    setNote(
      'Browser ya phone Settings mein Microphone Allow karein — tab tak aap Photos/Manual entry use kar sakte hain.',
    );
    setRequesting(false);
  };

  if (!visible) return null;

  return (
    <div
      data-testid="startup-permissions-sheet"
      className="fixed inset-0 z-[55] bg-[#080C14]/80 backdrop-blur-md flex items-end sm:items-center justify-center p-3 pt-[calc(env(safe-area-inset-top,0px)+16px)] pb-[max(env(safe-area-inset-bottom,0px),16px)]"
    >
      <div className="w-full max-w-md obsidian-glass rounded-[28px] border border-[#00F5A0]/45 text-white p-5 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#00F5A0]/15 border border-[#00F5A0]/40 text-[#00F5A0] text-[10px] font-bold uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>1-Tap Setup Permissions</span>
            </div>
            <h2 className="font-display text-lg font-bold text-white leading-snug">
              Voice &amp; Parchi Chalu Karein
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Bolkar bill banane, hisaab poochhne aur parchi scan ke liye neeche <strong>Allow</strong> dabayein.
            </p>
          </div>
          <button
            type="button"
            onClick={() => dismissPrompt(false)}
            aria-label="Dismiss permissions prompt"
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-slate-300 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          <div className="rounded-2xl bg-white/5 border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#00F5A0]/15 text-[#00F5A0] flex items-center justify-center shrink-0">
                <Mic className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">Microphone (Primary Voice)</div>
                <div className="text-[11px] text-slate-400 truncate">
                  Bill, khata jama aur AI hisaab bolne ke liye
                </div>
              </div>
            </div>
            {micStatus === 'granted' && <CheckCircle2 className="w-4 h-4 text-[#00F5A0] shrink-0" />}
          </div>

          <div className="rounded-2xl bg-white/5 border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#00E5FF]/15 text-[#00E5FF] flex items-center justify-center shrink-0">
                <Camera className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">Camera (Parchi &amp; Shelf Scan)</div>
                <div className="text-[11px] text-slate-400 truncate">
                  Handwritten parchi aur live stock scan ke liye
                </div>
              </div>
            </div>
            {camStatus === 'granted' && <CheckCircle2 className="w-4 h-4 text-[#00F5A0] shrink-0" />}
          </div>
        </div>

        {note && (
          <div className="rounded-2xl bg-[#E11D48]/20 border border-[#E11D48]/50 px-3 py-2 text-xs text-rose-100">
            {note}
          </div>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => dismissPrompt(false)}
            className="px-4 py-3 rounded-full bg-white/10 border border-white/15 text-xs font-bold text-slate-200 cursor-pointer"
          >
            Baad Mein
          </button>
          <button
            type="button"
            disabled={requesting}
            onClick={() => void handleAllowAll()}
            className="flex-1 py-3 rounded-full bg-gradient-to-r from-[#00F5A0] to-[#059669] text-[#080C14] font-bold text-sm shadow-lg active:scale-[0.98] transition-transform cursor-pointer disabled:opacity-60"
          >
            {requesting ? 'Allow kar rahe hain...' : 'Allow Voice & Camera'}
          </button>
        </div>
      </div>
    </div>
  );
};
