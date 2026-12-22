import { z } from 'zod';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { asFilter } from './common-schemas';
import { defineTools } from './tool-definition';

const INDICATOR =
  'metric amount amountUvt thresholdUvt thresholdAmount percent level';

const fiscalYear = z
  .number()
  .int()
  .min(2000)
  .max(2100)
  .describe('Año gravable');

export const TAX_TOOLS = defineTools([
  {
    name: 'get_tax_dashboard',
    description:
      'Tablero de topes para la declaración de renta de un año gravable: consignaciones, consumos con tarjeta, compras, ingresos brutos, deducción por factura electrónica y etiquetas tributarias, en COP y UVT.',
    inputSchema: { fiscalYear },
    scopes: [ApiScope.TAX_READ],
    document: `query ($fiscalYear: Int!) {
      taxDashboard(fiscalYear: $fiscalYear) {
        fiscalYear uvt uvtMissing
        consignaciones { ${INDICATOR} }
        consignacionesReal consignacionesInternalTransfers
        creditCardConsumption { ${INDICATOR} }
        purchases { ${INDICATOR} }
        purchasesBankBased
        grossIncome { ${INDICATOR} }
        invoiceDeduction {
          amount amountUvt uncappedAmount capAmount capUvt rate
          eligibleInvoices eligibleTotal percent level
        }
        taxTags { taxTag amount deductibleAmount }
        totalDeductions totalDeductionsUvt
      }
    }`,
    resultField: 'taxDashboard',
    readOnly: true,
  },
  {
    name: 'list_electronic_invoices',
    description:
      'Lista las facturas electrónicas DIAN registradas (espejo fiscal), con filtros por año, mes, NIT del emisor, clasificación y elegibilidad para la deducción del 1 %.',
    inputSchema: {
      fiscalYear: fiscalYear.optional(),
      month: z
        .number()
        .int()
        .min(1)
        .max(12)
        .optional()
        .describe('Mes 1-12; requiere fiscalYear'),
      issuerNit: z.string().optional(),
      eligibleFor1Percent: z.boolean().optional(),
      classification: z
        .enum(['PERSONAL_1_PERCENT', 'BUSINESS_DEDUCTIBLE', 'NON_DEDUCTIBLE'])
        .optional(),
      limit: z.number().int().min(1).max(200).optional(),
      offset: z.number().int().min(0).optional(),
    },
    scopes: [ApiScope.TAX_READ],
    document: `query ($filter: ElectronicInvoicesFilterInput) {
      electronicInvoices(filter: $filter) {
        id cufe invoiceNumber issueDate issuerName issuerNit currency
        subtotal taxIva totalAmount isElectronicPayment paymentMeansCode
        taxClassification eligibleFor1Percent expenseId
      }
    }`,
    variables: asFilter,
    resultField: 'electronicInvoices',
    readOnly: true,
  },
]);
