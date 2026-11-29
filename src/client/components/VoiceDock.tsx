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
  onMicPress: () => void;
}

export function VoiceDock({
  uiState,
  audioLevel,
  disabled,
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
        : 'bg-[#EA580C] hover:bg-[#C2410C] shadow-orange-500/35';

  return (
    <div className="pb-safe border-t border-slate-300 bg-white/95 px-4 pt-3 backdrop-blur-md">
      <div className="flex flex-col items-center">
        <div className="relative flex h-[96px] w-[96px] items-center justify-center">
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

          {/* Hero 84x84 Thumb-First Mic CTA */}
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
            className={`relative z-10 flex h-[84px] w-[84px] items-center justify-center rounded-full text-white shadow-xl ring-4 ring-white transition active:scale-95 disabled:opacity-75 ${buttonColorCls}`}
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
          className={`mt-1 text-center text-xs font-extrabold tracking-wide ${
            isRecording
              ? 'text-red-700'
              : isProcessing
                ? 'text-amber-800'
                : isSpeaking
                  ? 'text-emerald-700'
                  : 'text-slate-700'
          }`}
        >
          {caption}
        </p>
      </div>
    </div>
  );
}
