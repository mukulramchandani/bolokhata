import type { DemoPresetId } from '../../shared/types';

export interface DemoPresetDefinition {
  id: DemoPresetId;
  label: string;
  sublabel: string;
  mode: 'gemini_text' | 'simulated_noise';
  textInput: string;
}

export const DEMO_PRESETS: Record<DemoPresetId, DemoPresetDefinition> = {
  hinglish_udhaar: {
    id: 'hinglish_udhaar',
    label: '1. Hinglish Udhaar',
    sublabel: 'Raju ₹450 + Monday due',
    mode: 'gemini_text',
    textInput:
      'Raju bhai ka 450 udhaar likh de, do PVC pipe aur ek valve, Monday ko yaad dilana',
  },
  kanglish_udhaar: {
    id: 'kanglish_udhaar',
    label: '2. Kanglish Udhaar',
    sublabel: 'Suresh ₹250 + Nalle due',
    mode: 'gemini_text',
    textInput:
      'Suresh-ge dedh sau cash vandhilla, 250 udhaar haaku, spark plug change, nalle reminder set maadu',
  },
  noisy_workshop: {
    id: 'noisy_workshop',
    label: '3. Noisy Workshop',
    sublabel: 'Engine noise guard test',
    mode: 'simulated_noise',
    textInput: '[Loud motorbike revving & workshop drill noise]',
  },
  spoken_correction: {
    id: 'spoken_correction',
    label: '4. Fix Amount -> ₹550',
    sublabel: 'Voice patch last entry',
    mode: 'gemini_text',
    textInput: 'Nahi, amount galat hai, 550 rupaye kar de',
  },
};
