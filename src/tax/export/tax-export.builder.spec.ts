import * as ExcelJS from 'exceljs';
import { strFromU8, strToU8, unzipSync } from 'fflate';
import { computeTaxDashboard } from '../tax-dashboard/tax-dashboard.calculator';
import { summarizePatrimony } from '../patrimony/patrimony.calculator';
import { assertPdf } from '../patrimony/patrimony.controller';
import { safeFilename, uniquePath } from './file-names';
import {
  buildSupportsZip,
  buildTaxWorkbook,
  INVOICE_HEADERS,
  MOVEMENT_HEADERS,
  PATRIMONY_HEADERS,
  SHEET_NAMES,
  SUMMARY_HEADERS,
  TaxExportData,
} from './tax-export.builder';

const config = {
  uvt: 50000,
  declarationThresholdUvt: 1400,
  invoiceDeductionRate: 0.01,
  invoiceDeductionCapUvt: 240,
  gmfDeductibleRate: 0.5,
  alertLevels: [70, 90],
};

function exportData(): TaxExportData {
  return {
    fiscalYear: 2027,
    dashboard: computeTaxDashboard(2027, config, {
      consignacionesTotal: 1000,
      consignacionesInternal: 0,
      creditCardConsumption: 0,
      expensesLedger: 500,
      bankDebits: 0,
      eligibleInvoicesTotal: 7980,
      eligibleInvoicesCount: 1,
      taxTagTotals: { gmf_4x1000: 400 },
    }),
    invoices: [
      {
        cufe: 'abc',
        invoiceNumber: 'FE-1',
        issueDate: '2027-02-01',
        issuerNit: '900',
        issuerName: 'D1',
        subtotal: 6706,
        taxIva: 1274,
        totalAmount: 7980,
        currency: 'COP',
        paymentMeansCode: '49',
        isElectronicPayment: true,
        paymentSource: 'invoice',
        taxClassification: 'personal_1_percent',
        eligible: true,
      },
    ],
    movements: [
      {
        date: '2027-03-01',
        account: 'Ahorros',
        description: 'GMF',
        type: 'debit',
        amount: 400,
        taxTag: 'gmf_4x1000',
        allocated: 400,
        source: 'rule',
      },
    ],
    patrimony: {
      status: 'draft',
      summary: summarizePatrimony(
        [{ kind: 'asset', autoValue: 100, declaredValue: null }],
        { uvt: 50000, patrimonyThresholdUvt: 4500, alertLevels: [70, 90] },
      ),
      rows: [
        {
          kind: 'asset',
          category: 'bank_account',
          description: 'Ahorros',
          source: 'auto',
          autoValue: 100,
          autoAsOf: '2027-12-31',
          declaredValue: null,
          effectiveValue: 100,
          notes: null,
          supports: 0,
        },
      ],
    },
  };
}

const headerOf = (sheet: ExcelJS.Worksheet) =>
  (sheet.getRow(1).values as unknown[]).slice(1);

describe('buildTaxWorkbook', () => {
  it('has exactly the four sheets, with their headers and rows', async () => {
    const buffer = await buildTaxWorkbook(exportData());
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);

    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      'Resumen_Fiscal',
      'Facturas_Electronicas',
      'Movimientos_Tributarios',
      'Patrimonio_31_Dic',
    ]);
    const sheet = (name: string) => workbook.getWorksheet(name)!;
    expect(headerOf(sheet(SHEET_NAMES.summary))).toEqual(SUMMARY_HEADERS);
    expect(headerOf(sheet(SHEET_NAMES.invoices))).toEqual(INVOICE_HEADERS);
    expect(headerOf(sheet(SHEET_NAMES.movements))).toEqual(MOVEMENT_HEADERS);
    expect(headerOf(sheet(SHEET_NAMES.patrimony))).toEqual(PATRIMONY_HEADERS);

    const invoiceRow = sheet(SHEET_NAMES.invoices).getRow(2);
    expect(invoiceRow.getCell(1).value).toBe('abc');
    // 1 % of 7980
    expect(invoiceRow.getCell(15).value).toBe(79.8);
    expect(sheet(SHEET_NAMES.movements).rowCount).toBe(2);
    expect(sheet(SHEET_NAMES.patrimony).getRow(2).getCell(8).value).toBe(100);
  });

  it('still has the patrimony sheet (headers only) without a snapshot', async () => {
    const buffer = await buildTaxWorkbook({ ...exportData(), patrimony: null });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    expect(workbook.getWorksheet(SHEET_NAMES.patrimony)!.rowCount).toBe(1);
  });
});

describe('buildSupportsZip', () => {
  it('stores every file under a safe, unique path', () => {
    const zip = buildSupportsZip([
      {
        folder: 'facturas',
        prefix: '2027-02-01_FE-1',
        filename: 'invoice.xml',
        data: strToU8('<xml/>'),
      },
      {
        folder: 'facturas',
        prefix: '2027-02-01_FE-1',
        filename: 'invoice.xml',
        data: strToU8('<other/>'),
      },
      {
        folder: 'patrimonio',
        prefix: 'bank_account_Cuenta Ahorros',
        filename: '../../etc/passwd "x".pdf',
        data: strToU8('%PDF-1.4'),
      },
    ]);
    const entries = unzipSync(zip);
    expect(Object.keys(entries).sort()).toEqual([
      'facturas/2027-02-01_FE-1_invoice.xml',
      'facturas/2027-02-01_FE-1_invoice_2.xml',
      'patrimonio/bank_account_Cuenta_Ahorros_etc_passwd_x_.pdf',
    ]);
    expect(strFromU8(entries['facturas/2027-02-01_FE-1_invoice_2.xml'])).toBe(
      '<other/>',
    );
  });

  it('helpers: accents and separators are removed', () => {
    expect(safeFilename('Año/Ñandú.pdf')).toBe('Ano_Nandu.pdf');
    expect(safeFilename('')).toBe('file');
    const taken = new Set<string>();
    expect(uniquePath('a/b.pdf', taken)).toBe('a/b.pdf');
    expect(uniquePath('a/B.pdf', taken)).toBe('a/B_2.pdf');
  });
});

describe('assertPdf', () => {
  const file = (mimetype: string, content: string) =>
    ({
      mimetype,
      buffer: Buffer.from(content),
      size: content.length,
    }) as Express.Multer.File;

  it('accepts a real PDF and rejects a disguised one', () => {
    expect(() =>
      assertPdf(file('application/pdf', '%PDF-1.7 ...')),
    ).not.toThrow();
    expect(() => assertPdf(file('application/pdf', 'MZ...'))).toThrow(/PDF/);
    expect(() => assertPdf(file('image/png', '%PDF-1.7'))).toThrow(/PDF/);
    expect(() => assertPdf(undefined)).toThrow(/Missing file/);
  });
});
