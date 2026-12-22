import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import { FieldNode, OperationDefinitionNode, parse } from 'graphql';
import { SCOPES_KEY } from '../../auth/decorators/scopes.decorator';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { MCP_TOOLS } from './index';

// mismas claves que usan @Query/@Mutation de @nestjs/graphql
const RESOLVER_TYPE_METADATA = 'graphql:resolver_type';
const RESOLVER_NAME_METADATA = 'graphql:resolver_name';

type Operation = 'query' | 'mutation';

function findResolverFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      return findResolverFiles(path);
    }
    return entry.endsWith('.resolver.ts') ? [path] : [];
  });
}

/**
 * Scopes efectivos de cada operación raíz, leídos de la metadata que dejan
 * los decoradores (igual que GqlAuthGuard: el método gana sobre la clase).
 */
function collectResolverScopes(): Map<string, ApiScope[] | undefined> {
  const scopesByOperation = new Map<string, ApiScope[] | undefined>();
  for (const file of findResolverFiles(join(__dirname, '..', '..'))) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const exported = require(file) as Record<string, unknown>;
    for (const value of Object.values(exported)) {
      if (typeof value !== 'function') {
        continue;
      }
      const classScopes = Reflect.getMetadata(SCOPES_KEY, value) as
        ApiScope[] | undefined;
      const prototype = (value as { prototype: object }).prototype;
      for (const key of Object.getOwnPropertyNames(prototype)) {
        const handler = (prototype as Record<string, unknown>)[key];
        if (typeof handler !== 'function') {
          continue;
        }
        const type = Reflect.getMetadata(RESOLVER_TYPE_METADATA, handler) as
          string | undefined;
        if (type !== 'Query' && type !== 'Mutation') {
          continue;
        }
        const name =
          (Reflect.getMetadata(RESOLVER_NAME_METADATA, handler) as
            string | undefined) ?? key;
        const scopes =
          (Reflect.getMetadata(SCOPES_KEY, handler) as
            ApiScope[] | undefined) ?? classScopes;
        scopesByOperation.set(`${type.toLowerCase()}:${name}`, scopes);
      }
    }
  }
  return scopesByOperation;
}

function rootOperation(document: string): { type: Operation; field: string } {
  const [definition] = parse(document).definitions;
  const operation = definition as OperationDefinitionNode;
  const [selection] = operation.selectionSet.selections as FieldNode[];
  return {
    type: operation.operation as Operation,
    field: selection.name.value,
  };
}

describe('scopes de las herramientas MCP frente a los resolvers', () => {
  const resolverScopes = collectResolverScopes();

  it('encuentra las operaciones de los resolvers', () => {
    expect(resolverScopes.size).toBeGreaterThan(MCP_TOOLS.length / 2);
  });

  it.each(MCP_TOOLS.map((tool) => [tool.name, tool] as const))(
    '%s declara exactamente los @Scopes de su operación',
    (_name, tool) => {
      const { type, field } = rootOperation(tool.document);
      expect(field).toBe(tool.resultField);
      const key = `${type}:${field}`;
      expect(resolverScopes.has(key)).toBe(true);
      const scopes = resolverScopes.get(key);
      // una operación sin @Scopes está cerrada a las API keys: no envolverla
      expect(scopes?.length).toBeGreaterThan(0);
      expect([...tool.scopes].sort()).toEqual([...(scopes ?? [])].sort());
    },
  );
});
