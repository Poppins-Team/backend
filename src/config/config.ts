import { z } from 'zod';

/**
 * Configuración validada al iniciar (CP1.2). Si falta una variable o es inválida, la API no arranca y el error
 * dice qué variable falla y por qué, **sin mostrar su valor**.
 */
export type Entorno = 'development' | 'test' | 'production';
export type NivelLog = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export interface Configuracion {
  entorno: Entorno;
  puerto: number;
  nivelLog: NivelLog;
  /** URL con la que los clientes llegan a la API (para enlaces como la página de la pasarela simulada). */
  apiUrlPublica: string;
  supabase: { url: string; llaveAnonima: string; llaveServiceRole: string };
  bd: { url: string; caRuta: string; tamanoPool: number; statementTimeoutMs: number };
  jwt: { emisor: string; audiencia: string; jwksUrl?: string; secreto?: string };
  cifradoLlave: Buffer;
  http: { corsOrigenes: string[]; limiteGlobalPorMinuto: number; confiarEnProxy: number };
  negocio: {
    comisionPorDefecto: number;
    itbisTasa: number;
    penalidadCancelacionConfirmada: number;
    penalidadCancelacionEnCamino: number;
    punctualityToleranceMinutes: number;
  };
  slaHoras: { alta?: number; media?: number; baja?: number };
  auth: { correoConfirmadoAlCrear: boolean };
  pagos: { proveedor: 'simulador'; secretoFirma: string };
}

export interface ProblemaVariable {
  variable: string;
  problema: string;
}

export class ErrorConfiguracion extends Error {
  readonly problemas: ProblemaVariable[];
  constructor(problemas: ProblemaVariable[]) {
    super(
      'Configuración inválida: ' + problemas.map((p) => `${p.variable} (${p.problema})`).join('; '),
    );
    this.name = 'ErrorConfiguracion';
    this.problemas = problemas;
  }
}

const porcentaje = (defecto: number) =>
  z.coerce.number({ error: 'debe ser un número' }).min(0, { error: 'debe estar entre 0 y 100' }).max(100, { error: 'debe estar entre 0 y 100' }).default(defecto);

const enteroPositivo = (defecto: number) =>
  z.coerce.number({ error: 'debe ser un número' }).int({ error: 'debe ser un entero' }).positive({ error: 'debe ser mayor que 0' }).default(defecto);

const horasOpcionales = z.coerce.number({ error: 'debe ser un número' }).positive({ error: 'debe ser mayor que 0' }).optional();

const booleano = (defecto: boolean) =>
  z.enum(['true', 'false'], { error: 'debe ser true o false' }).transform((v) => v === 'true').default(defecto);

const url = (mensaje = 'debe ser una URL http(s) válida') =>
  z.string({ error: 'falta' }).refine((v) => /^https?:\/\/[^\s]+$/.test(v), { error: mensaje });

const esquema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production'], { error: 'debe ser development, test o production' }).default('development'),
    PUERTO: z.coerce.number({ error: 'debe ser un número' }).int({ error: 'debe ser un entero' }).min(0, { error: 'puerto fuera de rango' }).max(65535, { error: 'puerto fuera de rango' }).default(3000),
    NIVEL_LOG: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'], { error: 'nivel de log desconocido' }).default('info'),
    API_URL_PUBLICA: url().optional(),

    SUPABASE_URL: url(),
    SUPABASE_ANON_KEY: z.string({ error: 'falta' }).min(20, { error: 'demasiado corta' }),
    SUPABASE_SERVICE_ROLE_KEY: z.string({ error: 'falta' }).min(20, { error: 'demasiado corta' }),

    DATABASE_URL: z.string({ error: 'falta' }).refine((v) => /^postgres(ql)?:\/\/\S+$/.test(v), { error: 'debe ser una cadena postgresql://' }),
    DATABASE_CA_RUTA: z.string({ error: 'falta' }).min(1, { error: 'falta' }),
    DATABASE_POOL_MAX: enteroPositivo(10),
    DATABASE_STATEMENT_TIMEOUT_MS: enteroPositivo(10000),

    JWT_ISSUER: url(),
    JWT_AUDIENCE: z.string().min(1).default('authenticated'),
    JWT_JWKS_URL: url().optional(),
    JWT_SECRET: z.string().min(32, { error: 'demasiado corto (mínimo 32 caracteres)' }).optional(),

    CIFRADO_LLAVE: z
      .string({ error: 'falta' })
      .refine((v) => /^[A-Za-z0-9+/]+={0,2}$/.test(v) && Buffer.from(v, 'base64').length === 32, {
        error: 'debe ser base64 de exactamente 32 bytes',
      }),

    CORS_ORIGENES: z
      .string()
      .default('')
      .transform((v) => v.split(',').map((o) => o.trim()).filter(Boolean))
      .refine((lista) => lista.every((o) => /^https?:\/\/[^\s/]+$/.test(o)), {
        error: 'cada origen debe ser esquema://host[:puerto] sin ruta, separados por coma',
      }),
    LIMITE_GLOBAL_POR_MINUTO: enteroPositivo(300),
    CONFIAR_EN_PROXY: z.coerce.number({ error: 'debe ser un número' }).int().min(0).default(0),

    COMISION_POR_DEFECTO: porcentaje(15),
    ITBIS_TASA: porcentaje(0),
    PENALIDAD_CANCELACION_CONFIRMADA: porcentaje(15),
    PENALIDAD_CANCELACION_EN_CAMINO: porcentaje(30),
    /** CP4.5: minutos de gracia tras la hora agendada para contar una llegada como puntual. */
    PUNCTUALITY_TOLERANCE_MINUTES: z.coerce.number({ error: 'debe ser un número' }).int().min(0).max(240).default(15),

    SLA_HORAS_ALTA: horasOpcionales,
    SLA_HORAS_MEDIA: horasOpcionales,
    SLA_HORAS_BAJA: horasOpcionales,

    AUTH_CORREO_CONFIRMADO_AL_CREAR: booleano(false),

    PAGOS_PROVEEDOR: z.enum(['simulador'], { error: 'solo se admite "simulador" en esta versión' }).default('simulador'),
    PASARELA_SECRETO_FIRMA: z.string({ error: 'falta' }).min(32, { error: 'demasiado corto (mínimo 32 caracteres)' }),
  })
  .superRefine((v, ctx) => {
    if (!v.JWT_JWKS_URL && !v.JWT_SECRET) {
      ctx.addIssue({ code: 'custom', path: ['JWT_JWKS_URL'], message: 'falta: se necesita JWT_JWKS_URL o JWT_SECRET' });
    }
    if (v.NODE_ENV === 'production' && v.CORS_ORIGENES.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['CORS_ORIGENES'], message: 'en producción debe tener al menos un origen' });
    }
  });

