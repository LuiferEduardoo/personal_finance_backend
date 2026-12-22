import { Logger } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  CallToolResult,
  ToolAnnotations,
} from '@modelcontextprotocol/sdk/types.js';
import { ZodRawShape } from 'zod';
import { ApiScope } from '../common/enums/api-scope.enum';
import { GraphqlResult } from './graphql-executor.service';
import { McpToolDefinition, toolsForScopes } from './tools';

export type GraphqlExecute = (
  document: string,
  variables: Record<string, unknown>,
) => Promise<GraphqlResult>;

// firma simplificada de McpServer.registerTool: la genérica del SDK hace que
// TypeScript se agote infiriendo tipos con esquemas que no son literales
type RegisterTool = (
  name: string,
  config: {
    description: string;
    inputSchema: ZodRawShape;
    annotations: ToolAnnotations;
  },
  callback: (args: Record<string, unknown>) => Promise<CallToolResult>,
) => unknown;

const SERVER_INFO = { name: 'personal-finance', version: '1.0.0' };

const logger = new Logger('McpServer');

/**
 * Traduce la respuesta GraphQL a un resultado de herramienta. Los errores
 * (incluidos los de scopes) vuelven como `isError` con su mensaje para que
 * el modelo los vea y pueda corregir, no como errores del protocolo.
 */
export function toToolResult(
  result: GraphqlResult,
  resultField: string,
): CallToolResult {
  if (result.errors?.length) {
    const message = result.errors
      .map((error) => {
        const code = error.extensions?.code;
        return typeof code === 'string'
          ? `[${code}] ${error.message}`
          : error.message;
      })
      .join('\n');
    return { isError: true, content: [{ type: 'text', text: message }] };
  }
  const value = result.data?.[resultField] ?? null;
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  };
}

export async function runTool(
  tool: McpToolDefinition,
  args: Record<string, unknown>,
  execute: GraphqlExecute,
): Promise<CallToolResult> {
  const variables = tool.variables ? tool.variables(args) : args;
  try {
    return toToolResult(
      await execute(tool.document, variables),
      tool.resultField,
    );
  } catch (error) {
    logger.error(
      `Falló la herramienta ${tool.name}`,
      error instanceof Error ? error.stack : String(error),
    );
    return {
      isError: true,
      content: [
        { type: 'text', text: 'Error interno al ejecutar la operación' },
      ],
    };
  }
}

/**
 * Un McpServer por petición (modo sin sesión) con solo las herramientas
 * que permiten los scopes de la API key.
 */
export function createMcpServer(
  scopes: readonly ApiScope[],
  execute: GraphqlExecute,
): McpServer {
  const server = new McpServer(SERVER_INFO);
  const registerTool = server.registerTool.bind(
    server,
  ) as unknown as RegisterTool;
  for (const tool of toolsForScopes(scopes)) {
    registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: {
          readOnlyHint: tool.readOnly,
          destructiveHint: !tool.readOnly && Boolean(tool.destructive),
          openWorldHint: false,
        },
      },
      (args) => runTool(tool, args, execute),
    );
  }
  return server;
}
