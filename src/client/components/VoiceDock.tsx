import {
  Loader2,
  Mic,
  PauseCircle,
  Radio,
  Square,
  Volume2,
} from 'lucide-react';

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
  keepMicOn: boolean;
  isDesktop?: boolean;
  variant?: 'sticky-mobile' | 'hero';
  onMicPress: () => void;
  onToggleKeepMicOn: () => void;
  onPauseContinuous?: () => void;
}

export function VoiceDock({
  uiState,
  audioLevel,
  disabled,
  keepMicOn,
  isDesktop = false,
  variant = 'hero',
  onMicPress,
  onToggleKeepMicOn,
  onPauseContinuous,
}: VoiceDockProps) {
  const isRecording = uiState === 'RECORDING';
  const isProcessing = uiState === 'PROCESSING';
  const isSpeaking = uiState === 'SPEAKING';

  const ringScale = isRecording ? 1 + audioLevel * 0.42 : 1;

  const { headline, subline } = (() => {
    switch (uiState) {
      case 'RECORDING':
        return {
          headline: 'Listening… Speak Now',
          subline: keepMicOn
            ? 'सुन रहा हूँ — रुकते ही एंट्री सेव होकर फिर सुनना शुरू होगा'
            : isDesktop
              ? 'सुन रहा हूँ — बात पूरी होते ही सेव हो जाएगा (या Space / बटन दबाएँ)'
              : 'सुन रहा हूँ — बात पूरी होते ही अपने आप सेव हो जाएगा (या बटन दबाएँ)',
        };
      case 'PROCESSING':
        return {
          headline: 'Saving Entry…',
          subline: 'आपकी बात समझकर खाते में लिख रहा हूँ…',
        };
      case 'SPEAKING':
        return {
          headline: 'Speaking Reply…',
          subline: keepMicOn
            ? 'जवाब बोल रहा हूँ — इसके बाद माइक फिर अपने आप चालू होगा'
            : isDesktop
              ? 'जवाब बोल रहा हूँ — रोकने के लिए Space या माइक दबाएँ'
              : 'जवाब बोल रहा हूँ — रोकने के लिए माइक दबाएँ',
        };
      case 'AWAITING_CLARIFICATION':
        return {
          headline: 'Speak Your Answer',
          subline: 'नीचे सही विकल्प दबाएँ या माइक पर बोलकर जवाब दें',
        };
      case 'UNDO_WINDOW':
        return {
          headline: isDesktop
            ? 'Entry Added · Press Space for Next Bill'
            : 'Entry Saved · Speak Next Bill',
          subline: "अगला बिल बोलें — या '550 tha' बोलकर सुधारें",
        };
      case 'ERROR':
        return {
          headline: isDesktop
            ? 'Press Space to Try Again'
            : 'Tap Mic to Try Again',
          subline: isDesktop
            ? 'Space दबाकर या माइक क्लिक करके दुबारा बोलें'
            : 'माइक दबाकर दुबारा बोलें',
        };
      case 'IDLE':
      default:
        return {
          headline: keepMicOn
            ? 'Hands-Free Mic Ready'
            : isDesktop
              ? 'Press Space to Speak Bill'
              : 'Tap Mic & Speak Bill',
          subline:
            'ग्राहक का नाम, सामान और Cash / UPI / Udhaar बोलें',
        };
    }
  })();

  const buttonColorCls = isRecording
    ? 'bg-[#DC2626] hover:bg-red-700 shadow-red-500/35'
    : isProcessing
      ? 'bg-amber-600 cursor-wait shadow-amber-500/30'
      : isSpeaking
        ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/30'
        : 'bg-[#EA580C] hover:bg-[#C2410C] shadow-orange-500/35 dark:bg-orange-500 dark:hover:bg-orange-400';

  if (variant === 'sticky-mobile') {
    return (
      <div className="pb-safe border-t-2 border-slate-300 bg-white/95 px-4 pt-2.5 shadow-2xl backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/95">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span
                className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                  isRecording
                    ? 'animate-pulse bg-red-600'
                    : keepMicOn
                      ? 'bg-emerald-500'
                      : 'bg-orange-500'
                }`}
              />
              <p className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                {headline}
              </p>
            </div>

            <button
              type="button"
              onClick={onToggleKeepMicOn}
              className={`mt-1.5 inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 text-xs font-extrabold transition ${
                keepMicOn
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-500/50 dark:bg-emerald-500/20 dark:text-emerald-300'
                  : 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              <span>Keep Mic On: {keepMicOn ? 'ON' : 'OFF'}</span>
            </button>
          </div>

          <div className="relative flex h-[72px] w-[72px] shrink-0 items-center justify-center">
            {isRecording && (
              <span
                className="animate-mic-pulse absolute inset-0 rounded-full bg-red-400/45"
                aria-hidden="true"
              />
            )}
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
              className={`relative z-10 flex h-[64px] w-[64px] items-center justify-center rounded-full text-white shadow-xl ring-4 ring-white transition active:scale-95 disabled:opacity-75 dark:ring-slate-900 ${buttonColorCls}`}
            >
              {isProcessing ? (
                <Loader2 className="h-7 w-7 animate-spin" />
              ) : isRecording ? (
                <Square className="h-6 w-6 fill-white" />
              ) : isSpeaking ? (
                <Volume2 className="h-7 w-7" />
              ) : (
                <Mic className="h-8 w-8" />
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <section
      aria-label="Voice Billing Microphone"
      className={`rounded-3xl border-2 p-5 shadow-sm transition-colors sm:p-7 ${
        isRecording
          ? 'border-red-400 bg-gradient-to-b from-red-50/70 to-white dark:border-red-500/60 dark:from-red-950/30 dark:to-slate-900'
          : keepMicOn
            ? 'border-emerald-400 bg-gradient-to-b from-emerald-50/60 to-white dark:border-emerald-500/50 dark:from-emerald-950/20 dark:to-slate-900'
            : 'border-orange-300 bg-gradient-to-b from-orange-50/70 to-white dark:border-orange-500/40 dark:bg-none dark:bg-slate-900'
      }`}
    >
      {/* Top Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-white px-3.5 py-1.5 text-xs font-extrabold text-orange-800 shadow-2xs dark:border-orange-500/35 dark:bg-slate-800 dark:text-orange-300">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              isRecording
                ? 'animate-ping bg-red-600'
                : keepMicOn
                  ? 'bg-emerald-500'
                  : 'bg-orange-500'
            }`}
          />
          <span>BoloKhata Voice Register</span>
        </div>

        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          Hindi · Kannada · Tamil · Marathi · English
        </span>
      </div>

      {/* Main Center Stage: Big Oversized Mic + Status */}
      <div className="mt-5 flex flex-col items-center text-center">
        <div className="relative flex h-[132px] w-[132px] items-center justify-center sm:h-[144px] sm:w-[144px]">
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
                  r="47"
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth="3"
                  strokeOpacity="0.5"
                />
              </svg>
            </>
          )}

          <button
            type="button"
            data-voice-mic-btn="true"
            disabled={disabled || isProcessing}
            onClick={onMicPress}
            aria-label={
              isRecording
                ? 'Stop recording'
                : isProcessing
                  ? 'Processing voice'
                  : isDesktop
                    ? 'Press Space or click to speak'
                    : 'Tap to speak'
            }
            className={`relative z-10 flex h-[108px] w-[108px] items-center justify-center rounded-full text-white shadow-2xl ring-[6px] ring-white transition active:scale-95 disabled:opacity-75 dark:ring-slate-900 sm:h-[118px] sm:w-[118px] ${buttonColorCls}`}
          >
            {isProcessing ? (
              <Loader2 className="h-12 w-12 animate-spin" />
            ) : isRecording ? (
              <Square className="h-9 w-9 fill-white" />
            ) : isSpeaking ? (
              <Volume2 className="h-12 w-12" />
            ) : (
              <Mic className="h-12 w-12" />
            )}
          </button>
        </div>

        {/* Live Sound Bars while Recording */}
        {isRecording && (
          <div
            className="mt-3 flex h-5 items-center justify-center gap-1.5"
            aria-hidden="true"
          >
            {[0.4, 0.75, 1, 0.8, 0.45].map((mult, idx) => (
              <span
                key={idx}
                className="w-1.5 rounded-full bg-red-600 transition-all duration-75 dark:bg-red-400"
                style={{
                  height: `${Math.max(6, Math.round((0.25 + audioLevel * 0.75) * mult * 22))}px`,
                }}
              />
            ))}
          </div>
        )}

        <h2
          className={`mt-3 text-xl font-extrabold tracking-tight sm:text-2xl ${
            isRecording
              ? 'text-red-700 dark:text-red-400'
              : isProcessing
                ? 'text-amber-800 dark:text-amber-300'
                : isSpeaking
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-900 dark:text-white'
          }`}
        >
          {headline}
        </h2>

        <p className="mt-1 max-w-xl text-sm font-bold text-slate-600 dark:text-slate-300 sm:text-base">
          {subline}
        </p>

        {isDesktop && (
          <div className="mt-2.5 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-100/90 px-3.5 py-1 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-200">
            <kbd className="rounded-md border border-b-2 border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] font-extrabold text-slate-900 shadow-2xs dark:border-slate-600 dark:bg-slate-900 dark:text-orange-300">
              Space
            </kbd>
            <span>
              {isRecording
                ? 'Press Space to stop & save'
                : 'Press Space anywhere to speak · Click mic also works'}
            </span>
          </div>
        )}

        {/* Continuous Hands-Free Toggle Bar */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            disabled={disabled}
            onClick={onToggleKeepMicOn}
            aria-pressed={keepMicOn}
            className={`inline-flex min-h-[50px] items-center gap-2.5 rounded-2xl border-2 px-5 py-2.5 text-sm font-extrabold shadow-xs transition active:scale-[0.98] disabled:opacity-60 ${
              keepMicOn
                ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 dark:border-emerald-500 dark:bg-emerald-600 dark:hover:bg-emerald-500'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <Radio className={`h-5 w-5 ${keepMicOn ? 'animate-pulse' : ''}`} />
            <span>
              {keepMicOn
                ? 'Keep Mic On: ON (Hands-Free)'
                : 'Keep Mic On (Hands-Free): OFF'}
            </span>
          </button>

          {keepMicOn && isRecording && onPauseContinuous && (
            <button
              type="button"
              onClick={onPauseContinuous}
              className="inline-flex min-h-[50px] items-center gap-2 rounded-2xl border-2 border-red-300 bg-red-50 px-4 py-2.5 text-sm font-extrabold text-red-800 transition hover:bg-red-100 active:scale-[0.98] dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300 dark:hover:bg-red-500/25"
            >
              <PauseCircle className="h-5 w-5" />
              <span>Pause Mic</span>
            </button>
          )}
        </div>

        <p className="mt-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
          {keepMicOn
            ? 'Hands-free active: pause speaking for 2 seconds to save a bill — mic re-opens automatically for the next customer.'
            : 'Tip: Turn on “Keep Mic On” when billing back-to-back customers without touching the phone.'}
        </p>

        {/* Simple Readable Voice Examples */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
          <span className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-800/80">
            “Raju bhai ka 450 udhaar”
          </span>
          <span className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-800/80">
            “Amit se 250 cash mila”
          </span>
          <span className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-800/80">
            “Aaj ka hisaab bata”
          </span>
        </div>
      </div>
    </section>
  );
}
