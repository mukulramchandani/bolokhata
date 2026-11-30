import {
  Bell,
  Cpu,
  Moon,
  Plus,
  RefreshCw,
  Sparkles,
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
  const isPrototype = capabilities?.aiMode !== 'gemini_live';
  const storageLabel =
    capabilities?.storageMode === 'sqlite'
      ? 'SQLite'
      : capabilities?.storageMode === 'd1'
        ? 'Cloudflare D1'
        : 'Edge Demo Store';

  return (
    <header className="sticky top-0 z-20 border-b border-slate-300 bg-white/95 backdrop-blur-md transition-colors dark:border-slate-800 dark:bg-slate-900/95">
      <div className="mx-auto max-w-[1360px] px-4 py-3 lg:px-8">
        <div className="flex items-center justify-between gap-3">
          {/* Brand Identity */}
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-orange-700 shadow-sm ring-1 ring-orange-300 dark:ring-orange-500/40">
              <img src="/icon.svg" alt="BoloKhata" className="h-8 w-8 rounded-lg" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                  BoloKhata
                </h1>
                <span className="inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-700 dark:border-orange-500/35 dark:bg-orange-500/15 dark:text-orange-300">
                  {langInfo.shortLabel}
                </span>
              </div>
              <p className="truncate text-xs font-semibold text-slate-600 dark:text-slate-400">
                {shop?.name || 'Sharma Auto & Hardware'}
              </p>
            </div>
          </div>

          {/* Actions & Live Status */}
          <div className="flex shrink-0 items-center gap-2">
            {(!isOnline || queuedCount > 0) && (
              <button
                type="button"
                onClick={onSyncNow}
                disabled={!isOnline || isSyncing}
                title={
                  isOnline
                    ? 'Tap to sync queued offline voice entries'
                    : 'Offline — entries saved locally'
                }
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition ${
                  isOnline
                    ? 'border-amber-400 bg-amber-100 text-amber-900 hover:bg-amber-200 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300'
                    : 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300'
                }`}
              >
                <WifiOff className="h-3.5 w-3.5" />
                <span>
                  {isSyncing
                    ? 'Syncing…'
                    : queuedCount > 0
                      ? `${queuedCount} Queued`
                      : 'Offline'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onAddTransaction}
              className="hidden min-h-[40px] items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-orange-700 active:scale-95 dark:bg-orange-500 dark:hover:bg-orange-400 sm:inline-flex"
            >
              <Plus className="h-4 w-4" />
              <span>New Entry</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={
                theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
              }
              title={
                theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
              }
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-700 transition hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-300 dark:hover:bg-slate-700"
            >
              {theme === 'dark' ? (
                <Sun className="h-4.5 w-4.5" />
              ) : (
                <Moon className="h-4.5 w-4.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenReminders}
              aria-label="Open due udhaar reminders"
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-800 transition hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Bell className="h-5 w-5" />
              {dueTodayCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-extrabold text-white shadow-sm ring-2 ring-white dark:ring-slate-900">
                  {dueTodayCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onResetDemo}
              disabled={isResetting}
              title="Reset Demo Shop"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-100 active:scale-95 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RefreshCw
                className={`h-4 w-4 ${isResetting ? 'animate-spin text-orange-600 dark:text-orange-400' : ''}`}
              />
              <span className="hidden sm:inline">Reset</span>
            </button>
          </div>
        </div>

        {/* Sub-bar showing detected auto-language + engine mode */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>
              Auto-Voice:{' '}
              <span className="font-bold text-slate-700 dark:text-slate-200">
                {langInfo.label}
              </span>
            </span>
            {capabilities && (
              <span
                title={capabilities.statusMessage}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                  isPrototype
                    ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300'
                }`}
              >
                {isPrototype ? (
                  <Cpu className="h-2.5 w-2.5" />
                ) : (
                  <Sparkles className="h-2.5 w-2.5" />
                )}
                <span>
                  {isPrototype ? 'Prototype AI (No Key)' : 'Gemini Live'} ·{' '}
                  {storageLabel}
                </span>
              </span>
            )}
          </span>
          <span className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
            UPI: {shop?.upiId || 'sharmaauto@okicici'}
          </span>
        </div>
      </div>
    </header>
  );
}
