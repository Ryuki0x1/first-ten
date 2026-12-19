const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** True only for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isoToUtc(value: string): number {
  if (!isIsoDate(value)) throw new Error(`Invalid ISO date: ${value}`);
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day);
}

export function utcToIso(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

export function addDays(value: string, amount: number): string {
  return utcToIso(isoToUtc(value) + amount * DAY_MS);
}

/** Inclusive list of calendar dates from `from` through `to`. */
export function eachDate(from: string, to: string): string[] {
  const start = isoToUtc(from);
  const end = isoToUtc(to);
  if (start > end) return [];

  const dates: string[] = [];
  for (let cursor = start; cursor <= end; cursor += DAY_MS) {
    dates.push(utcToIso(cursor));
  }
  return dates;
}

export function inclusiveDayCount(from: string, to: string): number {
  return Math.round((isoToUtc(to) - isoToUtc(from)) / DAY_MS) + 1;
}
