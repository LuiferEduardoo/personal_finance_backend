import { FakeBankLedger } from './__fixtures__/fake-bank-ledger';
import { persistStatement } from './bank-statement-commit';
import { BankTransactionDraft } from './dto/bank-statement-draft.dto';
import {
  BankSuggestionStatus,
  BankTransactionType,
} from './entities/bank-transaction.entity';
import { TaxTag } from './entities/tax-tag.enum';

const { DEBIT, CREDIT } = BankTransactionType;

function row(
  date: string,
  description: string,
  amount: number,
  type: BankTransactionType = DEBIT,
  errors: string[] = [],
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
    errors,
    raw: {},
  };
}

function setup() {
  const store = new FakeBankLedger();
  store.rulesList = [
    {
      id: 'g1',
      userId: null,
      keyword: 'GMF',
      taxTag: TaxTag.GMF_4X1000,
      priority: 100,
    },
  ];
  return store;
}

const statementA = [
  row('2027-01-10', 'GMF 4X1000', 400),
  row('2027-01-15', 'COMPRA CAFE', 8000),
  row('2027-01-15', 'COMPRA CAFE', 8000),
  row('2027-01-16', 'Saldo anterior', 0, DEBIT, [
    'Could not read a non-zero amount',
  ]),
];

describe('persistStatement', () => {
  it('inserts valid rows, skips rows with errors and tags by rule', async () => {
    const store = setup();
    const result = await persistStatement(store, {
      userId: 'u1',
      accountId: 'A',
      statementId: 's1',
      rows: statementA,
    });
    expect(result).toMatchObject({
      inserted: 3,
      skippedDuplicates: 0,
      skippedErrors: 1,
      ruleTagged: 1,
    });
    expect(store.transactions.map((tx) => tx.occurrenceIndex)).toEqual([
      0, 0, 1,
    ]);
    expect(store.tags).toEqual([
      { transactionId: 'tx-1', taxTag: TaxTag.GMF_4X1000, amount: 400 },
    ]);
  });

  it('is idempotent: the same rows again insert and tag nothing', async () => {
    const store = setup();
    const input = {
      userId: 'u1',
      accountId: 'A',
      statementId: 's1',
      rows: statementA,
    };
    await persistStatement(store, input);
    const again = await persistStatement(store, {
      ...input,
      statementId: 's2',
    });
    expect(again).toMatchObject({
      inserted: 0,
      skippedDuplicates: 3,
      ruleTagged: 0,
      transferSuggestions: 0,
      invoiceSuggestions: 0,
    });
    expect(store.transactions).toHaveLength(3);
    expect(store.tags).toHaveLength(1);
  });

  it('an overlapping statement only adds the new movements', async () => {
    const store = setup();
    await persistStatement(store, {
      userId: 'u1',
      accountId: 'A',
      statementId: 's1',
      rows: statementA,
    });
    const result = await persistStatement(store, {
      userId: 'u1',
      accountId: 'A',
      statementId: 's2',
      rows: [
        row('2027-01-15', 'Compra café', 8000),
        row('2027-01-15', 'COMPRA CAFE', 8000),
        row('2027-01-15', 'COMPRA CAFE', 8000),
        row('2027-01-20', 'GMF 4X1000', 400),
      ],
    });
    // the third coffee of Jan 15 is genuinely new (index 2)
    expect(result).toMatchObject({ inserted: 2, skippedDuplicates: 2 });
    expect(store.transactions).toHaveLength(5);
    expect(store.tags).toHaveLength(2);
  });

  it('suggests an internal transfer between two own accounts', async () => {
    const store = setup();
    await persistStatement(store, {
      userId: 'u1',
      accountId: 'A',
      statementId: 's1',
      rows: [row('2027-02-01', 'TRANSFERENCIA A NU', 500000, DEBIT)],
    });
    const result = await persistStatement(store, {
      userId: 'u1',
      accountId: 'B',
      statementId: 's2',
      rows: [row('2027-02-03', 'RECIBISTE DINERO', 500000, CREDIT)],
    });
    expect(result.transferSuggestions).toBe(1);
    const [debit, credit] = store.transactions;
    expect(debit.internalTransferPairId).toBe(credit.id);
    expect(credit.internalTransferPairId).toBe(debit.id);
    expect(credit.internalTransferStatus).toBe(BankSuggestionStatus.SUGGESTED);
  });

  it('does not pair a movement already paired or rejected', async () => {
    const store = setup();
    await persistStatement(store, {
      userId: 'u1',
      accountId: 'A',
      statementId: 's1',
      rows: [row('2027-02-01', 'TRANSFERENCIA', 100, DEBIT)],
    });
    store.transactions[0].internalTransferStatus =
      BankSuggestionStatus.REJECTED;
    const result = await persistStatement(store, {
      userId: 'u1',
      accountId: 'B',
      statementId: 's2',
      rows: [row('2027-02-01', 'ABONO', 100, CREDIT)],
    });
    expect(result.transferSuggestions).toBe(0);
  });

  it('suggests an invoice link for a debit matching an open invoice', async () => {
    const store = setup();
    store.invoices = [
      {
        id: 'inv-1',
        userId: 'u1',
        issueDate: '2027-04-10',
        totalAmount: 7980,
        linkedBankTransactionId: null,
      },
      {
        id: 'inv-2',
        userId: 'u1',
        issueDate: '2027-04-10',
        totalAmount: 5000,
        linkedBankTransactionId: 'other',
      },
    ];
    const result = await persistStatement(store, {
      userId: 'u1',
      accountId: 'A',
      statementId: 's1',
      rows: [
        row('2027-04-12', 'COMPRA D1', 7980.4),
        row('2027-04-11', 'COMPRA TIENDA', 5000),
      ],
    });
    expect(result.invoiceSuggestions).toBe(1);
    expect(store.transactions[0]).toMatchObject({
      linkedInvoiceId: 'inv-1',
      invoiceLinkStatus: BankSuggestionStatus.SUGGESTED,
    });
    expect(store.transactions[1].linkedInvoiceId).toBeNull();
  });

  it('never trusts the occurrence index sent by the client', async () => {
    const store = setup();
    const tampered = [
      { ...row('2027-01-15', 'COMPRA CAFE', 8000), occurrenceIndex: 7 },
      { ...row('2027-01-15', 'COMPRA CAFE', 8000), occurrenceIndex: 7 },
    ];
    const result = await persistStatement(store, {
      userId: 'u1',
      accountId: 'A',
      statementId: 's1',
      rows: tampered,
    });
    expect(result.inserted).toBe(2);
    expect(store.transactions.map((tx) => tx.occurrenceIndex)).toEqual([0, 1]);
  });
});
