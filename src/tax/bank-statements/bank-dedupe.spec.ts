import { assignOccurrenceIndexes, bankDedupeHash } from './bank-dedupe';
import { hashDraftRows } from './bank-statement-parsing';
import { BankTransactionDraft } from './dto/bank-statement-draft.dto';
import { BankTransactionType } from './entities/bank-transaction.entity';

function draft(
  date: string,
  description: string,
  amount: number,
  type = BankTransactionType.DEBIT,
): BankTransactionDraft {
  return {
    rowNumber: 0,
    transactionDate: date,
    description,
    amount,
    type,
    balanceAfter: null,
    occurrenceIndex: 0,
    isDuplicate: false,
    errors: [],
    raw: {},
  };
}

describe('bank dedupe', () => {
  it('numbers identical rows within a statement', () => {
    const base = {
      accountId: 'acc',
      transactionDate: '2027-01-05',
      amount: 8000,
      type: BankTransactionType.DEBIT,
    };
    const indexed = assignOccurrenceIndexes([
      { ...base, description: 'CAFE' },
      { ...base, description: 'cafe ' },
      { ...base, description: 'OTRO' },
      { ...base, description: 'CAFE' },
    ]);
    expect(indexed.map((row) => row.occurrenceIndex)).toEqual([0, 1, 0, 2]);
  });

  it('overlapping statements produce the same hashes for identical same-day rows', () => {
    // statement A: Jan 1-15 with two identical coffees on Jan 15
    const a = [
      draft('2027-01-10', 'GMF 4X1000', 400),
      draft('2027-01-15', 'COMPRA CAFE', 8000),
      draft('2027-01-15', 'COMPRA CAFE', 8000),
    ];
    // statement B: Jan 15-31, same Jan 15 rows (different formatting) + new
    const b = [
      draft('2027-01-15', 'Compra  café', 8000),
      draft('2027-01-15', 'COMPRA CAFE', 8000),
      draft('2027-01-20', 'COMPRA CAFE', 8000),
    ];
    const hashesA = new Set(hashDraftRows(a, 'acc').values());
    const hashesB = [...hashDraftRows(b, 'acc').values()];
    expect(hashesA.size).toBe(3);
    expect(hashesB.filter((hash) => hashesA.has(hash))).toHaveLength(2);
    expect(hashesA.has(hashesB[2])).toBe(false);
  });

  it('a debit and a credit with the same figure never collide', () => {
    const common = {
      accountId: 'acc',
      transactionDate: '2027-01-05',
      amount: 100,
      description: 'AJUSTE',
      occurrenceIndex: 0,
    };
    expect(
      bankDedupeHash({ ...common, type: BankTransactionType.DEBIT }),
    ).not.toBe(bankDedupeHash({ ...common, type: BankTransactionType.CREDIT }));
  });

  it('the same row in another account is a different movement', () => {
    const row = {
      transactionDate: '2027-01-05',
      amount: 100,
      description: 'X',
      type: BankTransactionType.DEBIT,
      occurrenceIndex: 0,
    };
    expect(bankDedupeHash({ ...row, accountId: 'a' })).not.toBe(
      bankDedupeHash({ ...row, accountId: 'b' }),
    );
  });

  it('rows with errors get no hash', () => {
    const bad = { ...draft('2027-01-05', 'X', 100), errors: ['boom'] };
    expect(hashDraftRows([bad], 'acc').size).toBe(0);
  });
});
