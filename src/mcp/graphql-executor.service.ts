import { ApolloDriver } from '@nestjs/apollo';
import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { GraphQLModule } from '@nestjs/graphql';
import { GraphQLFormattedError } from 'graphql';

export interface GraphqlResult {
  data?: Record<string, unknown> | null;
  errors?: readonly GraphQLFormattedError[];
}

/**
 * Ejecuta operaciones contra el mismo ApolloServer que atiende /graphql,
 * dentro del proceso (sin salir por la red). El contexto imita el que arma
 * el driver de Nest para una petición HTTP (`{ req }`), con la API key en
 * el header: así GqlAuthGuard verifica la key y aplica @Scopes, y el
 * resolver corre exactamente igual que si la llamada viniera de fuera.
 */
@Injectable()
export class GraphqlExecutorService {
  constructor(private readonly moduleRef: ModuleRef) {}

  async execute(
    document: string,
    variables: Record<string, unknown>,
    apiKeyToken: string,
  ): Promise<GraphqlResult> {
    const response = await this.apollo().executeOperation(
      { query: document, variables },
      { contextValue: { req: { headers: { 'x-api-key': apiKeyToken } } } },
    );
    if (response.body.kind !== 'single') {
      // solo ocurre con @defer/@stream, que el catálogo no usa
      throw new Error('Respuesta GraphQL incremental no soportada');
    }
    return response.body.singleResult as GraphqlResult;
  }

  private apollo() {
    // se resuelve en cada llamada: el servidor se arranca en onModuleInit
    // del GraphQLModule, después de construir este servicio
    const graphqlModule = this.moduleRef.get<GraphQLModule<ApolloDriver>>(
      GraphQLModule,
      { strict: false },
    );
    return graphqlModule.graphQlAdapter.instance;
  }
}
