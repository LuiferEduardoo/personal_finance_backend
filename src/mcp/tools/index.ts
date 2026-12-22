import { ApiScope } from '../../common/enums/api-scope.enum';
import { ACCOUNT_TOOLS } from './accounts.tools';
import { CATALOG_TOOLS } from './catalog.tools';
import { EXPENSE_TOOLS } from './expenses.tools';
import { INCOME_TOOLS } from './incomes.tools';
import { INVESTMENT_TOOLS } from './investments.tools';
import { LOAN_TOOLS } from './loans.tools';
import { NOTIFICATION_TOOLS } from './notifications.tools';
import { PLANNING_TOOLS } from './planning.tools';
import { TAX_TOOLS } from './tax.tools';
import { McpToolDefinition } from './tool-definition';

export { McpToolDefinition } from './tool-definition';

// catálogo completo; cada entrada envuelve una operación GraphQL con @Scopes
export const MCP_TOOLS: readonly McpToolDefinition[] = [
  ...EXPENSE_TOOLS,
  ...INCOME_TOOLS,
  ...ACCOUNT_TOOLS,
  ...CATALOG_TOOLS,
  ...PLANNING_TOOLS,
  ...INVESTMENT_TOOLS,
  ...LOAN_TOOLS,
  ...NOTIFICATION_TOOLS,
  ...TAX_TOOLS,
];

/**
 * Herramientas que la API key puede usar de verdad: así `tools/list` no
 * anuncia lo que el resolver rechazaría. Es solo cortesía con el cliente; el
 * guard de GraphQL vuelve a validar los scopes en cada llamada.
 */
export function toolsForScopes(
  scopes: readonly ApiScope[],
  tools: readonly McpToolDefinition[] = MCP_TOOLS,
): McpToolDefinition[] {
  if (scopes.includes(ApiScope.ALL)) {
    return [...tools];
  }
  return tools.filter((tool) =>
    tool.scopes.every((scope) => scopes.includes(scope)),
  );
}
