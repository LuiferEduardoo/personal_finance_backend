import { z } from 'zod';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { asFilter, id, isoDate } from './common-schemas';
import { defineTools } from './tool-definition';

const TRANSACTION_TYPES = [
  'BUY',
  'SELL',
  'DIVIDEND',
  'INTEREST',
  'DEPOSIT',
  'WITHDRAWAL',
  'FEE',
  'TAX',
  'SPLIT',
  'TRANSFER_IN',
  'TRANSFER_OUT',
  'CURRENCY_EXCHANGE',
] as const;

// solo lectura: las escrituras del libro van por importación o sincronización
export const INVESTMENT_TOOLS = defineTools([
  {
    name: 'list_investment_accounts',
    description: 'Lista las cuentas de inversión (una por bróker/cuenta).',
    inputSchema: { includeInactive: z.boolean().optional() },
    scopes: [ApiScope.INVESTMENTS_READ],
    document: `query ($includeInactive: Boolean) {
      investmentAccounts(includeInactive: $includeInactive) {
        id name broker currency isActive
      }
    }`,
    resultField: 'investmentAccounts',
    readOnly: true,
  },
  {
    name: 'get_portfolio_summary',
    description:
      'Resumen de la cartera en moneda base: valor de mercado, efectivo, base de costo, P&L realizado y no realizado, dividendos y rentabilidad simple.',
    inputSchema: {
      asOf: isoDate('Fecha de valoración; por defecto hoy').optional(),
    },
    scopes: [ApiScope.INVESTMENTS_READ],
    document: `query ($asOf: String) {
      portfolioSummary(asOf: $asOf) {
        asOf baseCurrency marketValue cash costBasis investedCapital
        realizedPnl unrealizedPnl dividends interest fees taxes simpleReturn
        positionsCount missingPriceCount pricesAsOf pricesStale
      }
    }`,
    resultField: 'portfolioSummary',
    readOnly: true,
  },
  {
    name: 'list_investment_positions',
    description:
      'Posiciones abiertas (o también cerradas) con cantidad, costo promedio, valor de mercado y P&L no realizado.',
    inputSchema: {
      accountId: id('la cuenta de inversión').optional(),
      instrumentId: id('el instrumento').optional(),
      asOf: isoDate('Fecha de valoración; por defecto hoy').optional(),
      includeClosed: z.boolean().optional(),
    },
    scopes: [ApiScope.INVESTMENTS_READ],
    document: `query ($filter: InvestmentPositionsFilterInput) {
      investmentPositions(filter: $filter) {
        id quantity currency averageCost costBasisBase lastPrice lastPriceOn
        marketValueBase unrealizedPnlBase unrealizedReturn
        realizedPnlToDateBase priceMissing
        account { id name broker }
        instrument { id symbol name assetClass currency }
      }
    }`,
    variables: asFilter,
    resultField: 'investmentPositions',
    readOnly: true,
  },
  {
    name: 'list_investment_transactions',
    description:
      'Libro de operaciones de inversión (compras, ventas, dividendos, depósitos...), paginado.',
    inputSchema: {
      accountId: id('la cuenta de inversión').optional(),
      instrumentId: id('el instrumento').optional(),
      from: isoDate('Desde, inclusive').optional(),
      to: isoDate('Hasta, inclusive').optional(),
      types: z.array(z.enum(TRANSACTION_TYPES)).optional(),
      limit: z.number().int().min(1).max(500).optional(),
      offset: z.number().int().min(0).optional(),
    },
    scopes: [ApiScope.INVESTMENTS_READ],
    document: `query ($filter: InvestmentTransactionsFilterInput) {
      investmentTransactions(filter: $filter) {
        id type occurredOn quantity price amount currency fee tax fxRate notes
        accountId
        instrument { id symbol name }
      }
    }`,
    variables: asFilter,
    resultField: 'investmentTransactions',
    readOnly: true,
  },
]);
