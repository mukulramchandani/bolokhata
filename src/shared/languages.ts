import type { SupportedLocale } from './types';

export interface LocaleConfig {
  locale: SupportedLocale;
  label: string;
  shortLabel: string;
  chirpVoiceName: string;
  geminiVoiceName: string;
  noiseRetryText: string;
  silencePromptText: string;
}

export const SUPPORTED_LOCALES: Record<SupportedLocale, LocaleConfig> = {
  'hi-IN': {
    locale: 'hi-IN',
    label: 'Hindi / Hinglish',
    shortLabel: 'HI',
    chirpVoiceName: 'hi-IN-Chirp3-HD-Aoede',
    geminiVoiceName: 'Aoede',
    noiseRetryText: 'Shoor zyada hai, phone paas laakar phir se bolo.',
    silencePromptText: 'Kuch sunai nahi diya, mic dabakar phir se bolo.',
  },
  'kn-IN': {
    locale: 'kn-IN',
    label: 'Kannada / Kanglish',
    shortLabel: 'KN',
    chirpVoiceName: 'kn-IN-Chirp3-HD-Aoede',
    geminiVoiceName: 'Aoede',
    noiseRetryText: 'Gaddala jaasti ide, phone hattira ittu matte heli.',
    silencePromptText: 'Enu kelisilla, dayavittu matte heli.',
  },
  'ta-IN': {
    locale: 'ta-IN',
    label: 'Tamil / Tanglish',
    shortLabel: 'TA',
    chirpVoiceName: 'ta-IN-Chirp3-HD-Aoede',
    geminiVoiceName: 'Aoede',
    noiseRetryText: 'Saththam adhigama irukku, phone kitta vachu thirumba sollunga.',
    silencePromptText: 'Edhuvum kekkala, marubadiyum sollunga.',
  },
  'mr-IN': {
    locale: 'mr-IN',
    label: 'Marathi',
    shortLabel: 'MR',
    chirpVoiceName: 'mr-IN-Chirp3-HD-Aoede',
    geminiVoiceName: 'Aoede',
    noiseRetryText: 'Aawaj khup jast aahe, phone jawal aanun punha bola.',
    silencePromptText: 'Kahi aiku aale nahi, punha bola.',
  },
  'en-IN': {
    locale: 'en-IN',
    label: 'Indian English',
    shortLabel: 'EN',
    chirpVoiceName: 'en-IN-Chirp3-HD-Aoede',
    geminiVoiceName: 'Aoede',
    noiseRetryText: 'Too much background noise, please hold the phone closer and try again.',
    silencePromptText: 'Did not catch that, please tap the mic and speak clearly.',
  },
};

export function normalizeLocale(input?: string | null): SupportedLocale {
  if (input && input in SUPPORTED_LOCALES) {
    return input as SupportedLocale;
  }
  return 'hi-IN';
}

export function getLocaleConfig(locale?: string | null): LocaleConfig {
  return SUPPORTED_LOCALES[normalizeLocale(locale)];
}