/** Variables vacías (`VAR=`) cuentan como no definidas. */
function sinVacias(env: Record<string, string | undefined>): Record<string, string | undefined> {
  const resultado: Record<string, string | undefined> = {};
  for (const [clave, valor] of Object.entries(env)) {
    if (valor !== undefined && valor.trim() !== '') resultado[clave] = valor.trim();
  }
  return resultado;
}

export function cargarConfiguracion(env: Record<string, string | undefined>): Configuracion {
  const entrada = sinVacias(env);
  const r = esquema.safeParse(entrada);
  if (!r.success) {
    const problemas = r.error.issues.map((issue) => {
      const variable = String(issue.path[0] ?? '(desconocida)');
      // Solo mensajes propios (sin valores). Si falta la variable, se dice "falta".
      const problema = entrada[variable] === undefined && issue.code !== 'custom' ? 'falta' : issue.message;
      return { variable, problema };
    });
    throw new ErrorConfiguracion(problemas);
  }
  const v = r.data;
  return {
    entorno: v.NODE_ENV,
    puerto: v.PUERTO,
    nivelLog: v.NIVEL_LOG,
    apiUrlPublica: (v.API_URL_PUBLICA ?? `http://localhost:${v.PUERTO}`).replace(/\/+$/, ''),
    supabase: { url: v.SUPABASE_URL.replace(/\/+$/, ''), llaveAnonima: v.SUPABASE_ANON_KEY, llaveServiceRole: v.SUPABASE_SERVICE_ROLE_KEY },
    bd: { url: v.DATABASE_URL, caRuta: v.DATABASE_CA_RUTA, tamanoPool: v.DATABASE_POOL_MAX, statementTimeoutMs: v.DATABASE_STATEMENT_TIMEOUT_MS },
    jwt: {
      emisor: v.JWT_ISSUER,
      audiencia: v.JWT_AUDIENCE,
      ...(v.JWT_JWKS_URL ? { jwksUrl: v.JWT_JWKS_URL } : {}),
      ...(v.JWT_SECRET ? { secreto: v.JWT_SECRET } : {}),
    },
    cifradoLlave: Buffer.from(v.CIFRADO_LLAVE, 'base64'),
    http: { corsOrigenes: v.CORS_ORIGENES, limiteGlobalPorMinuto: v.LIMITE_GLOBAL_POR_MINUTO, confiarEnProxy: v.CONFIAR_EN_PROXY },
    negocio: {
      comisionPorDefecto: v.COMISION_POR_DEFECTO,
      itbisTasa: v.ITBIS_TASA,
      penalidadCancelacionConfirmada: v.PENALIDAD_CANCELACION_CONFIRMADA,
      penalidadCancelacionEnCamino: v.PENALIDAD_CANCELACION_EN_CAMINO,
      punctualityToleranceMinutes: v.PUNCTUALITY_TOLERANCE_MINUTES,
    },
    slaHoras: {
      ...(v.SLA_HORAS_ALTA !== undefined ? { alta: v.SLA_HORAS_ALTA } : {}),
      ...(v.SLA_HORAS_MEDIA !== undefined ? { media: v.SLA_HORAS_MEDIA } : {}),
      ...(v.SLA_HORAS_BAJA !== undefined ? { baja: v.SLA_HORAS_BAJA } : {}),
    },
    auth: { correoConfirmadoAlCrear: v.AUTH_CORREO_CONFIRMADO_AL_CREAR },
    pagos: { proveedor: v.PAGOS_PROVEEDOR, secretoFirma: v.PASARELA_SECRETO_FIRMA },
  };
}
