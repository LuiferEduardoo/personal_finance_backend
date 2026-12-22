import { ZodRawShape } from 'zod';
import { ApiScope } from '../../common/enums/api-scope.enum';

/**
 * Una herramienta MCP es un envoltorio fino sobre una operación GraphQL
 * existente: el resolver sigue siendo la única fuente de verdad (scopes,
 * validaciones y lógica de negocio). Aquí solo se declara cómo llamarla.
 */
export interface McpToolDefinition {
  // snake_case en inglés, como lo esperan los clientes MCP
  name: string;
  description: string;
  // argumentos de la herramienta; se envían tal cual como variables
  inputSchema: ZodRawShape;
  // scopes que declara el resolver con @Scopes; solo se anuncia la
  // herramienta si la API key los tiene todos (el resolver vuelve a validar)
  scopes: ApiScope[];
  // documento GraphQL con una sola operación
  document: string;
  // de argumentos a variables GraphQL; por defecto se envían tal cual
  variables?: (args: Record<string, unknown>) => Record<string, unknown>;
  // campo raíz de `data` que se devuelve como resultado
  resultField: string;
  // false = muta datos; true = solo lectura
  readOnly: boolean;
  // borra datos (anotación destructiveHint)
  destructive?: boolean;
}

export function defineTools(tools: McpToolDefinition[]): McpToolDefinition[] {
  return tools;
}
