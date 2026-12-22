import { z } from 'zod';
import { ApiScope } from '../../common/enums/api-scope.enum';
import {
  asFilter,
  asInput,
  id,
  isoDate,
  recurrence,
  transactionsFilter,
} from './common-schemas';
import { defineTools } from './tool-definition';

const INCOME_FIELDS = `
  id description amount currency exchangeRate occurredOn source notes
  recurrence accountId categoryId
  category { id name }
  account { id name }
`;

const incomeFields = {
  accountId: id('la cuenta a la que entra el ingreso').optional(),
  categoryId: id('la categoría').optional(),
  currency: z.string().length(3).optional().describe('Por defecto COP'),
  exchangeRate: z.number().positive().optional(),
  notes: z.string().optional(),
  recurrence: recurrence.optional(),
  source: z.string().optional().describe('Origen del ingreso'),
};

export const INCOME_TOOLS = defineTools([
  {
    name: 'list_incomes',
    description:
      'Lista los ingresos con filtros opcionales por cuenta, categoría y rango de fechas.',
    inputSchema: transactionsFilter,
    scopes: [ApiScope.INCOMES_READ],
    document: `query ($filter: TransactionsFilterInput) {
      incomes(filter: $filter) { ${INCOME_FIELDS} }
    }`,
    variables: asFilter,
    resultField: 'incomes',
    readOnly: true,
  },
  {
    name: 'get_income',
    description: 'Obtiene un ingreso por id.',
    inputSchema: { id: id('el ingreso') },
    scopes: [ApiScope.INCOMES_READ],
    document: `query ($id: ID!) { income(id: $id) { ${INCOME_FIELDS} } }`,
    resultField: 'income',
    readOnly: true,
  },
  {
    name: 'create_income',
    description: 'Registra un ingreso; suma al saldo de la cuenta destino.',
    inputSchema: {
      description: z.string().min(1),
      amount: z.number().positive(),
      occurredOn: isoDate('Fecha del ingreso'),
      ...incomeFields,
    },
    scopes: [ApiScope.INCOMES_WRITE],
    document: `mutation ($input: CreateIncomeInput!) {
      createIncome(input: $input) { ${INCOME_FIELDS} }
    }`,
    variables: asInput,
    resultField: 'createIncome',
    readOnly: false,
  },
  {
    name: 'update_income',
    description: 'Edita un ingreso. Solo se cambian los campos enviados.',
    inputSchema: {
      id: id('el ingreso'),
      description: z.string().min(1).optional(),
      amount: z.number().positive().optional(),
      occurredOn: isoDate('Fecha del ingreso').optional(),
      ...incomeFields,
    },
    scopes: [ApiScope.INCOMES_WRITE],
    document: `mutation ($input: UpdateIncomeInput!) {
      updateIncome(input: $input) { ${INCOME_FIELDS} }
    }`,
    variables: asInput,
    resultField: 'updateIncome',
    readOnly: false,
  },
  {
    name: 'remove_income',
    description: 'Elimina un ingreso y revierte su efecto en el saldo.',
    inputSchema: { id: id('el ingreso') },
    scopes: [ApiScope.INCOMES_WRITE],
    document: `mutation ($id: ID!) { removeIncome(id: $id) }`,
    resultField: 'removeIncome',
    readOnly: false,
    destructive: true,
  },
]);
