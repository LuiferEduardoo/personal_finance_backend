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

const EXPENSE_FIELDS = `
  id description amount currency exchangeRate occurredOn merchant notes
  recurrence accountId categoryId loanId planId
  category { id name }
  account { id name }
  items {
    id description quantity unitPrice discount subtotal articleId
    article { id name }
  }
`;

const expenseItem = z.object({
  articleId: id('un artículo existente del catálogo').optional(),
  description: z.string().optional().describe('Etiqueta libre de la línea'),
  quantity: z.number().positive().optional().describe('Por defecto 1'),
  unitPrice: z.number().describe('Precio unitario'),
  discount: z.number().optional().describe('Descuento en importe'),
  discountPercent: z
    .number()
    .min(0)
    .max(100)
    .optional()
    .describe('Descuento en porcentaje; alternativa a discount'),
  newArticle: z
    .object({
      name: z.string(),
      type: z.enum(['PRODUCT', 'SERVICE', 'OTHER']).optional(),
      categoryId: id('la categoría').optional(),
      brand: z.string().optional(),
      unit: z
        .enum([
          'UNIT',
          'GRAM',
          'KILOGRAM',
          'LITER',
          'MILLILITER',
          'PACK',
          'PAIR',
          'ROLL',
          'OTHER',
        ])
        .optional(),
    })
    .optional()
    .describe('Crea el artículo en la misma línea si aún no existe'),
});

const expenseFields = {
  accountId: id('la cuenta de la que sale el gasto').optional(),
  amount: z
    .number()
    .optional()
    .describe('Requerido si no hay ítems; con ítems se calcula como su suma'),
  categoryId: id('la categoría').optional(),
  currency: z.string().length(3).optional().describe('Por defecto COP'),
  exchangeRate: z.number().positive().optional(),
  installmentCount: z
    .number()
    .int()
    .min(1)
    .max(120)
    .optional()
    .describe('Número de cuotas mensuales; por defecto 1'),
  monthlyInterestRate: z
    .number()
    .min(0)
    .optional()
    .describe('Interés mensual en decimal (0.025 = 2.5 %)'),
  items: z.array(expenseItem).optional(),
  merchant: z.string().optional(),
  notes: z.string().optional(),
  recurrence: recurrence.optional(),
};

export const EXPENSE_TOOLS = defineTools([
  {
    name: 'list_expenses',
    description:
      'Lista los gastos, del más reciente al más antiguo, con filtros opcionales por cuenta, categoría y rango de fechas.',
    inputSchema: transactionsFilter,
    scopes: [ApiScope.EXPENSES_READ],
    document: `query ($filter: TransactionsFilterInput) {
      expenses(filter: $filter) { ${EXPENSE_FIELDS} }
    }`,
    variables: asFilter,
    resultField: 'expenses',
    readOnly: true,
  },
  {
    name: 'get_expense',
    description: 'Obtiene un gasto por id, con sus ítems.',
    inputSchema: { id: id('el gasto') },
    scopes: [ApiScope.EXPENSES_READ],
    document: `query ($id: ID!) { expense(id: $id) { ${EXPENSE_FIELDS} } }`,
    resultField: 'expense',
    readOnly: true,
  },
  {
    name: 'create_expense',
    description:
      'Registra un gasto. Puede llevar ítems (artículos con precio y cantidad; el importe es su suma) o solo el importe. Con installmentCount > 1 es una compra a cuotas.',
    inputSchema: {
      description: z.string().min(1),
      occurredOn: isoDate('Fecha del gasto'),
      ...expenseFields,
    },
    scopes: [ApiScope.EXPENSES_WRITE],
    document: `mutation ($input: CreateExpenseInput!) {
      createExpense(input: $input) { ${EXPENSE_FIELDS} }
    }`,
    variables: asInput,
    resultField: 'createExpense',
    readOnly: false,
  },
  {
    name: 'update_expense',
    description:
      'Edita un gasto. Solo se cambian los campos enviados. Los pagos de créditos no se pueden editar.',
    inputSchema: {
      id: id('el gasto'),
      description: z.string().min(1).optional(),
      occurredOn: isoDate('Fecha del gasto').optional(),
      ...expenseFields,
    },
    scopes: [ApiScope.EXPENSES_WRITE],
    document: `mutation ($input: UpdateExpenseInput!) {
      updateExpense(input: $input) { ${EXPENSE_FIELDS} }
    }`,
    variables: asInput,
    resultField: 'updateExpense',
    readOnly: false,
  },
  {
    name: 'remove_expense',
    description:
      'Elimina un gasto y revierte su efecto en el saldo de la cuenta. Los pagos de créditos no se pueden borrar.',
    inputSchema: { id: id('el gasto') },
    scopes: [ApiScope.EXPENSES_WRITE],
    document: `mutation ($id: ID!) { removeExpense(id: $id) }`,
    resultField: 'removeExpense',
    readOnly: false,
    destructive: true,
  },
]);
