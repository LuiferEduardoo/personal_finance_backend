import { readFileSync } from 'fs';
import { join } from 'path';
import { Repository } from 'typeorm';
import {
  MailConnection,
  MailConnectionStatus,
} from '../../mail/entities/mail-connection.entity';
import { GmailClientService } from '../../mail/gmail/gmail-client.service';
import { MailConnectionsService } from '../../mail/mail-connections.service';
import { TaxYearConfigService } from '../tax-year-config/tax-year-config.service';
import { FakeTaxDb } from './__fixtures__/fake-db';
import {
  buildFiscalQuery,
  ElectronicInvoiceScanService,
} from './electronic-invoice-scan.service';
import { ElectronicInvoiceStoreService } from './electronic-invoice-store.service';
import { ElectronicInvoice } from './entities/electronic-invoice.entity';
import {
  TaxMailScanMessage,
  TaxMailScanStatus,
} from './entities/tax-mail-scan-message.entity';

// D1 invoice issued 2026-09-22, PaymentMeansCode 49
const D1_XML = readFileSync(
  join(
    __dirname,
    '..',
    '..',
    'mail',
    'parsing',
    '__fixtures__',
    'd1-attached-document.xml',
  ),
);

const connection = {
  id: 'conn-1',
  userId: 'user-1',
  status: MailConnectionStatus.ACTIVE,
  tokenCiphertext: Buffer.from('x'),
} as MailConnection;

function setup(options: {
  earliest?: number | null;
  messageIds?: string[];
  getInvoiceAttachments?: jest.Mock;
}) {
  const db = new FakeTaxDb();
  const earliest = options.earliest === undefined ? 2026 : options.earliest;
  const taxYears = {
    earliestFiscalYear: jest.fn().mockResolvedValue(earliest),
    findOne: jest.fn((year: number) =>
      Promise.resolve(earliest !== null && year >= earliest ? {} : null),
    ),
  };
  const store = new ElectronicInvoiceStoreService(
    db.invoicesRepository() as unknown as Repository<ElectronicInvoice>,
    taxYears as unknown as TaxYearConfigService,
  );
  const gmailClient = {
    searchMessages: jest.fn().mockResolvedValue(options.messageIds ?? ['m1']),
    getInvoiceAttachments:
      options.getInvoiceAttachments ??
      jest.fn().mockResolvedValue([
        { filename: 'fv.xml', mimeType: 'text/xml', data: D1_XML },
        {
          filename: 'fv.pdf',
          mimeType: 'application/pdf',
          data: Buffer.from('%PDF-1.4'),
        },
      ]),
  };
  const connectionsService = {
    findAll: jest.fn().mockResolvedValue([connection]),
    findActive: jest.fn().mockResolvedValue([connection]),
    gmailFor: jest.fn(() => ({})),
  };
  const scanRepository = db.scanRepository();
  const service = new ElectronicInvoiceScanService(
    scanRepository as unknown as Repository<TaxMailScanMessage>,
    gmailClient as unknown as GmailClientService,
    connectionsService as unknown as MailConnectionsService,
    store,
    taxYears as unknown as TaxYearConfigService,
  );
  return { db, service, gmailClient, connectionsService };
}

describe('buildFiscalQuery', () => {
  it('searches invoice attachments since one day before the floor', () => {
    expect(buildFiscalQuery('2027-01-01')).toBe(
      'has:attachment (filename:xml OR filename:zip OR filename:rar) after:2026/12/31',
    );
  });
});

