// namespace import, NOT default: exceljs is CommonJS (see SpreadsheetParserService)
import * as ExcelJS from 'exceljs';
import { zipSync } from 'fflate';
import {
  TaxDashboardResult,
  ThresholdIndicator,
} from '../tax-dashboard/tax-dashboard.calculator';
import { PatrimonySummary } from '../patrimony/patrimony.calculator';
import { safeFilename, uniquePath } from './file-names';

export const SHEET_NAMES = {
  summary: 'Resumen_Fiscal',
  invoices: 'Facturas_Electronicas',
  movements: 'Movimientos_Tributarios',
  patrimony: 'Patrimonio_31_Dic',
} as const;

// for the accountant: Spanish headers, like the sheet names
export const SUMMARY_HEADERS = [
  'Concepto',
  'Valor COP',
  'Valor UVT',
  'Tope UVT',
  'Tope COP',
  '% del tope',
  'Nivel',
];
export const INVOICE_HEADERS = [
  'CUFE',
  'Número',
  'Fecha de emisión',
  'NIT emisor',
  'Emisor',
  'Subtotal',
  'IVA',
  'Total',
  'Moneda',
  'Código medio de pago',
  'Pago electrónico',
  'Origen del medio de pago',
  'Clasificación',
  'Elegible 1 %',
  'Deducción 1 % (sin tope)',
];
export const MOVEMENT_HEADERS = [
  'Fecha',
  'Cuenta',
  'Descripción',
  'Tipo',
  'Valor movimiento',
  'Etiqueta tributaria',
  'Valor asignado',
  'Origen etiqueta',
];
export const PATRIMONY_HEADERS = [
  'Tipo',
  'Categoría',
  'Descripción',
  'Origen',
  'Valor automático',
  'Fecha dato automático',
  'Valor declarado',
  'Valor efectivo',
  'Notas',
  'Soportes',
];

export interface ExportInvoiceRow {
  cufe: string;
  invoiceNumber: string;
  issueDate: string;
  issuerNit: string | null;
  issuerName: string;
  subtotal: number | null;
  taxIva: number;
  totalAmount: number;
  currency: string;
  paymentMeansCode: string | null;
  isElectronicPayment: boolean | null;
  paymentSource: string;
  taxClassification: string;
  eligible: boolean;
}

export interface ExportMovementRow {
  date: string;
  account: string;
  description: string;
  type: string;
  amount: number;
  taxTag: string;
  allocated: number;
  source: string;
}

export interface ExportPatrimonyRow {
  kind: string;
  category: string;
  description: string;
  source: string;
  autoValue: number | null;
  autoAsOf: string | null;
  declaredValue: number | null;
  effectiveValue: number;
  notes: string | null;
  supports: number;
}

export interface TaxExportData {
  fiscalYear: number;
  dashboard: TaxDashboardResult;
  invoices: ExportInvoiceRow[];
  movements: ExportMovementRow[];
  patrimony: {
    status: string;
    rows: ExportPatrimonyRow[];
    summary: PatrimonySummary;
  } | null;
}

const MONEY_FORMAT = '#,##0.00';

function addSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  headers: string[],
  rows: unknown[][],
  moneyColumns: number[] = [],
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(name, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sheet.addRow(headers).font = { bold: true };
  for (const row of rows) {
    sheet.addRow(row);
  }
  headers.forEach((header, index) => {
    const column = sheet.getColumn(index + 1);
    column.width = Math.max(12, Math.min(48, header.length + 4));
    if (moneyColumns.includes(index + 1)) {
      column.numFmt = MONEY_FORMAT;
    }
  });
  return sheet;
}

const yesNo = (value: boolean | null) =>
  value === null ? 'Desconocido' : value ? 'Sí' : 'No';

function indicatorRow(label: string, indicator: ThresholdIndicator) {
  return [
    label,
    indicator.amount,
    indicator.amountUvt,
    indicator.thresholdUvt,
    indicator.thresholdAmount,
    indicator.percent,
    indicator.level,
  ];
}

