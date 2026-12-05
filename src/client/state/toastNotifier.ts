// src/client/state/toastNotifier.ts
// Safe global top-floating toast bridge powered by Sonner (no-op in SSR/Vitest node env)

import { toast } from 'sonner';

export type ToastTone = 'INFO' | 'EMERALD' | 'AMBER' | 'CRIMSON';

function canUseDom(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

export const toastNotifier = {
  show(tone: ToastTone, text: string): void {
    if (!canUseDom() || !text.trim()) return;
    if (tone === 'CRIMSON') {
      toast.error(text, { duration: 4200 });
    } else if (tone === 'AMBER') {
      toast.warning(text, { duration: 3000 });
    } else if (tone === 'EMERALD') {
      toast.success(text, { duration: 2500 });
    } else {
      toast.info(text, { duration: 2400 });
    }
  },

  begin(id: string, text: string): void {
    if (!canUseDom() || !text.trim()) return;
    toast.loading(text, { id, duration: 8000 });
  },

  finish(id: string, tone: ToastTone, text: string): void {
    if (!canUseDom() || !text.trim()) return;
    if (tone === 'CRIMSON') {
      toast.error(text, { id, duration: 4200 });
    } else if (tone === 'AMBER') {
      toast.warning(text, { id, duration: 3000 });
    } else if (tone === 'EMERALD') {
      toast.success(text, { id, duration: 2500 });
    } else {
      toast.info(text, { id, duration: 2400 });
    }
  },

  dismiss(id: string): void {
    if (!canUseDom()) return;
    toast.dismiss(id);
  },
};
