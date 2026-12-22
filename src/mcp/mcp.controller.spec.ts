import { UnauthorizedException } from '@nestjs/common';
import { Request, Response } from 'express';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { readApiKeyToken } from '../auth/guards/base-auth.guard';
import { GraphqlExecutorService } from './graphql-executor.service';
import { McpController } from './mcp.controller';

function mockResponse() {
  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    status: jest.fn(),
    setHeader: jest.fn(),
    json: jest.fn(),
  };
  res.status.mockImplementation((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.setHeader.mockImplementation((name: string, value: string) => {
    res.headers[name] = value;
    return res;
  });
  res.json.mockImplementation((body: unknown) => {
    res.body = body;
    return res;
  });
  return res;
}

describe('readApiKeyToken', () => {
  it('lee X-API-Key o Authorization Bearer con prefijo pfk_', () => {
    expect(readApiKeyToken({ 'x-api-key': 'pfk_a_b' })).toBe('pfk_a_b');
    expect(readApiKeyToken({ authorization: 'Bearer pfk_a_b' })).toBe(
      'pfk_a_b',
    );
  });

  it('ignora JWT de usuario y headers ausentes', () => {
    expect(
      readApiKeyToken({ authorization: 'Bearer eyJhbGciOi' }),
    ).toBeUndefined();
    expect(readApiKeyToken({ 'x-api-key': 'otra-cosa' })).toBeUndefined();
    expect(readApiKeyToken({})).toBeUndefined();
    expect(readApiKeyToken(undefined)).toBeUndefined();
  });
});

describe('McpController', () => {
  let verify: jest.Mock;
  let controller: McpController;

  beforeEach(() => {
    verify = jest.fn();
    controller = new McpController(
      { verify } as unknown as ApiKeysService,
      {} as GraphqlExecutorService,
    );
  });

  const post = (headers: Record<string, string>) => {
    const res = mockResponse();
    const req = { headers, body: {} } as unknown as Request;
    return controller.handle(req, res as unknown as Response).then(() => res);
  };

  it('sin API key responde 401 con WWW-Authenticate', async () => {
    const res = await post({});
    expect(res.statusCode).toBe(401);
    expect(res.headers['WWW-Authenticate']).toMatch(/^Bearer/);
    expect(res.body).toMatchObject({ jsonrpc: '2.0', error: { code: -32001 } });
    expect(verify).not.toHaveBeenCalled();
  });

  it('rechaza el JWT de usuario: el MCP solo admite API keys', async () => {
    const res = await post({ authorization: 'Bearer eyJhbGciOi.jwt.firma' });
    expect(res.statusCode).toBe(401);
    expect(verify).not.toHaveBeenCalled();
  });

  it('una key inválida responde 401 con el mensaje de ApiKeysService', async () => {
    verify.mockRejectedValue(new UnauthorizedException('API key revocada'));
    const res = await post({ 'x-api-key': 'pfk_abc_def' });
    expect(verify).toHaveBeenCalledWith('pfk_abc_def');
    expect(res.statusCode).toBe(401);
    expect(res.body).toMatchObject({ error: { message: 'API key revocada' } });
  });

  it('otros errores de verificación no se disfrazan de 401', async () => {
    verify.mockRejectedValue(new Error('db caída'));
    await expect(post({ 'x-api-key': 'pfk_abc_def' })).rejects.toThrow(
      'db caída',
    );
  });

  it('GET/DELETE responden 405', () => {
    const res = mockResponse();
    controller.methodNotAllowed(res as unknown as Response);
    expect(res.statusCode).toBe(405);
    expect(res.headers.Allow).toBe('POST');
  });
});
