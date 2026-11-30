import {
  Bell,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  WifiOff,
} from 'lucide-react';
import { getLocaleConfig } from '../../shared/languages';
import type {
  RuntimeCapabilities,
  ShopDTO,
  SupportedLocale,
} from '../../shared/types';

interface HeaderBarProps {
  shop: ShopDTO | null;
  capabilities: RuntimeCapabilities | null;
  detectedLanguage: SupportedLocale;
  dueTodayCount: number;
  isOnline: boolean;
  queuedCount: number;
  isSyncing: boolean;
  isResetting: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAddTransaction: () => void;
  onOpenReminders: () => void;
  onSyncNow: () => void;
  onResetDemo: () => void;
}

export function HeaderBar({
  shop,
  capabilities,
  detectedLanguage,
  dueTodayCount,
  isOnline,
  queuedCount,
  isSyncing,
  isResetting,
  theme,
  onToggleTheme,
  onAddTransaction,
  onOpenReminders,
  onSyncNow,
  onResetDemo,
}: HeaderBarProps) {
  const langInfo = getLocaleConfig(detectedLanguage);

  return (
    <header className="sticky top-0 z-20 border-b border-slate-300 bg-white/95 backdrop-blur-md transition-colors dark:border-slate-800 dark:bg-slate-900/95">
      <div className="mx-auto max-w-[1280px] px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Brand Identity */}
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-orange-700 shadow-sm ring-1 ring-orange-300 dark:ring-orange-500/40">
              <img src="/icon.svg" alt="BoloKhata" className="h-8 w-8 rounded-lg" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  BoloKhata
                </h1>
                <span className="inline-flex items-center rounded-full border border-orange-300 bg-orange-50 px-2.5 py-0.5 text-xs font-extrabold text-orange-800 dark:border-orange-500/35 dark:bg-orange-500/15 dark:text-orange-300">
                  {langInfo.shortLabel}
                </span>
              </div>
              <p className="truncate text-xs font-bold text-slate-600 dark:text-slate-300 sm:text-sm">
                {shop?.name || 'Sharma Auto & Hardware'}
                {capabilities && (
                  <span className="ml-2 font-semibold text-slate-500 dark:text-slate-400">
                    · {capabilities.aiMode === 'gemini_live' ? 'Live Voice AI' : 'Demo Mode'}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Senior-Friendly Large Touch Actions */}
          <div className="flex shrink-0 items-center gap-2">
            {(!isOnline || queuedCount > 0) && (
              <button
                type="button"
                onClick={onSyncNow}
                disabled={!isOnline || isSyncing}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-extrabold transition ${
                  isOnline
                    ? 'border-amber-400 bg-amber-100 text-amber-900 hover:bg-amber-200 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300'
                    : 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300'
                }`}
              >
                <WifiOff className="h-4 w-4" />
                <span>
                  {isSyncing
                    ? 'Syncing…'
                    : queuedCount > 0
                      ? `${queuedCount} Saved Offline`
                      : 'Offline'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onAddTransaction}
              className="hidden min-h-[44px] items-center gap-1.5 rounded-xl bg-orange-600 px-4 text-sm font-extrabold text-white shadow-xs transition hover:bg-orange-700 active:scale-95 dark:bg-orange-500 dark:hover:bg-orange-400 sm:inline-flex"
            >
              <Plus className="h-4 w-4" />
              <span>New Bill</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={
                theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
              }
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-extrabold text-slate-800 transition hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-300 dark:hover:bg-slate-700"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-4 w-4" />
                  <span className="hidden md:inline">Day</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4" />
                  <span className="hidden md:inline">Night</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenReminders}
              aria-label="Open due udhaar reminders"
              className="relative inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-extrabold text-slate-800 transition hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <Bell className="h-4.5 w-4.5" />
              <span className="hidden sm:inline">Reminders</span>
              {dueTodayCount > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-extrabold text-white">
                  {dueTodayCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onResetDemo}
              disabled={isResetting}
              title="Reset Demo Data"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-extrabold text-slate-700 transition hover:bg-slate-100 active:scale-95 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RefreshCw
                className={`h-4 w-4 ${isResetting ? 'animate-spin text-orange-600 dark:text-orange-400' : ''}`}
              />
              <span className="hidden md:inline">Reset</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
