import {
  Controller,
  Delete,
  Get,
  HttpStatus,
  Logger,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Request, Response } from 'express';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { readApiKeyToken } from '../auth/guards/base-auth.guard';
import { Principal } from '../auth/principal';
import { GraphqlExecutorService } from './graphql-executor.service';
import { createMcpServer } from './mcp-server.factory';

const MISSING_KEY_MESSAGE =
  'El servidor MCP requiere una API key (X-API-Key: pfk_...)';

function jsonRpcError(code: number, message: string) {
  return { jsonrpc: '2.0', error: { code, message }, id: null };
}

/**
 * Servidor MCP remoto (Streamable HTTP, sin sesiones). Solo admite API
 * keys: cada herramienta ejecuta una operación GraphQL con la misma key,
 * así que los scopes y la lógica siguen viviendo en los resolvers.
 */
@Controller('mcp')
export class McpController {
  private readonly logger = new Logger(McpController.name);

  constructor(
    private readonly apiKeysService: ApiKeysService,
    private readonly executor: GraphqlExecutorService,
  ) {}

  @Post()
  async handle(@Req() req: Request, @Res() res: Response): Promise<void> {
    const token = readApiKeyToken(req.headers);
    const principal = await this.authenticate(token, res);
    if (!principal) {
      return;
    }

    const server = createMcpServer(principal.scopes, (document, variables) =>
      this.executor.execute(document, variables, token),
    );
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      this.logger.error(
        'Error atendiendo la petición MCP',
        error instanceof Error ? error.stack : String(error),
      );
      if (!res.headersSent) {
        res
          .status(HttpStatus.INTERNAL_SERVER_ERROR)
          .json(jsonRpcError(-32603, 'Error interno del servidor'));
      }
    }
  }

  // sin sesiones no hay stream de notificaciones (GET) ni sesión que cerrar
  @Get()
  @Delete()
  methodNotAllowed(@Res() res: Response): void {
    res
      .status(HttpStatus.METHOD_NOT_ALLOWED)
      .setHeader('Allow', 'POST')
      .json(jsonRpcError(-32000, 'Método no permitido'));
  }

  private async authenticate(
    token: string | undefined,
    res: Response,
  ): Promise<Principal | undefined> {
    if (!token) {
      this.unauthorized(res, MISSING_KEY_MESSAGE);
      return undefined;
    }
    try {
      return await this.apiKeysService.verify(token);
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        this.unauthorized(res, error.message);
        return undefined;
      }
      throw error;
    }
  }

  private unauthorized(res: Response, message: string): void {
    res
      .status(HttpStatus.UNAUTHORIZED)
      .setHeader('WWW-Authenticate', 'Bearer realm="mcp"')
      .json(jsonRpcError(-32001, message));
  }
}
