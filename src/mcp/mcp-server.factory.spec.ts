import { Logger } from '@nestjs/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ApiScope } from '../common/enums/api-scope.enum';
import {
  createMcpServer,
  GraphqlExecute,
  runTool,
  toToolResult,
} from './mcp-server.factory';
import { MCP_TOOLS } from './tools';

const tool = (name: string) => MCP_TOOLS.find((t) => t.name === name);

describe('toToolResult', () => {
  it('devuelve el campo raíz como JSON', () => {
    const result = toToolResult(
      { data: { expenses: [{ id: '1', amount: 10 }] } },
      'expenses',
    );
    expect(result.isError).toBeUndefined();
    expect(JSON.parse((result.content[0] as { text: string }).text)).toEqual([
      { id: '1', amount: 10 },
    ]);
  });

  it('los errores GraphQL (p. ej. scopes) son isError con su mensaje', () => {
    const result = toToolResult(
      {
        data: null,
        errors: [
          {
            message:
              'La API key no tiene los permisos requeridos: expenses:write',
            extensions: { code: 'FORBIDDEN' },
          },
          { message: 'Otro error' },
        ],
      },
      'createExpense',
    );
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      {
        type: 'text',
        text: '[FORBIDDEN] La API key no tiene los permisos requeridos: expenses:write\nOtro error',
      },
    ]);
  });
});

describe('runTool', () => {
  it('envía los argumentos como input de la mutation', async () => {
    const execute = jest.fn().mockResolvedValue({ data: { createIncome: {} } });
    await runTool(
      tool('create_income'),
      { description: 'Sueldo', amount: 1, occurredOn: '2026-01-01' },
      execute,
    );
    expect(execute).toHaveBeenCalledWith(
      expect.stringContaining('createIncome'),
      { input: { description: 'Sueldo', amount: 1, occurredOn: '2026-01-01' } },
    );
  });

  it('un fallo inesperado no se propaga como error de protocolo', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const execute = jest.fn().mockRejectedValue(new Error('boom'));
    const result = await runTool(tool('list_loans'), {}, execute);
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain('boom');
  });
});

describe('createMcpServer', () => {
  async function connect(scopes: ApiScope[], execute: GraphqlExecute) {
    const server = createMcpServer(scopes, execute);
    const client = new Client({ name: 'test', version: '1.0.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);
    return { client, server };
  }

  it('tools/list solo trae lo permitido, con anotaciones', async () => {
    const { client, server } = await connect(
      [ApiScope.EXPENSES_READ, ApiScope.EXPENSES_WRITE],
      jest.fn(),
    );
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        'create_expense',
        'get_expense',
        'list_expenses',
        'remove_expense',
        'update_expense',
      ].sort(),
    );
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName.list_expenses.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
    });
    expect(byName.remove_expense.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
    });
    expect(byName.create_expense.inputSchema.required).toEqual(
      expect.arrayContaining(['description', 'occurredOn']),
    );
    await Promise.all([client.close(), server.close()]);
  });

  it('tools/call ejecuta la operación y mapea los errores a isError', async () => {
    const execute = jest.fn().mockResolvedValue({
      data: null,
      errors: [
        { message: 'Gasto no encontrado', extensions: { code: 'NOT_FOUND' } },
      ],
    });
    const { client, server } = await connect([ApiScope.ALL], execute);
    const result = await client.callTool({
      name: 'get_expense',
      arguments: { id: 'abc' },
    });
    expect(execute).toHaveBeenCalledWith(
      expect.stringContaining('expense(id: $id)'),
      {
        id: 'abc',
      },
    );
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      { type: 'text', text: '[NOT_FOUND] Gasto no encontrado' },
    ]);
    await Promise.all([client.close(), server.close()]);
  });
});
