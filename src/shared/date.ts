const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30 (no DST)

const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function getIstNow(nowMs: number = Date.now()): Date {
  return new Date(nowMs + IST_OFFSET_MS);
}

export function getTodayIstIso(nowMs: number = Date.now()): string {
  const ist = getIstNow(nowMs);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysIst(isoDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) {
    return getTodayIstIso();
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month, day + days));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getIstDayName(nowMs: number = Date.now()): string {
  const ist = getIstNow(nowMs);
  return DAY_NAMES[ist.getUTCDay()];
}

export function formatRelativeTimeIst(
  timestampMs: number,
  nowMs: number = Date.now(),
): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;

  const ist = getIstNow(timestampMs);
  const day = ist.getUTCDate();
  const month = MONTH_SHORT[ist.getUTCMonth()];
  return `${day} ${month}`;
}

export function formatIstDueBadge(
  dueDateIso: string | null,
  todayIst: string = getTodayIstIso(),
): { label: string; isOverdueOrDue: boolean } | null {
  if (!dueDateIso) return null;
  if (dueDateIso < todayIst) {
    return { label: `Overdue (${formatShortIsoDate(dueDateIso)})`, isOverdueOrDue: true };
  }
  if (dueDateIso === todayIst) {
    return { label: 'Due Today', isOverdueOrDue: true };
  }
  const tomorrow = addDaysIst(todayIst, 1);
  if (dueDateIso === tomorrow) {
    return { label: 'Due Tomorrow', isOverdueOrDue: false };
  }
  return { label: `Due ${formatShortIsoDate(dueDateIso)}`, isOverdueOrDue: false };
}

export function formatShortIsoDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const month = MONTH_SHORT[monthIdx] ?? match[2];
  return `${day} ${month}`;
}
