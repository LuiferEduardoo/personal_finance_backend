import { z } from 'zod';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { asFilter, asInput, id, yearMonth } from './common-schemas';
import { defineTools } from './tool-definition';

const BUDGET_FIELDS = `
  id amount currency period spent remaining percentage exceeded
  category { id name }
`;

const INFLATION_POINT = 'period monthlyRate annualRate';

// presupuestos, gastos recurrentes e inflación
export const PLANNING_TOOLS = defineTools([
  {
    name: 'list_category_budgets',
    description:
      'Presupuestos mensuales por categoría con lo gastado en el mes (incluye subcategorías), lo que queda y si se excedió.',
    inputSchema: {
      month: yearMonth('Mes a evaluar; por defecto el actual').optional(),
    },
    scopes: [ApiScope.CATEGORIES_READ],
    document: `query ($month: String) {
      categoryBudgets(month: $month) { ${BUDGET_FIELDS} }
    }`,
    resultField: 'categoryBudgets',
    readOnly: true,
  },
  {
    name: 'set_category_budget',
    description:
      'Crea o actualiza el tope mensual de una categoría de gasto (en la moneda base del usuario).',
    inputSchema: {
      categoryId: id('la categoría de gasto'),
      amount: z.number().positive().describe('Tope mensual'),
    },
    scopes: [ApiScope.CATEGORIES_WRITE],
    document: `mutation ($input: SetCategoryBudgetInput!) {
      setCategoryBudget(input: $input) { ${BUDGET_FIELDS} }
    }`,
    variables: asInput,
    resultField: 'setCategoryBudget',
    readOnly: false,
  },
  {
    name: 'list_recurring_expenses',
    description:
      'Lista las plantillas de gastos recurrentes con su frecuencia y la próxima fecha en que se generarán.',
    inputSchema: { includeInactive: z.boolean().optional() },
    scopes: [ApiScope.RECURRING_READ],
    document: `query ($includeInactive: Boolean) {
      recurringExpenses(includeInactive: $includeInactive) {
        id description amount currency recurrence startOn nextRunOn endOn
        isActive merchant accountId categoryId
        category { id name }
        account { id name }
      }
    }`,
    resultField: 'recurringExpenses',
    readOnly: true,
  },
  {
    name: 'get_expense_inflation',
    description:
      'Variación del gasto total mes a mes y año a año (no es inflación de precios; para eso usa get_article_inflation).',
    inputSchema: {
      categoryId: id('la categoría (incluye subcategorías)').optional(),
      from: yearMonth('Mes inicial, inclusive').optional(),
      to: yearMonth('Mes final, inclusive').optional(),
    },
    scopes: [ApiScope.INFLATION_READ],
    document: `query ($filter: InflationFilterInput) {
      expenseInflation(filter: $filter) {
        averageMonthlyRate latestMonthlyRate latestAnnualRate
        points { ${INFLATION_POINT} total count }
      }
    }`,
    variables: asFilter,
    resultField: 'expenseInflation',
    readOnly: true,
  },
  {
    name: 'get_article_inflation',
    description:
      'Inflación real de precios (índice de Laspeyres sobre el precio unitario de los ítems de gasto), con desglose por artículo y por categoría.',
    inputSchema: {
      articleId: id('un artículo').optional(),
      categoryId: id('la categoría (incluye subcategorías)').optional(),
      type: z.enum(['PRODUCT', 'SERVICE', 'OTHER']).optional(),
      from: yearMonth('Mes inicial, inclusive').optional(),
      to: yearMonth('Mes final, inclusive').optional(),
    },
    scopes: [ApiScope.INFLATION_READ],
    document: `query ($filter: ArticleInflationFilterInput) {
      articleInflation(filter: $filter) {
        averageMonthlyRate latestMonthlyRate latestAnnualRate
        points { ${INFLATION_POINT} basketSize }
        categories { categoryId categoryName latestMonthlyRate latestAnnualRate }
        articles { articleId name latestMonthlyRate latestAnnualRate }
      }
    }`,
    variables: asFilter,
    resultField: 'articleInflation',
    readOnly: true,
  },
]);