describe('ElectronicInvoiceScanService', () => {
  it('stores the invoice of any sender without creating an expense', async () => {
    const ctx = setup({});
    const summary = await ctx.service.scanUser('user-1', '2026-01-01');

    expect(summary).toEqual({ [TaxMailScanStatus.RECORDED]: 1 });
    expect(ctx.db.invoices).toEqual([
      expect.objectContaining({
        userId: 'user-1',
        invoiceNumber: 'M2J675929',
        totalAmount: 7980,
        taxIva: 637.06,
        paymentMeansCode: '49',
        isElectronicPayment: true,
        sourceEmailId: 'm1',
        mailConnectionId: 'conn-1',
        expenseId: null,
      }),
    ]);
    expect(ctx.db.files.map((file) => file.kind)).toEqual(['xml', 'pdf']);
    expect(ctx.db.locks[0].status).toBe(TaxMailScanStatus.RECORDED);
  });

  it('is idempotent: running twice keeps one invoice and reads Gmail once', async () => {
    const ctx = setup({});
    await ctx.service.scanUser('user-1', '2026-01-01');
    const second = await ctx.service.scanUser('user-1', '2026-01-01');

    expect(second).toEqual({});
    expect(ctx.db.invoices).toHaveLength(1);
    expect(ctx.db.files).toHaveLength(2);
    expect(ctx.gmailClient.getInvoiceAttachments).toHaveBeenCalledTimes(1);
  });

  it('the same invoice in two messages is stored once', async () => {
    const ctx = setup({ messageIds: ['m1', 'm2'] });
    const summary = await ctx.service.scanUser('user-1', '2026-01-01');

    expect(summary).toEqual({
      [TaxMailScanStatus.RECORDED]: 1,
      [TaxMailScanStatus.DUPLICATE]: 1,
    });
    expect(ctx.db.invoices).toHaveLength(1);
  });

  it('invoices issued before the first fiscal year are skipped', async () => {
    const ctx = setup({ earliest: 2027 });
    const summary = await ctx.service.scanUser('user-1', '2027-01-01');

    expect(summary).toEqual({ [TaxMailScanStatus.OUT_OF_RANGE]: 1 });
    expect(ctx.db.invoices).toHaveLength(0);
    expect(ctx.db.files).toHaveLength(0);
  });

  it('a failed message is retried on the next pass', async () => {
    const getInvoiceAttachments = jest
      .fn()
      .mockRejectedValueOnce(new Error('Gmail 500'))
      .mockResolvedValue([
        { filename: 'fv.xml', mimeType: 'text/xml', data: D1_XML },
      ]);
    const ctx = setup({ getInvoiceAttachments });

    expect(await ctx.service.scanUser('user-1', '2026-01-01')).toEqual({
      [TaxMailScanStatus.FAILED]: 1,
    });
    expect(ctx.db.locks[0].error).toBe('Gmail 500');
    expect(await ctx.service.scanUser('user-1', '2026-01-01')).toEqual({
      [TaxMailScanStatus.RECORDED]: 1,
    });
    expect(ctx.db.invoices).toHaveLength(1);
  });

  it('a message without a DIAN invoice is marked and not retried', async () => {
    const getInvoiceAttachments = jest
      .fn()
      .mockResolvedValue([
        { filename: 'x.xml', mimeType: 'text/xml', data: Buffer.from('<a/>') },
      ]);
    const ctx = setup({ getInvoiceAttachments });
    await ctx.service.scanUser('user-1', '2026-01-01');
    await ctx.service.scanUser('user-1', '2026-01-01');

    expect(ctx.db.locks[0].status).toBe(TaxMailScanStatus.NO_INVOICE);
    expect(getInvoiceAttachments).toHaveBeenCalledTimes(1);
  });

  it('start rejects a fiscal year that is not configured', async () => {
    const ctx = setup({ earliest: 2027 });
    await expect(ctx.service.start('user-1', 2026)).rejects.toThrow(
      'Fiscal year 2026 is not configured',
    );
  });

  it('start returns immediately and the scan runs in the background', async () => {
    const ctx = setup({});
    let release!: (ids: string[]) => void;
    ctx.gmailClient.searchMessages.mockReturnValue(
      new Promise<string[]>((resolve) => (release = resolve)),
    );

    expect(await ctx.service.start('user-1', 2026)).toEqual({
      fiscalYear: 2026,
      state: 'started',
    });
    expect(await ctx.service.start('user-1', 2026)).toEqual({
      fiscalYear: 2026,
      state: 'already_running',
    });
    expect(ctx.db.invoices).toHaveLength(0);

    release(['m1']);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ctx.gmailClient.searchMessages).toHaveBeenCalledWith(
      {},
      buildFiscalQuery('2026-01-01'),
    );
  });

  it('the cron only looks back a week, floored to the first fiscal year', async () => {
    const ctx = setup({ earliest: 2026 });
    await ctx.service.scanAll(new Date('2026-09-30T10:00:00Z'));
    expect(ctx.gmailClient.searchMessages).toHaveBeenCalledWith(
      {},
      buildFiscalQuery('2026-09-23'),
    );

    const early = setup({ earliest: 2026 });
    await early.service.scanAll(new Date('2026-01-03T10:00:00Z'));
    expect(early.gmailClient.searchMessages).toHaveBeenCalledWith(
      {},
      buildFiscalQuery('2026-01-01'),
    );
  });
});
