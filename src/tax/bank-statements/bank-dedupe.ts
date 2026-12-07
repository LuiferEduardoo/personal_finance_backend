import { createHash } from 'crypto';
import { normalizeHeader } from '../../common/tabular-import/normalize-header';
import { BankTransactionType } from './entities/bank-transaction.entity';

export interface BankDedupeInput {
  accountId: string;
  transactionDate: string;
  amount: number;
  type: BankTransactionType;
  description: string;
  occurrenceIndex: number;
}

// Descriptions arrive with different spacing, case and punctuation from CSV,
// XLSX and PDF; only letters and digits identify the movement.
export function normalizeDescription(description: string): string {
  return normalizeHeader(description);
}

// The amount enters signed (debit negative) so a debit and a credit with the
// same figure, date and text never collide.
function naturalKey(input: Omit<BankDedupeInput, 'occurrenceIndex'>): string {
  const signed =
    input.type === BankTransactionType.DEBIT ? -input.amount : input.amount;
  return [
    input.accountId,
    input.transactionDate,
    signed.toFixed(2),
    normalizeDescription(input.description),
  ].join('|');
}

export function bankDedupeHash(input: BankDedupeInput): string {
  return createHash('sha256')
    .update(`${naturalKey(input)}|${input.occurrenceIndex}`)
    .digest('hex');
}

// Numbers identical rows within ONE statement 0, 1, 2... in file order, like
// the occurrenceIndex of investment transactions. Two identical coffees on the
// same day stay two movements, and the same two rows in an overlapping
// statement get the same indexes, hence the same hashes.
export function assignOccurrenceIndexes<
  T extends Omit<BankDedupeInput, 'occurrenceIndex'>,
>(rows: T[]): (T & { occurrenceIndex: number })[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const key = naturalKey(row);
    const index = seen.get(key) ?? 0;
    seen.set(key, index + 1);
    return { ...row, occurrenceIndex: index };
  });
}
