import { normalizeHeader } from '../../common/tabular-import/normalize-header';
import { parseDate } from '../../common/tabular-import/value-parsing';
import { assignOccurrenceIndexes, bankDedupeHash } from './bank-dedupe';
import { BankTransactionDraft } from './dto/bank-statement-draft.dto';
import {
  BankProductType,
  BankStatementStats,
} from './entities/bank-statement.entity';
import { BankTransactionType } from './entities/bank-transaction.entity';

export const GENERIC_BANK_PROFILE = 'generic-bank';

export type BankField =
  'date' | 'description' | 'amount' | 'debit' | 'credit' | 'balance';

export type BankColumnMapping = Partial<Record<BankField, string>>;

// Usual column names of Colombian (and English-language) bank exports,
// already normalized. The order of the fields matters: debit and credit are
// resolved before the generic "valor"/"amount" so "Valor débito" never ends up
// as the signed amount column.
const BANK_COLUMNS: [BankField, string[]][] = [
  [
    'date',
    [
      'fecha',
      'fecha transaccion',
      'fecha de transaccion',
      'fecha de la transaccion',
      'fecha movimiento',
      'fecha operacion',
      'fecha de operacion',
      'date',
      'transaction date',
      'posting date',
      'booking date',
    ],
  ],
  [
    'debit',
    [
      'debito',
      'debitos',
      'valor debito',
      'cargo',
      'cargos',
      'retiro',
      'retiros',
      'salidas',
      'debit',
      'debits',
      'withdrawal',
      'withdrawals',
    ],
  ],
  [
    'credit',
    [
      'credito',
      'creditos',
      'valor credito',
      'abono',
      'abonos',
      'consignacion',
      'consignaciones',
      'deposito',
      'depositos',
      'entradas',
      'credit',
      'credits',
      'deposit',
      'deposits',
    ],
  ],
  [
    'balance',
    [
      'saldo',
      'saldo final',
      'saldo disponible',
      'nuevo saldo',
      'balance',
      'running balance',
    ],
  ],
  [
    'description',
    [
      'descripcion',
      'descripcion movimiento',
      'concepto',
      'detalle',
      'detalle movimiento',
      'movimiento',
      'transaccion',
      'description',
      'details',
      'memo',
      'narrative',
    ],
  ],
  [
    'amount',
    [
      'valor',
      'valor transaccion',
      'valor movimiento',
      'monto',
      'importe',
      'amount',
      'value',
    ],
  ],
];

export interface BankMappingDetection {
  mapping: BankColumnMapping;
  /** share of the required groups found: date, description, amount */
  confidence: number;
}

// Two passes: exact normalized names first, then a header that CONTAINS a
// known name as whole words ("Fecha de corte" -> date). A header is used once.
export function detectBankMapping(headers: string[]): BankMappingDetection {
  const normalized = headers.map((header) => ({
    header,
    norm: normalizeHeader(header),
  }));
  const used = new Set<string>();
  const mapping: BankColumnMapping = {};

  const pass = (matches: (norm: string, alias: string) => boolean) => {
    for (const [field, aliases] of BANK_COLUMNS) {
      if (mapping[field]) {
        continue;
      }
      for (const alias of aliases) {
        const found = normalized.find(
          (entry) => !used.has(entry.header) && matches(entry.norm, alias),
        );
        if (found) {
          mapping[field] = found.header;
          used.add(found.header);
          break;
        }
      }
    }
  };
  pass((norm, alias) => norm === alias);
  pass((norm, alias) => ` ${norm} `.includes(` ${alias} `));

  const groups = [
    Boolean(mapping.date),
    Boolean(mapping.description),
    Boolean(mapping.amount || mapping.debit || mapping.credit),
  ];
  return {
    mapping,
    confidence: groups.filter(Boolean).length / groups.length,
  };
}

// Colombian statements write "1.234.567,89" while others write
// "1,234,567.89", and COP amounts are often written without decimals
// ("50.000" = fifty thousand). Rules: with both separators the rightmost is
// the decimal one; a repeated separator is a thousands one; a single
// separator followed by exactly three digits is a thousands one (COP has no
// meaningful thousandths). Negatives: leading "-", trailing "-" or (...).
export function parseBankAmount(raw: string | undefined | null): number | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  let text = String(raw).trim();
  if (!text) {
    return null;
  }
  let negative = false;
  const parenthesised = /^\((.*)\)$/.exec(text);
  if (parenthesised) {
    negative = true;
    text = parenthesised[1];
  }
  text = text.replace(/[^\d,.-]/g, '');
  if (text.startsWith('-') || text.endsWith('-')) {
    negative = true;
  }
  text = text.replace(/-/g, '');
  if (!/\d/.test(text)) {
    return null;
  }

  const dots = (text.match(/\./g) ?? []).length;
  const commas = (text.match(/,/g) ?? []).length;
  let normalized = text;
  if (dots > 0 && commas > 0) {
    const decimal = text.lastIndexOf(',') > text.lastIndexOf('.') ? ',' : '.';
    const thousands = decimal === ',' ? /\./g : /,/g;
    normalized = text.replace(thousands, '').replace(decimal, '.');
  } else if (dots > 1) {
    normalized = text.replace(/\./g, '');
  } else if (commas > 1) {
    normalized = text.replace(/,/g, '');
  } else if (dots === 1 || commas === 1) {
    const separator = dots === 1 ? '.' : ',';
    const decimals = text.length - text.indexOf(separator) - 1;
    normalized =
      decimals === 3
        ? text.replace(separator, '')
        : text.replace(separator, '.');
  }

  const value = Number(normalized);
  if (!Number.isFinite(value)) {
    return null;
  }
  return negative ? -value : value;
}

