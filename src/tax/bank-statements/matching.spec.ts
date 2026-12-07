import { BankTransactionType } from './entities/bank-transaction.entity';
import {
  TransferCandidate,
  matchInternalTransfers,
  matchInvoiceLinks,
} from './matching';

const { DEBIT, CREDIT } = BankTransactionType;

function tx(
  id: string,
  accountId: string,
  date: string,
  amount: number,
  type: BankTransactionType,
): TransferCandidate {
  return { id, accountId, transactionDate: date, amount, type };
}

describe('matchInternalTransfers', () => {
  it('pairs a debit and a credit of the same amount in two own accounts', () => {
    expect(
      matchInternalTransfers([
        tx('d', 'A', '2027-03-01', 500000, DEBIT),
        tx('c', 'B', '2027-03-02', 500000, CREDIT),
      ]),
    ).toEqual([{ debitId: 'd', creditId: 'c' }]);
  });

  it('accepts exactly 2 days apart and rejects 3', () => {
    expect(
      matchInternalTransfers([
        tx('d', 'A', '2027-02-27', 100, DEBIT),
        tx('c', 'B', '2027-03-01', 100, CREDIT),
      ]),
    ).toHaveLength(1);
    expect(
      matchInternalTransfers([
        tx('d', 'A', '2027-02-26', 100, DEBIT),
        tx('c', 'B', '2027-03-01', 100, CREDIT),
      ]),
    ).toHaveLength(0);
  });

  it('ignores the same account and different amounts (to the cent)', () => {
    expect(
      matchInternalTransfers([
        tx('d', 'A', '2027-03-01', 100, DEBIT),
        tx('c', 'A', '2027-03-01', 100, CREDIT),
        tx('c2', 'B', '2027-03-01', 100.01, CREDIT),
      ]),
    ).toEqual([]);
  });

  it('with several candidates pairs one-to-one, closest date first', () => {
    const rows = [
      tx('d1', 'A', '2027-03-01', 100, DEBIT),
      tx('c-far', 'B', '2027-03-03', 100, CREDIT),
      tx('c-near', 'C', '2027-03-01', 100, CREDIT),
    ];
    expect(matchInternalTransfers(rows)).toEqual([
      { debitId: 'd1', creditId: 'c-near' },
    ]);
  });

  it('equal amounts on the same day: deterministic whatever the order', () => {
    const rows = [
      tx('d2', 'A', '2027-03-01', 100, DEBIT),
      tx('d1', 'A', '2027-03-01', 100, DEBIT),
      tx('c2', 'B', '2027-03-01', 100, CREDIT),
      tx('c1', 'B', '2027-03-01', 100, CREDIT),
    ];
    const expected = [
      { debitId: 'd1', creditId: 'c1' },
      { debitId: 'd2', creditId: 'c2' },
    ];
    expect(matchInternalTransfers(rows)).toEqual(expected);
    expect(matchInternalTransfers([...rows].reverse())).toEqual(expected);
  });
});

describe('matchInvoiceLinks', () => {
  const invoice = { id: 'inv', issueDate: '2027-04-10', totalAmount: 7980 };

  it('accepts ±1 COP and rejects more', () => {
    expect(
      matchInvoiceLinks(
        [{ id: 'd', transactionDate: '2027-04-10', amount: 7981 }],
        [invoice],
      ),
    ).toEqual([{ transactionId: 'd', invoiceId: 'inv' }]);
    expect(
      matchInvoiceLinks(
        [{ id: 'd', transactionDate: '2027-04-10', amount: 7978.99 }],
        [invoice],
      ),
    ).toEqual([]);
  });

  it('accepts exactly 3 days apart (either side) and rejects 4', () => {
    for (const date of ['2027-04-07', '2027-04-13']) {
      expect(
        matchInvoiceLinks(
          [{ id: 'd', transactionDate: date, amount: 7980 }],
          [invoice],
        ),
      ).toHaveLength(1);
    }
    expect(
      matchInvoiceLinks(
        [{ id: 'd', transactionDate: '2027-04-14', amount: 7980 }],
        [invoice],
      ),
    ).toHaveLength(0);
  });

  it('one invoice goes to the closest debit only', () => {
    const links = matchInvoiceLinks(
      [
        { id: 'late', transactionDate: '2027-04-12', amount: 7980 },
        { id: 'exact', transactionDate: '2027-04-10', amount: 7980 },
        { id: 'off', transactionDate: '2027-04-10', amount: 7980.5 },
      ],
      [invoice],
    );
    expect(links).toEqual([{ transactionId: 'exact', invoiceId: 'inv' }]);
  });
});
