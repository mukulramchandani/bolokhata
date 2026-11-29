import type { CustomerDTO } from '../../shared/types';

const HONORIFICS = new Set([
  'bhai',
  'bhaiya',
  'ji',
  'anna',
  'saheb',
  'sahab',
  'sir',
  'dada',
  'didi',
  'garu',
  'avare',
  'kaka',
  'chacha',
  'mama',
]);

export function normalizeIndianName(raw: string): string {
  const cleaned = (raw || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim();

  if (!cleaned) return '';

  const tokens = cleaned
    .split(/\s+/)
    .filter((tok) => tok.length > 0 && !HONORIFICS.has(tok));

  const base = (tokens.length > 0 ? tokens : cleaned.split(/\s+/)).join(' ');

  return base
    .replace(/ksh/g, 'x')
    .replace(/sh/g, 's')
    .replace(/ph/g, 'f')
    .replace(/v/g, 'w')
    .replace(/z/g, 'j')
    .replace(/(.)\1+/g, '$1')
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        curr[j - 1] + 1,
        prev[j] + 1,
        prev[j - 1] + cost,
      );
    }
    for (let j = 0; j <= b.length; j++) {
      prev[j] = curr[j];
    }
  }

  return prev[b.length];
}

export function similarityScore(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  const dist = levenshteinDistance(a, b);
  return Math.max(0, 1 - dist / maxLen);
}

export interface CustomerMatchResult {
  exactMatch: CustomerDTO | null;
  ambiguousCandidates: CustomerDTO[];
}

export function matchCustomer(
  spokenName: string | null | undefined,
  customers: CustomerDTO[],
): CustomerMatchResult {
  const rawInput = (spokenName || '').trim().toLowerCase();
  const normInput = normalizeIndianName(spokenName || '');

  if (!rawInput && !normInput) {
    return { exactMatch: null, ambiguousCandidates: [] };
  }

  const scored = customers
    .map((customer) => {
      const candidates = [customer.displayName, ...customer.aliases];
      let best = 0;

      for (const cand of candidates) {
        const rawCand = cand.trim().toLowerCase();
        const normCand = normalizeIndianName(cand);

        let rawScore = rawInput && rawCand ? similarityScore(rawInput, rawCand) : 0;
        let normScore = normInput && normCand ? similarityScore(normInput, normCand) : 0;

        if (rawInput.length >= 3 && rawCand.startsWith(rawInput)) {
          rawScore = Math.max(rawScore, 0.72);
        }
        if (normInput.length >= 3 && normCand.startsWith(normInput)) {
          normScore = Math.max(normScore, 0.72);
        }

        best = Math.max(best, rawScore, normScore);
      }

      return { customer, score: best };
    })
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return { exactMatch: null, ambiguousCandidates: [] };
  }

  const top = scored[0];
  const second = scored[1];
  const gap = second ? top.score - second.score : 1;

  if (top.score >= 0.86 && gap >= 0.12) {
    return { exactMatch: top.customer, ambiguousCandidates: [] };
  }

  if (top.score >= 0.65 && second && second.score >= 0.65 && gap < 0.12) {
    return {
      exactMatch: null,
      ambiguousCandidates: [top.customer, second.customer],
    };
  }

  if (top.score >= 0.86 && (!second || second.score < 0.65)) {
    return { exactMatch: top.customer, ambiguousCandidates: [] };
  }

  return { exactMatch: null, ambiguousCandidates: [] };
}
