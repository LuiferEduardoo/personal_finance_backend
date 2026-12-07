// Money helpers for bank movements (COP has no meaningful sub-cent amounts).

export function toCents(value: number): number {
  return Math.round(value * 100);
}

export function roundCents(value: number): number {
  return toCents(value) / 100;
}

// Whole days between two YYYY-MM-DD dates (b - a).
export function dayDiff(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round(
    (Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000,
  );
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
