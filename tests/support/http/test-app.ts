import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import type { Express } from 'express';
import { createApp } from '../../../src/app.js';
import type { UseCases } from '../../../src/application/use-cases.js';
import { createPinoLogger } from '../../../src/infrastructure/adapters/pino-logger.js';
import type { HttpOptions } from '../../../src/interfaces/http/options.js';
import type { Logger } from '../../../src/shared/log.js';
import { fakeCases } from '../doubles/fake-cases.js';

export const ALLOWED_ORIGIN = 'https://app.poppins.test';

export interface TestApp {
  app: Express;
  logger: Logger;
  /** Todo lo escrito en el log, una línea JSON por entrada. */
  logText: () => string;
  logLines: () => Record<string, unknown>[];
}

const healthOk = async () => ({ estado: 'ok' as const, componentes: { proceso: 'ok' as const }, fecha: '2026-01-01T00:00:00.000Z' });

/** App real con casos de uso falsos y un log en memoria (sin red). */
export function createTestApp(options: { casos?: Partial<UseCases['health']>; identity?: Partial<UseCases['identity']>; catalog?: UseCases['catalog']; modules?: Partial<Omit<UseCases, 'health' | 'identity'>>; http?: Partial<HttpOptions> } = {}): TestApp {
  const lines: string[] = [];
  const logger = createPinoLogger({ level: 'debug', destination: { write: (s: string) => { lines.push(s); } } });
  const base = fakeCases();
  const cases: UseCases = {
    ...base,
    ...options.modules,
    health: { query: healthOk, queryReadiness: healthOk, ...options.casos },
    identity: { ...base.identity, ...options.identity },
    catalog: options.catalog ?? base.catalog,
  };
  const http: HttpOptions = {
    originsCors: [ALLOWED_ORIGIN],
    globalRateLimitPerMinute: 1000,
    trustProxy: 0,
    ...options.http,
  };
  return {
    app: createApp({ cases, http, logger }),
    logger,
    logText: () => lines.join(''),
    logLines: () => lines.map((l) => JSON.parse(l) as Record<string, unknown>),
  };
}

/**
 * Ruta a un certificado PEM cualquiera que exista (el raíz público que trae Node), para que el arranque encuentre
 * `DATABASE_CA_PATH`. No sirve para conectar al Supabase real: el arranque no conecta.
 */
export function testCaPath(): string {
  const caPath = path.join('tmp', 'ca-prueba.pem');
  if (!fs.existsSync(caPath)) {
    fs.mkdirSync('tmp', { recursive: true });
    fs.writeFileSync(caPath, tls.rootCertificates[0] ?? '', 'utf8');
  }
  return caPath;
}

/** Variables de entorno completas y válidas, con valores falsos (para probar la configuración y el arranque). */
export function fakeEnvironment(extra: Record<string, string> = {}): Record<string, string> {
  return {
    NODE_ENV: 'test',
    PORT: '0',
    LOG_LEVEL: 'info',
    SUPABASE_URL: 'https://proyecto-falso.supabase.co',
    SUPABASE_ANON_KEY: 'llave-anonima-falsa-0123456789', // gitleaks:allow (valor ficticio de prueba)
    SUPABASE_SERVICE_ROLE_KEY: 'CANARIO-service-role-0123456789',
    DATABASE_URL: 'postgresql://usuario:CANARIO-clave-bd@localhost:5432/postgres',
    DATABASE_CA_PATH: testCaPath(),
    JWT_ISSUER: 'https://proyecto-falso.supabase.co/auth/v1',
    JWT_AUDIENCE: 'authenticated',
    JWT_JWKS_URL: 'https://proyecto-falso.supabase.co/auth/v1/.well-known/jwks.json',
    ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    CORS_ORIGINS: ALLOWED_ORIGIN,
    GATEWAY_SIGNATURE_SECRET: 'CANARIO-secreto-firma-0123456789abcdef', // gitleaks:allow (valor ficticio de prueba)
    ...extra,
  };
}