function summaryRows(data: TaxExportData): unknown[][] {
  const { dashboard } = data;
  const rows: unknown[][] = [
    ['Año gravable', data.fiscalYear],
    ['UVT', dashboard.uvt ?? 'Sin configurar'],
    indicatorRow('Consignaciones bancarias', dashboard.consignaciones),
    ['  Consignaciones reales', dashboard.consignacionesReal],
    [
      '  Traslados internos confirmados',
      dashboard.consignacionesInternalTransfers,
    ],
    indicatorRow(
      'Consumos con tarjeta de crédito',
      dashboard.creditCardConsumption,
    ),
    indicatorRow('Compras y consumos', dashboard.purchases),
    ['  Compras y consumos según bancos', dashboard.purchasesBankBased],
    indicatorRow('Ingresos brutos', dashboard.grossIncome),
    [
      'Deducción 1 % facturas electrónicas',
      dashboard.invoiceDeduction.amount,
      dashboard.invoiceDeduction.amountUvt,
      dashboard.invoiceDeduction.capUvt,
      dashboard.invoiceDeduction.capAmount,
      dashboard.invoiceDeduction.percent,
      dashboard.invoiceDeduction.level,
    ],
    ['  Deducción 1 % sin tope', dashboard.invoiceDeduction.uncappedAmount],
    ['  Facturas elegibles', dashboard.invoiceDeduction.eligibleInvoices],
  ];
  for (const tag of dashboard.taxTags) {
    rows.push([`Etiqueta ${tag.taxTag}`, tag.amount, tag.amountUvt]);
    if (tag.deductibleAmount !== null && tag.deductibleAmount !== tag.amount) {
      rows.push([
        `  Deducible ${tag.taxTag}`,
        tag.deductibleAmount,
        tag.deductibleAmountUvt,
      ]);
    }
  }
  rows.push([
    'Total deducciones por etiquetas',
    dashboard.totalDeductions,
    dashboard.totalDeductionsUvt,
  ]);
  if (data.patrimony) {
    const { summary } = data.patrimony;
    rows.push(indicatorRow('Patrimonio bruto', summary.threshold));
    rows.push(['Deudas', summary.totalLiabilities]);
    rows.push(['Patrimonio líquido', summary.netPatrimony]);
  } else {
    rows.push(['Patrimonio', 'Sin foto al 31 de diciembre']);
  }
  return rows;
}

export async function buildTaxWorkbook(data: TaxExportData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();

  addSheet(
    workbook,
    SHEET_NAMES.summary,
    SUMMARY_HEADERS,
    summaryRows(data),
    [2, 5],
  ).getColumn(1).width = 40;

  const rate = data.dashboard.invoiceDeduction.rate;
  addSheet(
    workbook,
    SHEET_NAMES.invoices,
    INVOICE_HEADERS,
    data.invoices.map((invoice) => [
      invoice.cufe,
      invoice.invoiceNumber,
      invoice.issueDate,
      invoice.issuerNit,
      invoice.issuerName,
      invoice.subtotal,
      invoice.taxIva,
      invoice.totalAmount,
      invoice.currency,
      invoice.paymentMeansCode,
      yesNo(invoice.isElectronicPayment),
      invoice.paymentSource,
      invoice.taxClassification,
      invoice.eligible ? 'Sí' : 'No',
      invoice.eligible ? Math.round(invoice.totalAmount * rate * 100) / 100 : 0,
    ]),
    [6, 7, 8, 15],
  );

  addSheet(
    workbook,
    SHEET_NAMES.movements,
    MOVEMENT_HEADERS,
    data.movements.map((row) => [
      row.date,
      row.account,
      row.description,
      row.type,
      row.amount,
      row.taxTag,
      row.allocated,
      row.source,
    ]),
    [5, 7],
  );

  addSheet(
    workbook,
    SHEET_NAMES.patrimony,
    PATRIMONY_HEADERS,
    (data.patrimony?.rows ?? []).map((row) => [
      row.kind,
      row.category,
      row.description,
      row.source,
      row.autoValue,
      row.autoAsOf,
      row.declaredValue,
      row.effectiveValue,
      row.notes,
      row.supports,
    ]),
    [5, 7, 8],
  );

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export interface SupportFile {
  // folder inside the zip
  folder: string;
  // readable prefix (date, invoice number, item)
  prefix: string;
  filename: string;
  data: Uint8Array;
}

/**
 * Zip of the support files with safe, unique paths: `<folder>/<prefix>_<name>`;
 * a repeated path gets `_2`, `_3`... before the extension.
 */
export function buildSupportsZip(files: SupportFile[]): Uint8Array {
  const taken = new Set<string>();
  const entries: Record<string, Uint8Array> = {};
  for (const file of files) {
    const name = [safeFilename(file.prefix, ''), safeFilename(file.filename)]
      .filter(Boolean)
      .join('_');
    const path = uniquePath(`${safeFilename(file.folder)}/${name}`, taken);
    entries[path] = file.data;
  }
  return zipSync(entries, { level: 6 });
}
