import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import type { Express } from 'express';
import { crearApp } from '../../../src/app.js';
import type { CasosDeUso } from '../../../src/application/use-cases.js';
import { crearLoggerPino } from '../../../src/infrastructure/adapters/pino-logger.js';
import type { OpcionesHttp } from '../../../src/interfaces/http/options.js';
import type { Logger } from '../../../src/shared/log.js';
import { NoAutenticado } from '../../../src/shared/errors.js';
import { unusedAccountService, unusedService } from '../doubles/unused-account-service.js';

export const ORIGEN_PERMITIDO = 'https://app.poppins.test';

export interface AppPrueba {
  app: Express;
  logger: Logger;
  /** Todo lo escrito en el log, una línea JSON por entrada. */
  textoLog: () => string;
  lineasLog: () => Record<string, unknown>[];
}

const saludOk = async () => ({ estado: 'ok' as const, componentes: { proceso: 'ok' as const }, fecha: '2026-01-01T00:00:00.000Z' });

/** App real con casos de uso falsos y un log en memoria (sin red). */
export function crearAppPrueba(opciones: { casos?: Partial<CasosDeUso['salud']>; identity?: Partial<CasosDeUso['identity']>; catalog?: CasosDeUso['catalog']; http?: Partial<OpcionesHttp> } = {}): AppPrueba {
  const lineas: string[] = [];
  const logger = crearLoggerPino({ nivel: 'debug', destino: { write: (s: string) => { lineas.push(s); } } });
  const casos: CasosDeUso = {
    salud: { consultar: saludOk, consultarPreparacion: saludOk, ...opciones.casos },
    identity: {
      authenticate: async () => { throw new NoAutenticado(); },
      authorize: async (actor) => actor,
      accounts: unusedAccountService(), registration: unusedService('RegistrationService'), profile: unusedService('ProfileService'),
      checkActiveSession: async () => undefined,
      ...opciones.identity,
    },
    catalog: opciones.catalog ?? unusedService('CatalogService'),
  };
  const http: OpcionesHttp = {
    corsOrigenes: [ORIGEN_PERMITIDO],
    limiteGlobalPorMinuto: 1000,
    confiarEnProxy: 0,
    ...opciones.http,
  };
  return {
    app: crearApp({ casos, http, logger }),
    logger,
    textoLog: () => lineas.join(''),
    lineasLog: () => lineas.map((l) => JSON.parse(l) as Record<string, unknown>),
  };
}

/**
 * Ruta a un certificado PEM cualquiera que exista (el raíz público que trae Node), para que el arranque encuentre
 * `DATABASE_CA_RUTA`. No sirve para conectar al Supabase real: el arranque no conecta.
 */
export function rutaCaDePrueba(): string {
  const ruta = path.join('tmp', 'ca-prueba.pem');
  if (!fs.existsSync(ruta)) {
    fs.mkdirSync('tmp', { recursive: true });
    fs.writeFileSync(ruta, tls.rootCertificates[0] ?? '', 'utf8');
  }
  return ruta;
}

/** Variables de entorno completas y válidas, con valores falsos (para probar la configuración y el arranque). */
export function entornoFalso(extra: Record<string, string> = {}): Record<string, string> {
  return {
    NODE_ENV: 'test',
    PUERTO: '0',
    NIVEL_LOG: 'info',
    SUPABASE_URL: 'https://proyecto-falso.supabase.co',
    SUPABASE_ANON_KEY: 'llave-anonima-falsa-0123456789', // gitleaks:allow (valor ficticio de prueba)
    SUPABASE_SERVICE_ROLE_KEY: 'CANARIO-service-role-0123456789',
    DATABASE_URL: 'postgresql://usuario:CANARIO-clave-bd@localhost:5432/postgres',
    DATABASE_CA_RUTA: rutaCaDePrueba(),
    JWT_ISSUER: 'https://proyecto-falso.supabase.co/auth/v1',
    JWT_AUDIENCE: 'authenticated',
    JWT_JWKS_URL: 'https://proyecto-falso.supabase.co/auth/v1/.well-known/jwks.json',
    CIFRADO_LLAVE: Buffer.alloc(32, 7).toString('base64'),
    CORS_ORIGENES: ORIGEN_PERMITIDO,
    PASARELA_SECRETO_FIRMA: 'CANARIO-secreto-firma-0123456789abcdef', // gitleaks:allow (valor ficticio de prueba)
    ...extra,
  };
}
