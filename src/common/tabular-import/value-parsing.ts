import { toDateString } from '../date';

// How a source writes numbers and dates. Investment parser profiles and bank
// statement profiles both satisfy it structurally.
export interface ValueFormat {
  /** 'DMY' when 01/09/2026 means September 1st */
  dateOrder?: 'DMY' | 'MDY' | 'YMD';
  decimalSeparator?: '.' | ',';
}

// Parses a number written the European or the American way.
// "1.234,56" and "1,234.56" are the same number; guessing wrong shifts the
// decimal point and multiplies the amount by a thousand.
export function parseNumber(
  raw: string | undefined,
  format: ValueFormat,
): number | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  let text = String(raw).trim();
  if (!text) {
    return null;
  }
  // some sources write negatives in parentheses
  const parenthesised = /^\((.*)\)$/.exec(text);
  if (parenthesised) {
    text = `-${parenthesised[1]}`;
  }
  text = text.replace(/[^\d,.\-+]/g, '');
  if (!text || text === '-' || text === '+') {
    return null;
  }

  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    // the decimal separator is the RIGHTMOST one
    if (lastComma > lastDot) {
      text = text.replace(/\./g, '').replace(',', '.');
    } else {
      text = text.replace(/,/g, '');
    }
  } else if (lastComma >= 0) {
    const decimals = text.length - lastComma - 1;
    // "1,234" with three decimals is a thousands separator, not a decimal one
    text =
      format.decimalSeparator === ',' || decimals !== 3
        ? text.replace(',', '.')
        : text.replace(/,/g, '');
  }

  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

// Parses a date to YYYY-MM-DD honouring the source's day/month order.
// 01/09/2026 is September 1st in Europe and January 9th in the US.
export function parseDate(
  raw: string | undefined,
  format: ValueFormat,
): string | null {
  if (!raw) {
    return null;
  }
  const text = String(raw).trim();
  if (!text) {
    return null;
  }

  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) {
    return `${iso[1]}-${iso[2]}-${iso[3]}`;
  }
  // compact format (IBKR): 20260901
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (compact) {
    return `${compact[1]}-${compact[2]}-${compact[3]}`;
  }

  const parts = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/.exec(text);
  if (parts) {
    const [, a, b, c] = parts;
    const year = c.length === 2 ? `20${c}` : c;
    const order = format.dateOrder ?? 'DMY';
    const day = order === 'MDY' ? b : a;
    const month = order === 'MDY' ? a : b;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }

  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : toDateString(parsed);
}
