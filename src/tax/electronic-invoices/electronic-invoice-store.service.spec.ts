import { Repository } from 'typeorm';
import { ParsedInvoice } from '../../mail/parsing/ubl-invoice.parser';
import { TaxYearConfigService } from '../tax-year-config/tax-year-config.service';
import { FakeTaxDb } from './__fixtures__/fake-db';
import {
  ElectronicInvoiceStoreService,
  isWithinFiscalRange,
  RecordOutcome,
} from './electronic-invoice-store.service';
import { ElectronicInvoice } from './entities/electronic-invoice.entity';

const invoice: ParsedInvoice = {
  cufe: 'cufe-1',
  number: 'FE-1',
  issueDate: '2027-03-10',
  currency: 'COP',
  issuerName: 'Tienda',
  issuerNit: '900123456',
  total: 11900,
  items: [],
  subtotal: 10000,
  taxIva: 1900,
  paymentMeansCode: '48',
};

function setup(earliest: number | null = 2027) {
  const db = new FakeTaxDb();
  const taxYears = {
    earliestFiscalYear: jest.fn().mockResolvedValue(earliest),
  };
  const store = new ElectronicInvoiceStoreService(
    db.invoicesRepository() as unknown as Repository<ElectronicInvoice>,
    taxYears as unknown as TaxYearConfigService,
  );
  return { db, store };
}

describe('isWithinFiscalRange', () => {
  it('keeps invoices issued on/after Jan 1 of the earliest fiscal year', () => {
    expect(isWithinFiscalRange('2027-01-01', 2027)).toBe(true);
    expect(isWithinFiscalRange('2026-12-31', 2027)).toBe(false);
    expect(isWithinFiscalRange('2028-05-01', 2027)).toBe(true);
  });

  it('nothing is kept without a configured year or with a malformed date', () => {
    expect(isWithinFiscalRange('2027-01-01', null)).toBe(false);
    expect(isWithinFiscalRange('01/02/2027', 2027)).toBe(false);
  });
});

describe('ElectronicInvoiceStoreService.record', () => {
  it('stores the invoice with the payment means derived from its code and its files', async () => {
    const { db, store } = setup();
    const result = await store.record({
      userId: 'user-1',
      invoice,
      xml: { filename: 'fe.xml', data: Buffer.from('<xml/>') },
      pdfs: [{ filename: 'fe.pdf', data: Buffer.from('%PDF') }],
      sourceEmailId: 'gmail-1',
      mailConnectionId: 'conn-1',
    });

    expect(result.outcome).toBe(RecordOutcome.CREATED);
    expect(db.invoices).toEqual([
      expect.objectContaining({
        cufe: 'cufe-1',
        totalAmount: 11900,
        subtotal: 10000,
        taxIva: 1900,
        paymentMeansCode: '48',
        isElectronicPayment: true,
        paymentSource: 'invoice',
        expenseId: null,
      }),
    ]);
    expect(db.files.map((file) => [file.kind, file.mimeType])).toEqual([
      ['xml', 'application/xml'],
      ['pdf', 'application/pdf'],
    ]);
  });

  it('the same CUFE twice keeps one row; a later expense only links it', async () => {
    const { db, store } = setup();
    await store.record({ userId: 'user-1', invoice });
    const second = await store.record({
      userId: 'user-1',
      invoice,
      expenseId: 'expense-1',
      xml: { filename: 'fe.xml', data: Buffer.from('<xml/>') },
    });

    expect(second.outcome).toBe(RecordOutcome.EXISTING);
    expect(db.invoices).toHaveLength(1);
    expect(db.invoices[0].expenseId).toBe('expense-1');
    // files belong to whoever created the row
    expect(db.files).toHaveLength(0);
  });

  it('an existing expense link is never overwritten', async () => {
    const { db, store } = setup();
    await store.record({ userId: 'user-1', invoice, expenseId: 'expense-1' });
    await store.record({ userId: 'user-1', invoice, expenseId: 'expense-2' });
    expect(db.invoices[0].expenseId).toBe('expense-1');
  });

  it('invoices before the first fiscal year are not stored', async () => {
    const { db, store } = setup(2028);
    const result = await store.record({ userId: 'user-1', invoice });
    expect(result.outcome).toBe(RecordOutcome.OUT_OF_RANGE);
    expect(db.invoices).toHaveLength(0);
  });
});
