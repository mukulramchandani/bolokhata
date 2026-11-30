import { CheckCircle2, RotateCcw, Sparkles, X } from 'lucide-react';

export interface ActionFeedback {
  id: string;
  badge: string;
  title: string;
  subtitle?: string;
  tone: 'success' | 'info' | 'warning';
  durationMs?: number;
}

interface ActionFeedbackToastProps {
  feedback: ActionFeedback | null;
  onDismiss: () => void;
}

const TONE_STYLES: Record<
  ActionFeedback['tone'],
  {
    container: string;
    iconWrap: string;
    badge: string;
    bar: string;
  }
> = {
  success: {
    container:
      'border-emerald-400/90 bg-white/95 text-slate-900 shadow-emerald-500/20 dark:border-emerald-500/60 dark:bg-slate-900/95 dark:text-white dark:shadow-emerald-500/15',
    iconWrap:
      'bg-emerald-500 text-white ring-4 ring-emerald-500/20 dark:bg-emerald-500 dark:ring-emerald-400/20',
    badge: 'text-emerald-700 dark:text-emerald-300',
    bar: 'bg-emerald-500',
  },
  info: {
    container:
      'border-sky-400/90 bg-white/95 text-slate-900 shadow-sky-500/20 dark:border-sky-500/60 dark:bg-slate-900/95 dark:text-white dark:shadow-sky-500/15',
    iconWrap:
      'bg-sky-500 text-white ring-4 ring-sky-500/20 dark:bg-sky-500 dark:ring-sky-400/20',
    badge: 'text-sky-700 dark:text-sky-300',
    bar: 'bg-sky-500',
  },
  warning: {
    container:
      'border-amber-400/90 bg-white/95 text-slate-900 shadow-amber-500/20 dark:border-amber-500/60 dark:bg-slate-900/95 dark:text-white dark:shadow-amber-500/15',
    iconWrap:
      'bg-amber-500 text-slate-950 ring-4 ring-amber-500/20 dark:bg-amber-400 dark:ring-amber-400/20',
    badge: 'text-amber-800 dark:text-amber-300',
    bar: 'bg-amber-500',
  },
};

export function ActionFeedbackToast({
  feedback,
  onDismiss,
}: ActionFeedbackToastProps) {
  if (!feedback) return null;

  const styles = TONE_STYLES[feedback.tone];
  const durationMs = feedback.durationMs ?? 3200;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed top-20 right-4 left-4 z-40 mx-auto flex max-w-md justify-center lg:top-auto lg:right-6 lg:bottom-6 lg:left-auto lg:mx-0 lg:w-full lg:max-w-sm"
    >
      <div
        key={feedback.id}
        className={`animate-feedback-pop pointer-events-auto relative w-full overflow-hidden rounded-2xl border-2 shadow-2xl backdrop-blur-md ${styles.container}`}
      >
        <div className="flex items-center gap-3.5 px-4 py-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${styles.iconWrap}`}
          >
            {feedback.tone === 'warning' ? (
              <RotateCcw className="h-5 w-5" />
            ) : feedback.tone === 'info' ? (
              <Sparkles className="h-5 w-5" />
            ) : (
              <CheckCircle2 className="h-5.5 w-5.5" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span
                className={`text-sm font-black tracking-tight uppercase ${styles.badge}`}
              >
                {feedback.badge}
              </span>
              <span className="truncate text-sm font-extrabold">
                {feedback.title}
              </span>
            </div>
            {feedback.subtitle && (
              <p className="mt-0.5 truncate text-xs font-semibold text-slate-600 dark:text-slate-300">
                {feedback.subtitle}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss feedback"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="h-1 w-full bg-slate-200/70 dark:bg-slate-800">
          <div
            className={`animate-feedback-bar h-full ${styles.bar}`}
            style={{ animationDuration: `${durationMs}ms` }}
          />
        </div>
      </div>
    </div>
  );
}
