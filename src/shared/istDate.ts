// src/shared/istDate.ts
// Deterministic Asia/Kolkata (IST = UTC+05:30, zero DST) business date & time helpers

export const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function toShiftedIstDate(utcMs: number): Date {
  return new Date(utcMs + IST_OFFSET_MS);
}

export function toIstDateString(utcMs: number): string {
  const d = toShiftedIstDate(utcMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentIstDate(nowMs: number = Date.now()): string {
  return toIstDateString(nowMs);
}

export function getCurrentYearMonthIst(nowMs: number = Date.now()): string {
  return toIstDateString(nowMs).slice(0, 7);
}

export function getIstHour(nowMs: number = Date.now()): number {
  return toShiftedIstDate(nowMs).getUTCHours();
}

export function parseIstDateToUtcMidnightMs(dateIst: string): number {
  const parts = dateIst.split('-').map((n) => Number(n));
  const y = parts[0] ?? 2026;
  const m = (parts[1] ?? 1) - 1;
  const d = parts[2] ?? 1;
  return Date.UTC(y, m, d) - IST_OFFSET_MS;
}

export function addDaysIst(dateIst: string, days: number): string {
  const baseMs = parseIstDateToUtcMidnightMs(dateIst) + 12 * 60 * 60 * 1000;
  return toIstDateString(baseMs + days * DAY_MS);
}

export function getIstDayOfWeekIndex(dateIst: string): number {
  const ms = parseIstDateToUtcMidnightMs(dateIst) + IST_OFFSET_MS;
  return new Date(ms).getUTCDay(); // 0=Sun..6=Sat
}

export function getIstDayOfWeekShort(dateIst: string): string {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
  return names[getIstDayOfWeekIndex(dateIst)] ?? 'Mon';
}

export function formatIstTimeLabel(utcMs: number): string {
  const d = toShiftedIstDate(utcMs);
  const h24 = d.getUTCHours();
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${min} ${suffix}`;
}

export function formatIstDateDisplay(dateIst: string): string {
  const parts = dateIst.split('-');
  if (parts.length !== 3) return dateIst;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Math.max(0, Math.min(11, Number(parts[1]) - 1));
  return `${Number(parts[2])} ${months[monthIdx]} ${parts[0]}`;
}

const WEEKDAY_PATTERNS: Array<{ dayIndex: number; regex: RegExp }> = [
  { dayIndex: 0, regex: /\b(sunday|ravi[vw]aa?r|it[vw]aa?r|ait[vw]aa?r|bhanuvara|nyayiru|ravivari)\b/i },
  { dayIndex: 1, regex: /\b(monday|som[vw]aa?r|somavara|thingal)\b/i },
  { dayIndex: 2, regex: /\b(tuesday|mangal[vw]aa?r|mangalavara|chevvai)\b/i },
  { dayIndex: 3, regex: /\b(wednesday|budh[vw]aa?r|budhavara|budhan)\b/i },
  { dayIndex: 4, regex: /\b(thursday|guru[vw]aa?r|brihaspati[vw]aa?r|guruvara|vyazhan)\b/i },
  { dayIndex: 5, regex: /\b(friday|shukra[vw]aa?r|shukravara|velli)\b/i },
  { dayIndex: 6, regex: /\b(saturday|shani[vw]aa?r|shanivara|sani)\b/i },
];

export function resolveRelativeIstDate(phrase: string, baseDateIst: string): string | null {
  const trimmed = phrase.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  const lower = trimmed.toLowerCase();
  if (/\b(aaj|today|ivattu|indru|aaje)\b/i.test(lower)) {
    return baseDateIst;
  }
  if (/\b(kal|tomorrow|nale|nalai|udya|aavti\s*kale)\b/i.test(lower)) {
    return addDaysIst(baseDateIst, 1);
  }
  if (/\b(parso|parson|day\s+after|naaliddu)\b/i.test(lower)) {
    return addDaysIst(baseDateIst, 2);
  }
  const inDaysMatch = /\b(\d{1,2})\s*(din|days?|roju|dina|naal)\b/i.exec(lower);
  if (inDaysMatch && inDaysMatch[1]) {
    const days = Number(inDaysMatch[1]);
    if (days >= 1 && days <= 90) return addDaysIst(baseDateIst, days);
  }

  const currentDow = getIstDayOfWeekIndex(baseDateIst);
  for (const entry of WEEKDAY_PATTERNS) {
    if (entry.regex.test(lower)) {
      let delta = (entry.dayIndex - currentDow + 7) % 7;
      if (delta === 0) delta = 7;
      return addDaysIst(baseDateIst, delta);
    }
  }
  return null;
}

export function resolveGallaEffectiveDateIst(
  nowMs: number,
  yesterdayReconciliationStatus: string | null | undefined,
  todayCommittedSalesCount: number
): { effectiveDateIst: string; isLateNightCarryover: boolean } {
  const todayIst = getCurrentIstDate(nowMs);
  const istHour = getIstHour(nowMs);
  if (istHour >= 0 && istHour < 4 && yesterdayReconciliationStatus === 'OPEN' && todayCommittedSalesCount === 0) {
    return {
      effectiveDateIst: addDaysIst(todayIst, -1),
      isLateNightCarryover: true,
    };
  }
  return {
    effectiveDateIst: todayIst,
    isLateNightCarryover: false,
  };
}
