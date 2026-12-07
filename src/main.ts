import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { httpRateLimit } from './common/rate-limit/http-rate-limit.middleware';

// orígenes del frontend permitidos; se pueden sobrescribir con CORS_ORIGINS
// (lista separada por comas) o abrir del todo con CORS_ORIGINS=*
const DEFAULT_ORIGINS = ['http://localhost:5174', 'http://localhost:5173'];

function corsOrigin(): string[] | boolean {
  const configured = process.env.CORS_ORIGINS?.trim();
  if (!configured) {
    return DEFAULT_ORIGINS;
  }
  if (configured === '*') {
    return true;
  }
  return configured.split(',').map((origin) => origin.trim());
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // SIGTERM/SIGINT ejecutan los hooks de apagado: la cola de clasificación
  // en segundo plano drena lo pendiente (con tope) antes de salir
  app.enableShutdownHooks();
  app.use(httpRateLimit(Number(process.env.RATE_LIMIT_PER_MINUTE ?? 120)));
  app.enableCors({
    origin: corsOrigin(),
    credentials: true,
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    exposedHeaders: ['Content-Disposition'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-API-Key',
      'Apollo-Require-Preflight',
    ],
  });
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
