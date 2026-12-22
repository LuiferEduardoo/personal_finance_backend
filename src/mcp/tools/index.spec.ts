import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { buildSchema, parse, validate } from 'graphql';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { MCP_TOOLS, toolsForScopes } from './index';

describe('catálogo de herramientas MCP', () => {
  it('ALL concede todo el catálogo', () => {
    expect(toolsForScopes([ApiScope.ALL])).toHaveLength(MCP_TOOLS.length);
  });

  it('solo anuncia las herramientas cuyos scopes tiene la key', () => {
    const names = toolsForScopes([ApiScope.EXPENSES_READ]).map((t) => t.name);
    expect(names).toEqual(['list_expenses', 'get_expense']);
  });

  it('lectura no implica escritura', () => {
    const names = toolsForScopes([
      ApiScope.LOANS_READ,
      ApiScope.NOTIFICATIONS_WRITE,
    ]).map((t) => t.name);
    expect(names).toContain('list_loans');
    expect(names).not.toContain('pay_loan_installment');
    expect(names).toContain('mark_notification_read');
    expect(names).not.toContain('list_notifications');
  });

  it('sin scopes conocidos no anuncia nada', () => {
    expect(toolsForScopes([])).toEqual([]);
    expect(toolsForScopes([ApiScope.MARKET_DATA_READ])).toEqual([]);
  });

  it('exige todos los scopes de la herramienta', () => {
    const tool = {
      ...MCP_TOOLS[0],
      scopes: [ApiScope.TAX_READ, ApiScope.TAX_WRITE],
    };
    expect(toolsForScopes([ApiScope.TAX_READ], [tool])).toEqual([]);
    expect(
      toolsForScopes([ApiScope.TAX_READ, ApiScope.TAX_WRITE], [tool]),
    ).toEqual([tool]);
  });

  it('nombres únicos en snake_case y metadatos coherentes', () => {
    const names = MCP_TOOLS.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    for (const tool of MCP_TOOLS) {
      expect(tool.name).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(tool.scopes.length).toBeGreaterThan(0);
      expect(tool.scopes).not.toContain(ApiScope.ALL);
      if (tool.readOnly) {
        expect(tool.destructive).toBeFalsy();
        expect(tool.document.trim()).toMatch(/^query/);
      } else {
        expect(tool.document.trim()).toMatch(/^mutation/);
      }
    }
  });

  // src/schema.gql es generado (no está en git): se valida si existe
  const schemaPath = join(__dirname, '..', '..', 'schema.gql');
  const describeIfSchema = existsSync(schemaPath) ? describe : describe.skip;

  describeIfSchema('contra src/schema.gql', () => {
    const schema = buildSchema(readFileSync(schemaPath, 'utf8'));

    it.each(MCP_TOOLS.map((tool) => [tool.name, tool] as const))(
      '%s es un documento válido y apunta a su campo raíz',
      (_name, tool) => {
        const document = parse(tool.document);
        expect(validate(schema, document)).toEqual([]);
        expect(tool.document).toContain(`${tool.resultField}`);
      },
    );
  });
});
