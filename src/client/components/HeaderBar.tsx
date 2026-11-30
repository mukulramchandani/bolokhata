import { Bell, Cpu, Plus, RefreshCw, Sparkles, WifiOff } from 'lucide-react';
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
    <header className="sticky top-0 z-20 border-b border-slate-300 bg-white/95 backdrop-blur-md">
      <div className="mx-auto max-w-[1360px] px-3.5 py-2.5 lg:px-6">
        <div className="flex items-center justify-between gap-2">
          {/* Brand Identity */}
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-orange-700 shadow-sm ring-1 ring-orange-300">
              <img src="/icon.svg" alt="BoloKhata" className="h-8 w-8 rounded-lg" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="truncate text-lg font-extrabold tracking-tight text-slate-900">
                  BoloKhata
                </h1>
                <span className="inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-700">
                  {langInfo.shortLabel}
                </span>
              </div>
              <p className="truncate text-xs font-semibold text-slate-600">
                {shop?.name || 'Sharma Auto & Hardware'}
              </p>
            </div>
          </div>

          {/* Actions & Live Status */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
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
                className={`inline-flex min-h-[40px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold transition ${
                  isOnline
                    ? 'border-amber-400 bg-amber-100 text-amber-900 hover:bg-amber-200'
                    : 'border-rose-300 bg-rose-50 text-rose-800'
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
              className="hidden min-h-[40px] items-center gap-1.5 rounded-xl bg-orange-600 px-3 text-xs font-extrabold text-white shadow-xs transition hover:bg-orange-700 active:scale-95 sm:inline-flex"
            >
              <Plus className="h-4 w-4" />
              <span>New Entry</span>
            </button>

            <button
              type="button"
              onClick={onOpenReminders}
              aria-label="Open due udhaar reminders"
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-800 transition hover:bg-slate-100 active:scale-95"
            >
              <Bell className="h-5 w-5" />
              {dueTodayCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-extrabold text-white shadow-sm ring-2 ring-white">
                  {dueTodayCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onResetDemo}
              disabled={isResetting}
              title="Reset Demo Shop"
              className="inline-flex h-10 items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 active:scale-95 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${isResetting ? 'animate-spin text-orange-600' : ''}`}
              />
              <span className="hidden sm:inline">Reset</span>
            </button>
          </div>
        </div>

        {/* Sub-bar showing detected auto-language + engine mode */}
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-semibold text-slate-500">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <span>
              Auto-Voice:{' '}
              <span className="font-bold text-slate-700">{langInfo.label}</span>
            </span>
            {capabilities && (
              <span
                title={capabilities.statusMessage}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                  isPrototype
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800'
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
          <span className="truncate font-mono text-[10px] text-slate-500">
            UPI: {shop?.upiId || 'sharmaauto@okicici'}
          </span>
        </div>
      </div>
    </header>
  );
}