const MONTHS: Record<string, number> = {
  ene: 1,
  jan: 1,
  feb: 2,
  mar: 3,
  abr: 4,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  aug: 8,
  sep: 9,
  set: 9,
  oct: 10,
  nov: 11,
  dic: 12,
  dec: 12,
};

function isoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// Day-first (Colombian) dates, plus YYYY/MM/DD and Spanish/English month
// abbreviations ("15 ENE 2027", "15-Jan-27").
export function parseBankDate(raw: string | undefined | null): string | null {
  if (!raw) {
    return null;
  }
  const text = String(raw).trim();
  if (!text) {
    return null;
  }
  const ymd = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/.exec(text);
  if (ymd) {
    return isoDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
  }
  const named = /^(\d{1,2})[\s/.-]+([a-zA-Z]{3,})\.?[\s/.-]+(\d{2,4})/.exec(
    text,
  );
  if (named) {
    const month = MONTHS[named[2].slice(0, 3).toLowerCase()];
    if (!month) {
      return null;
    }
    const year =
      named[3].length === 2 ? 2000 + Number(named[3]) : Number(named[3]);
    return isoDate(year, month, Number(named[1]));
  }
  const parsed = parseDate(text, { dateOrder: 'DMY' });
  if (!parsed || !/^\d{4}-\d{2}-\d{2}$/.test(parsed)) {
    return null;
  }
  const [y, m, d] = parsed.split('-').map(Number);
  return isoDate(y, m, d);
}

// Sign convention of a single signed amount column. Savings/checking/wallet
// statements write money out as negative; credit card statements write
// charges as positive and payments as negative.
export function typeFromSignedAmount(
  signed: number,
  productType: BankProductType,
): BankTransactionType {
  if (productType === BankProductType.CREDIT_CARD) {
    return signed > 0 ? BankTransactionType.DEBIT : BankTransactionType.CREDIT;
  }
  return signed < 0 ? BankTransactionType.DEBIT : BankTransactionType.CREDIT;
}

function nonZero(value: number | null): value is number {
  return value !== null && value !== 0;
}

export function buildBankRow(
  raw: Record<string, string>,
  rowNumber: number,
  mapping: BankColumnMapping,
  productType: BankProductType,
): BankTransactionDraft {
  const get = (field: BankField): string | undefined => {
    const header = mapping[field];
    return header ? raw[header] : undefined;
  };
  const errors: string[] = [];

  const transactionDate = parseBankDate(get('date'));
  if (!transactionDate) {
    errors.push('Could not read the date');
  }
  const description = (get('description') ?? '').replace(/\s+/g, ' ').trim();
  if (!description) {
    errors.push('Missing description');
  }

  let amount: number | null = null;
  let type: BankTransactionType | null = null;
  const debit = parseBankAmount(get('debit'));
  const credit = parseBankAmount(get('credit'));
  if (nonZero(debit) && nonZero(credit)) {
    errors.push('The row has both a debit and a credit');
  } else if (nonZero(debit)) {
    amount = Math.abs(debit);
    type = BankTransactionType.DEBIT;
  } else if (nonZero(credit)) {
    amount = Math.abs(credit);
    type = BankTransactionType.CREDIT;
  } else {
    const signed = parseBankAmount(get('amount'));
    if (nonZero(signed)) {
      amount = Math.abs(signed);
      type = typeFromSignedAmount(signed, productType);
    }
  }
  if (amount === null && errors.length === 0) {
    errors.push('Could not read a non-zero amount');
  }

  return {
    rowNumber,
    transactionDate,
    description: description || null,
    amount: amount === null ? null : Math.round(amount * 100) / 100,
    type,
    balanceAfter: parseBankAmount(get('balance')),
    occurrenceIndex: 0,
    isDuplicate: false,
    errors,
    raw,
  };
}

export function isImportable(row: BankTransactionDraft): boolean {
  return (
    row.errors.length === 0 &&
    row.transactionDate !== null &&
    row.description !== null &&
    row.amount !== null &&
    row.amount > 0 &&
    row.type !== null
  );
}

// Assigns the occurrence indexes over the valid rows (file order) and returns
// the dedupe hash of each one.
export function hashDraftRows(
  rows: BankTransactionDraft[],
  accountId: string,
): Map<BankTransactionDraft, string> {
  const valid = rows.filter(isImportable);
  const indexed = assignOccurrenceIndexes(
    valid.map((row) => ({
      accountId,
      transactionDate: row.transactionDate!,
      amount: row.amount!,
      type: row.type!,
      description: row.description!,
      row,
    })),
  );
  const hashes = new Map<BankTransactionDraft, string>();
  for (const entry of indexed) {
    entry.row.occurrenceIndex = entry.occurrenceIndex;
    hashes.set(entry.row, bankDedupeHash(entry));
  }
  return hashes;
}

export function summarizeDraft(
  rows: BankTransactionDraft[],
): BankStatementStats {
  return {
    totalRows: rows.length,
    importable: rows.filter((row) => isImportable(row) && !row.isDuplicate)
      .length,
    duplicates: rows.filter((row) => row.isDuplicate).length,
    withErrors: rows.filter((row) => !isImportable(row)).length,
  };
}

export function draftPeriod(
  rows: BankTransactionDraft[],
): [string | null, string | null] {
  const dates = rows
    .filter(isImportable)
    .map((row) => row.transactionDate!)
    .sort();
  return [dates[0] ?? null, dates[dates.length - 1] ?? null];
}
