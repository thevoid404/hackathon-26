export interface ParsedDhakaTimestamp {
  ms: number;
  year: number;
  month: number;
  day: number;
  hour: number;
  hourKey: string;
  dateStr: string;
}

export interface ParsedYMD {
  year: number;
  month: number;
  day: number;
}

const DHAKA_TS_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\+06:00$/;
const DATE_YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function parseDhakaTimestamp(ts: string): ParsedDhakaTimestamp | null {
  const m = DHAKA_TS_RE.exec(ts);
  if (!m) {
    return null;
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);

  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }
  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  const ms = Date.UTC(year, month - 1, day, hour, minute, second) - 6 * 3600 * 1000;
  return {
    ms,
    year,
    month,
    day,
    hour,
    hourKey: ts.slice(0, 13),
    dateStr: ts.slice(0, 10),
  };
}

export function parseDateYMD(dateStr: string): ParsedYMD | null {
  const m = DATE_YMD_RE.exec(dateStr);
  if (!m) {
    return null;
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }
  return { year, month, day };
}

export function calendarDaysBetween(
  eventDate: { year: number; month: number; day: number },
  firstSeen: { year: number; month: number; day: number },
): number {
  const utcEvent = Date.UTC(eventDate.year, eventDate.month - 1, eventDate.day);
  const utcFirst = Date.UTC(firstSeen.year, firstSeen.month - 1, firstSeen.day);
  return Math.round((utcEvent - utcFirst) / 86_400_000);
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalJson(item)).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const parts: string[] = [];
  for (const k of keys) {
    if (obj[k] !== undefined) {
      parts.push(JSON.stringify(k) + ':' + canonicalJson(obj[k]));
    }
  }
  return '{' + parts.join(',') + '}';
}

export function compareCodePoints(a: string, b: string): number {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const ca = a.codePointAt(i)!;
    const cb = b.codePointAt(j)!;
    if (ca !== cb) {
      return ca - cb;
    }
    i += ca > 0xffff ? 2 : 1;
    j += cb > 0xffff ? 2 : 1;
  }
  return (a.length - i) - (b.length - j);
}
