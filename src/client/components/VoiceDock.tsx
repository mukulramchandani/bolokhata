import { Loader2, Mic, Square, Volume2 } from 'lucide-react';

export type VoiceUiState =
  | 'IDLE'
  | 'RECORDING'
  | 'PROCESSING'
  | 'SPEAKING'
  | 'UNDO_WINDOW'
  | 'AWAITING_CLARIFICATION'
  | 'ERROR';

interface VoiceDockProps {
  uiState: VoiceUiState;
  audioLevel: number;
  disabled: boolean;
  variant?: 'sticky-mobile' | 'desktop-card';
  onMicPress: () => void;
}

export function VoiceDock({
  uiState,
  audioLevel,
  disabled,
  variant = 'sticky-mobile',
  onMicPress,
}: VoiceDockProps) {
  const isRecording = uiState === 'RECORDING';
  const isProcessing = uiState === 'PROCESSING';
  const isSpeaking = uiState === 'SPEAKING';

  const ringScale = isRecording ? 1 + audioLevel * 0.45 : 1;

  const caption = (() => {
    switch (uiState) {
      case 'RECORDING':
        return 'Sun raha hoon… (tap to stop)';
      case 'PROCESSING':
        return 'Samajh raha hoon…';
      case 'SPEAKING':
        return 'Bol raha hoon… (tap to interrupt)';
      case 'AWAITING_CLARIFICATION':
        return 'Jawab bolo — tap & speak';
      case 'UNDO_WINDOW':
        return "Bolo — ya '550 tha' bolkar badlo";
      case 'ERROR':
        return 'Tap mic to try again';
      case 'IDLE':
      default:
        return 'Bolo — tap & speak';
    }
  })();

  const buttonColorCls = isRecording
    ? 'bg-[#DC2626] hover:bg-red-700 shadow-red-500/35'
    : isProcessing
      ? 'bg-amber-600 cursor-wait shadow-amber-500/30'
      : isSpeaking
        ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/30'
        : 'bg-[#EA580C] hover:bg-[#C2410C] shadow-orange-500/35 dark:bg-orange-500 dark:hover:bg-orange-400';

  const containerCls =
    variant === 'desktop-card'
      ? 'rounded-2xl border-[1.5px] border-slate-300 bg-gradient-to-b from-white to-orange-50/40 p-5 shadow-xs dark:border-slate-800 dark:from-slate-900 dark:to-slate-900/95'
      : 'pb-safe border-t border-slate-300 bg-white/95 px-4 pt-3 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95';

  return (
    <div className={containerCls}>
      {variant === 'desktop-card' && (
        <div className="mb-3 flex items-center justify-between text-xs font-extrabold tracking-wide text-slate-800 uppercase dark:text-slate-100">
          <span>Voice Khata Assistant</span>
          <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-[10px] font-bold text-orange-800 dark:bg-orange-500/15 dark:text-orange-300">
            5 Indian Languages
          </span>
        </div>
      )}

      <div className="flex flex-col items-center">
        <div className="relative flex h-[92px] w-[92px] items-center justify-center">
          {/* Live RMS noise / speech ring */}
          {isRecording && (
            <>
              <span
                className="animate-mic-pulse absolute inset-1 rounded-full bg-red-400/45"
                aria-hidden="true"
              />
              <svg
                viewBox="0 0 100 100"
                className="pointer-events-none absolute inset-0 h-full w-full transition-transform duration-75"
                style={{ transform: `scale(${ringScale})` }}
                aria-hidden="true"
              >
                <circle
                  cx="50"
                  cy="50"
                  r="46"
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth="3"
                  strokeOpacity="0.45"
                />
              </svg>
            </>
          )}

          {/* Hero 80x80 Thumb-First Mic CTA */}
          <button
            type="button"
            disabled={disabled || isProcessing}
            onClick={onMicPress}
            aria-label={
              isRecording
                ? 'Stop recording'
                : isProcessing
                  ? 'Processing voice'
                  : 'Tap to speak'
            }
            className={`relative z-10 flex h-[80px] w-[80px] items-center justify-center rounded-full text-white shadow-xl ring-4 ring-white transition active:scale-95 disabled:opacity-75 dark:ring-slate-900 ${buttonColorCls}`}
          >
            {isProcessing ? (
              <Loader2 className="h-9 w-9 animate-spin" />
            ) : isRecording ? (
              <Square className="h-7 w-7 fill-white" />
            ) : isSpeaking ? (
              <div className="flex items-center gap-1">
                <Volume2 className="h-7 w-7" />
              </div>
            ) : (
              <Mic className="h-9 w-9" />
            )}
          </button>
        </div>

        <p
          className={`mt-2 text-center text-xs font-extrabold tracking-wide ${
            isRecording
              ? 'text-red-700 dark:text-red-400'
              : isProcessing
                ? 'text-amber-800 dark:text-amber-300'
                : isSpeaking
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-700 dark:text-slate-200'
          }`}
        >
          {caption}
        </p>

        {variant === 'desktop-card' && (
          <p className="mt-1 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Speak customer name, items &amp; cash/UPI/udhaar — or test below.
          </p>
        )}
      </div>
    </div>
  );
}
