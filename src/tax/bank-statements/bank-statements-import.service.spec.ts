import { BadRequestException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { SpreadsheetParserService } from '../../common/tabular-import/spreadsheet-parser.service';
import { PaymentMethodType } from '../../payment-methods/entities/payment-method.entity';
import { PaymentMethod } from '../../payment-methods/entities/payment-method.entity';
import { toBankDraft } from './bank-pdf-statement.service';
import { BankPdfStatementService } from './bank-pdf-statement.service';
import {
  BankStatementsImportService,
  defaultProductType,
  sanitizeRows,
} from './bank-statements-import.service';
import {
  BankProductType,
  BankStatement,
  BankStatementStatus,
} from './entities/bank-statement.entity';
import {
  BankTransaction,
  BankTransactionType,
} from './entities/bank-transaction.entity';

function service(statement: Partial<BankStatement>) {
  const statementsRepository = {
    findOne: jest.fn().mockResolvedValue(statement),
    save: jest.fn(),
  };
  const dataSource = { transaction: jest.fn() };
  const instance = new BankStatementsImportService(
    statementsRepository as unknown as Repository<BankStatement>,
    {} as Repository<BankTransaction>,
    {} as Repository<PaymentMethod>,
    {} as SpreadsheetParserService,
    {} as BankPdfStatementService,
    dataSource as unknown as DataSource,
  );
  return { instance, dataSource, statementsRepository };
}

describe('BankStatementsImportService', () => {
  it('committing an already committed statement returns its outcome', async () => {
    const ctx = service({
      id: 's1',
      status: BankStatementStatus.COMMITTED,
      stats: {
        totalRows: 4,
        importable: 3,
        duplicates: 1,
        withErrors: 0,
        inserted: 3,
        ruleTagged: 1,
        transferSuggestions: 0,
        invoiceSuggestions: 1,
      },
    });
    await expect(ctx.instance.commit('u1', 's1')).resolves.toEqual({
      statementId: 's1',
      inserted: 3,
      skippedDuplicates: 1,
      skippedErrors: 0,
      ruleTagged: 1,
      transferSuggestions: 0,
      invoiceSuggestions: 1,
      alreadyCommitted: true,
    });
    expect(ctx.dataSource.transaction).not.toHaveBeenCalled();
  });

  it('a discarded statement cannot be committed', async () => {
    const ctx = service({ id: 's1', status: BankStatementStatus.DISCARDED });
    await expect(ctx.instance.commit('u1', 's1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('a committed statement cannot be discarded', async () => {
    const ctx = service({ id: 's1', status: BankStatementStatus.COMMITTED });
    await expect(ctx.instance.discard('u1', 's1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(ctx.statementsRepository.save).not.toHaveBeenCalled();
  });
});

describe('defaultProductType', () => {
  it('derives the product from the account type', () => {
    expect(defaultProductType(PaymentMethodType.CREDIT)).toBe(
      BankProductType.CREDIT_CARD,
    );
    expect(defaultProductType(PaymentMethodType.DIGITAL_WALLET)).toBe(
      BankProductType.WALLET,
    );
    expect(defaultProductType(PaymentMethodType.DEBIT)).toBe(
      BankProductType.SAVINGS,
    );
  });
});

describe('sanitizeRows', () => {
  it('keeps only well-typed fields from client rows', () => {
    const [row] = sanitizeRows([
      {
        rowNumber: 3,
        transactionDate: '2027-01-05',
        description: '  PAGO  ',
        amount: 10.555,
        type: 'debit',
        balanceAfter: 'x',
        occurrenceIndex: 9,
        isDuplicate: true,
        errors: [],
        extra: 'ignored',
      },
    ]);
    expect(row).toEqual({
      rowNumber: 3,
      transactionDate: '2027-01-05',
      description: 'PAGO',
      amount: 10.56,
      type: BankTransactionType.DEBIT,
      balanceAfter: null,
      occurrenceIndex: 0,
      isDuplicate: false,
      errors: [],
      raw: {},
    });
  });

  it('invalid values become null (and the row is then not importable)', () => {
    const [row] = sanitizeRows([
      { transactionDate: '05/01/2027', amount: -1, type: 'other' },
    ]);
    expect(row.transactionDate).toBeNull();
    expect(row.amount).toBeNull();
    expect(row.type).toBeNull();
  });
});

describe('toBankDraft (PDF rows)', () => {
  it('normalizes the sign and keeps the direction', () => {
    const row = toBankDraft(
      {
        date: '2027-01-05',
        description: 'COMPRA',
        amount: -12000,
        direction: 'debit',
        balance: 100000,
        institution: 'Banco X',
      },
      1,
    );
    expect(row).toMatchObject({
      amount: 12000,
      type: BankTransactionType.DEBIT,
      balanceAfter: 100000,
      errors: [],
    });
  });

  it('flags a missing date or direction', () => {
    const row = toBankDraft(
      {
        date: '05/01/2027',
        description: 'X',
        amount: 1,
        direction: null,
        balance: null,
        institution: null,
      },
      1,
    );
    expect(row.errors).toHaveLength(2);
  });
});
