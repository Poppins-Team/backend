import type { Express } from 'express';
import { crearApp } from '../../../src/app.js';
import type { CasosDeUso } from '../../../src/aplicacion/casos-de-uso.js';
import { crearLoggerPino } from '../../../src/infraestructura/adaptadores/logger-pino.js';
import type { OpcionesHttp } from '../../../src/interfaces/http/opciones.js';
import type { Logger } from '../../../src/compartido/log.js';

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
export function crearAppPrueba(opciones: { casos?: Partial<CasosDeUso['salud']>; http?: Partial<OpcionesHttp> } = {}): AppPrueba {
  const lineas: string[] = [];
  const logger = crearLoggerPino({ nivel: 'debug', destino: { write: (s: string) => { lineas.push(s); } } });
  const casos: CasosDeUso = {
    salud: { consultar: saludOk, consultarPreparacion: saludOk, ...opciones.casos },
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

/** Variables de entorno completas y válidas, con valores falsos (para probar la configuración y el arranque). */
export function entornoFalso(extra: Record<string, string> = {}): Record<string, string> {
  return {
    NODE_ENV: 'test',
    PUERTO: '0',
    NIVEL_LOG: 'info',
    SUPABASE_URL: 'https://proyecto-falso.supabase.co',
    SUPABASE_ANON_KEY: 'llave-anonima-falsa-0123456789',
    SUPABASE_SERVICE_ROLE_KEY: 'CANARIO-service-role-0123456789',
    DATABASE_URL: 'postgresql://usuario:CANARIO-clave-bd@localhost:5432/postgres',
    DATABASE_CA_RUTA: 'certs/no-existe.crt',
    JWT_ISSUER: 'https://proyecto-falso.supabase.co/auth/v1',
    JWT_AUDIENCE: 'authenticated',
    JWT_JWKS_URL: 'https://proyecto-falso.supabase.co/auth/v1/.well-known/jwks.json',
    CIFRADO_LLAVE: Buffer.alloc(32, 7).toString('base64'),
    CORS_ORIGENES: ORIGEN_PERMITIDO,
    PASARELA_SECRETO_FIRMA: 'CANARIO-secreto-firma-0123456789abcdef',
    ...extra,
  };
}
