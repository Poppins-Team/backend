import { z } from 'zod';
import { isLoopbackDatabaseUrl } from '../shared/database-url.js';

/**
 * Configuración validada al iniciar (CP1.2). Si falta una variable o es inválida, la API no arranca y el error
 * dice qué variable falla y por qué, **sin mostrar su valor**.
 */
export type Environment = 'development' | 'test' | 'production';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export interface Config {
  environment: Environment;
  port: number;
  logLevel: LogLevel;
  /** URL con la que los clientes llegan a la API (para enlaces como la página de la pasarela simulada). */
  publicApiUrl: string;
  supabase: { url: string; anonKey: string; serviceRoleKey: string };
  /** `ca`: certificado en texto (`DATABASE_CA`); si está, manda sobre `caPath`. */
  db: { url: string; caPath: string; ca?: string; poolSize: number; statementTimeoutMs: number };
  jwt: { issuer: string; audience: string; jwksUrl?: string; secret?: string };
  encryptionKey: Buffer;
  http: { corsOrigins: string[]; globalRateLimitPerMinute: number; trustProxy: number };
  business: {
    defaultCommission: number;
    itbisRate: number;
    confirmedCancellationPenalty: number;
    enRouteCancellationPenalty: number;
    punctualityToleranceMinutes: number;
  };
  /** B5.11: versión vigente de la política de privacidad; quien aceptó una anterior debe volver a aceptar. */
  privacyPolicyVersion: string;
  /** Llaves = valores del enum prioridad_ticket de la base. */
  slaHours: { alta?: number; media?: number; baja?: number };
  auth: { confirmEmailOnCreate: boolean };
  /** `simulatorStore`: dónde guarda su estado la pasarela simulada; `database` si hay más de un proceso (M-011). */
  payments: { provider: 'simulator'; signatureSecret: string; simulatorStore: 'memory' | 'database' };
  /** Con este secreto existe `POST /internal/worker/tick`, para correr el worker sin un proceso aparte. */
  workerTickSecret?: string;
  /** Integraciones opcionales (OC-1, Anexo C): sin sus variables, la API usa el adaptador de registro o el falso. */
  fcm?: { projectId: string; clientEmail: string; privateKey: string };
  email?: { apiKey: string; senderEmail: string; senderName: string; dailyCap: number; replyTo?: string };
  /** Tope diario de correos del backend, aunque Brevo no esté configurado (lo usa el adaptador y la documentación). */
  emailDailyCap: number;
  maps?: { serverKey: string };
}

export interface ProblemVariable {
  variable: string;
  problem: string;
}

export class ConfigError extends Error {
  readonly problems: ProblemVariable[];
  constructor(problems: ProblemVariable[]) {
    super(
      'Configuración inválida: ' + problems.map((p) => `${p.variable} (${p.problem})`).join('; '),
    );
    this.name = 'ErrorConfiguracion';
    this.problems = problems;
  }
}

const percentage = (defaultValue: number) =>
  z.coerce.number({ error: 'debe ser un número' }).min(0, { error: 'debe estar entre 0 y 100' }).max(100, { error: 'debe estar entre 0 y 100' }).default(defaultValue);

const positiveInteger = (defaultValue: number) =>
  z.coerce.number({ error: 'debe ser un número' }).int({ error: 'debe ser un entero' }).positive({ error: 'debe ser mayor que 0' }).default(defaultValue);

const optionalHours = z.coerce.number({ error: 'debe ser un número' }).positive({ error: 'debe ser mayor que 0' }).optional();

const boolean = (defaultValue: boolean) =>
  z.enum(['true', 'false'], { error: 'debe ser true o false' }).transform((v) => v === 'true').default(defaultValue);

const url = (message = 'debe ser una URL http(s) válida') =>
  z.string({ error: 'falta' }).refine((v) => /^https?:\/\/[^\s]+$/.test(v), { error: message });

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production'], { error: 'debe ser development, test o production' }).default('development'),
    PORT: z.coerce.number({ error: 'debe ser un número' }).int({ error: 'debe ser un entero' }).min(0, { error: 'puerto fuera de rango' }).max(65535, { error: 'puerto fuera de rango' }).default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'], { error: 'nivel de log desconocido' }).default('info'),
    PUBLIC_API_URL: url().optional(),

    SUPABASE_URL: url(),
    SUPABASE_ANON_KEY: z.string({ error: 'falta' }).min(20, { error: 'demasiado corta' }),
    SUPABASE_SERVICE_ROLE_KEY: z.string({ error: 'falta' }).min(20, { error: 'demasiado corta' }),

    DATABASE_URL: z.string({ error: 'falta' }).refine((v) => /^postgres(ql)?:\/\/\S+$/.test(v), { error: 'debe ser una cadena postgresql://' }),
    /** Uno de los dos: ruta al certificado raíz o su contenido (para plataformas sin archivos propios). */
    DATABASE_CA_PATH: z.string().min(1).optional(),
    DATABASE_CA: z.string().min(1).optional(),
    DATABASE_POOL_MAX: positiveInteger(10),
    DATABASE_STATEMENT_TIMEOUT_MS: positiveInteger(10000),

    JWT_ISSUER: url(),
    JWT_AUDIENCE: z.string().min(1).default('authenticated'),
    JWT_JWKS_URL: url().optional(),
    JWT_SECRET: z.string().min(32, { error: 'demasiado corto (mínimo 32 caracteres)' }).optional(),

    ENCRYPTION_KEY: z
      .string({ error: 'falta' })
      .refine((v) => /^[A-Za-z0-9+/]+={0,2}$/.test(v) && Buffer.from(v, 'base64').length === 32, {
        error: 'debe ser base64 de exactamente 32 bytes',
      }),

    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((v) => v.split(',').map((o) => o.trim()).filter(Boolean))
      .refine((list) => list.every((o) => /^https?:\/\/[^\s/]+$/.test(o)), {
        error: 'cada origen debe ser esquema://host[:puerto] sin ruta, separados por coma',
      }),
    GLOBAL_RATE_LIMIT_PER_MINUTE: positiveInteger(300),
    TRUST_PROXY: z.coerce.number({ error: 'debe ser un número' }).int().min(0).default(0),

    DEFAULT_COMMISSION: percentage(15),
    ITBIS_RATE: percentage(18),
    CONFIRMED_CANCELLATION_PENALTY: percentage(15),
    EN_ROUTE_CANCELLATION_PENALTY: percentage(30),
    /** CP4.5: minutos de gracia tras la hora agendada para contar una llegada como puntual. */
    PRIVACY_POLICY_VERSION: z.string().trim().min(1).max(50).default('1.0'),
    PUNCTUALITY_TOLERANCE_MINUTES: z.coerce.number({ error: 'debe ser un número' }).int().min(0).max(240).default(15),

    SLA_HOURS_HIGH: optionalHours,
    SLA_HOURS_MEDIUM: optionalHours,
    SLA_HOURS_LOW: optionalHours,

    AUTH_CONFIRM_EMAIL_ON_CREATE: boolean(false),

    FCM_PROJECT_ID: z.string().min(1).optional(),
    FCM_CLIENT_EMAIL: z.string().min(1).optional(),
    FCM_PRIVATE_KEY: z.string().min(1).optional(),

    BREVO_API_KEY: z.string().min(1).optional(),
    BREVO_SENDER_EMAIL: z.string().optional(),
    BREVO_SENDER_NAME: z.string().min(1).optional(),
    /** Opcional: dirección que recibe las respuestas a los correos (soporte). Sin valor, los correos no llevan `replyTo`. */
    BREVO_REPLY_TO: z.string().optional(),
    EMAIL_DAILY_CAP: positiveInteger(250),

    GOOGLE_MAPS_SERVER_KEY: z.string().min(1).optional(),

    PAYMENTS_PROVIDER: z.enum(['simulator'], { error: 'solo se admite "simulator" en esta versión' }).default('simulator'),
    GATEWAY_SIGNATURE_SECRET: z.string({ error: 'falta' }).min(32, { error: 'demasiado corto (mínimo 32 caracteres)' }),
    PAYMENTS_SIMULATOR_STORE: z.enum(['memory', 'database'], { error: 'debe ser memory o database' }).default('memory'),

    WORKER_TICK_SECRET: z.string().min(32, { error: 'demasiado corto (mínimo 32 caracteres)' }).optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.JWT_JWKS_URL && !v.JWT_SECRET) {
      ctx.addIssue({ code: 'custom', path: ['JWT_JWKS_URL'], message: 'falta: se necesita JWT_JWKS_URL o JWT_SECRET' });
    }
    // Una base en este mismo equipo (base local de pruebas) no necesita certificado, salvo en producción.
    const localDatabase = v.NODE_ENV !== 'production' && isLoopbackDatabaseUrl(v.DATABASE_URL);
    if (!v.DATABASE_CA_PATH && !v.DATABASE_CA && !localDatabase) {
      ctx.addIssue({ code: 'custom', path: ['DATABASE_CA_PATH'], message: 'falta: se necesita DATABASE_CA_PATH o DATABASE_CA' });
    }
    if (v.DATABASE_CA !== undefined && !/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(unescapePem(v.DATABASE_CA))) {
      ctx.addIssue({ code: 'custom', path: ['DATABASE_CA'], message: 'no parece un certificado PEM' });
    }
    // Las integraciones son todo o nada: una variable suelta es un error de configuración (sin mostrar valores).
    const group = (names: readonly (keyof typeof v)[]) => {
      const missing = names.filter((n) => v[n] === undefined);
      if (missing.length > 0 && missing.length < names.length) {
        for (const n of missing) ctx.addIssue({ code: 'custom', path: [n], message: 'falta: las variables de esta integración van juntas' });
      }
    };
    group(['FCM_PROJECT_ID', 'FCM_CLIENT_EMAIL', 'FCM_PRIVATE_KEY']);
    group(['BREVO_API_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME']);
    if (v.FCM_PRIVATE_KEY !== undefined && !/-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----/.test(unescapePem(v.FCM_PRIVATE_KEY))) {
      ctx.addIssue({ code: 'custom', path: ['FCM_PRIVATE_KEY'], message: 'no parece una llave privada PEM (los saltos de línea van como \\n)' });
    }
    if (v.BREVO_SENDER_EMAIL !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.BREVO_SENDER_EMAIL)) {
      ctx.addIssue({ code: 'custom', path: ['BREVO_SENDER_EMAIL'], message: 'debe ser un correo' });
    }
    if (v.BREVO_REPLY_TO !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.BREVO_REPLY_TO)) {
      ctx.addIssue({ code: 'custom', path: ['BREVO_REPLY_TO'], message: 'debe ser un correo' });
    }
    if (v.NODE_ENV === 'production' && v.CORS_ORIGINS.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['CORS_ORIGINS'], message: 'en producción debe tener al menos un origen' });
    }
  });

/** Un PEM (`FCM_PRIVATE_KEY`, `DATABASE_CA`) puede ir en una línea con los saltos escritos como \n (dos caracteres). */
export function unescapePem(key: string): string {
  return key.replace(/\\n/g, '\n');
}

/** Variables vacías (`VAR=`) cuentan como no definidas. */
function nonEmpty(env: Record<string, string | undefined>): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && value.trim() !== '') result[key] = value.trim();
  }
  return result;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const input = nonEmpty(env);
  const r = schema.safeParse(input);
  if (!r.success) {
    const problems = r.error.issues.map((issue) => {
      const variable = String(issue.path[0] ?? '(desconocida)');
      // Solo mensajes propios (sin valores). Si falta la variable, se dice "falta".
      const problem = input[variable] === undefined && issue.code !== 'custom' ? 'falta' : issue.message;
      return { variable, problem };
    });
    throw new ConfigError(problems);
  }
  const v = r.data;
  return {
    environment: v.NODE_ENV,
    port: v.PORT,
    logLevel: v.LOG_LEVEL,
    publicApiUrl: (v.PUBLIC_API_URL ?? `http://localhost:${v.PORT}`).replace(/\/+$/, ''),
    supabase: { url: v.SUPABASE_URL.replace(/\/+$/, ''), anonKey: v.SUPABASE_ANON_KEY, serviceRoleKey: v.SUPABASE_SERVICE_ROLE_KEY },
    db: {
      url: v.DATABASE_URL,
      caPath: v.DATABASE_CA_PATH ?? '',
      ...(v.DATABASE_CA ? { ca: unescapePem(v.DATABASE_CA) } : {}),
      poolSize: v.DATABASE_POOL_MAX,
      statementTimeoutMs: v.DATABASE_STATEMENT_TIMEOUT_MS,
    },
    jwt: {
      issuer: v.JWT_ISSUER,
      audience: v.JWT_AUDIENCE,
      ...(v.JWT_JWKS_URL ? { jwksUrl: v.JWT_JWKS_URL } : {}),
      ...(v.JWT_SECRET ? { secret: v.JWT_SECRET } : {}),
    },
    encryptionKey: Buffer.from(v.ENCRYPTION_KEY, 'base64'),
    http: { corsOrigins: v.CORS_ORIGINS, globalRateLimitPerMinute: v.GLOBAL_RATE_LIMIT_PER_MINUTE, trustProxy: v.TRUST_PROXY },
    privacyPolicyVersion: v.PRIVACY_POLICY_VERSION,
    business: {
      defaultCommission: v.DEFAULT_COMMISSION,
      itbisRate: v.ITBIS_RATE,
      confirmedCancellationPenalty: v.CONFIRMED_CANCELLATION_PENALTY,
      enRouteCancellationPenalty: v.EN_ROUTE_CANCELLATION_PENALTY,
      punctualityToleranceMinutes: v.PUNCTUALITY_TOLERANCE_MINUTES,
    },
    slaHours: {
      ...(v.SLA_HOURS_HIGH !== undefined ? { alta: v.SLA_HOURS_HIGH } : {}),
      ...(v.SLA_HOURS_MEDIUM !== undefined ? { media: v.SLA_HOURS_MEDIUM } : {}),
      ...(v.SLA_HOURS_LOW !== undefined ? { baja: v.SLA_HOURS_LOW } : {}),
    },
    auth: { confirmEmailOnCreate: v.AUTH_CONFIRM_EMAIL_ON_CREATE },
    payments: { provider: v.PAYMENTS_PROVIDER, signatureSecret: v.GATEWAY_SIGNATURE_SECRET, simulatorStore: v.PAYMENTS_SIMULATOR_STORE },
    ...(v.WORKER_TICK_SECRET ? { workerTickSecret: v.WORKER_TICK_SECRET } : {}),
    ...(v.FCM_PROJECT_ID && v.FCM_CLIENT_EMAIL && v.FCM_PRIVATE_KEY
      ? { fcm: { projectId: v.FCM_PROJECT_ID, clientEmail: v.FCM_CLIENT_EMAIL, privateKey: unescapePem(v.FCM_PRIVATE_KEY) } }
      : {}),
    ...(v.BREVO_API_KEY && v.BREVO_SENDER_EMAIL && v.BREVO_SENDER_NAME
      ? { email: { apiKey: v.BREVO_API_KEY, senderEmail: v.BREVO_SENDER_EMAIL, senderName: v.BREVO_SENDER_NAME, dailyCap: v.EMAIL_DAILY_CAP, ...(v.BREVO_REPLY_TO ? { replyTo: v.BREVO_REPLY_TO } : {}) } }
      : {}),
    emailDailyCap: v.EMAIL_DAILY_CAP,
    ...(v.GOOGLE_MAPS_SERVER_KEY ? { maps: { serverKey: v.GOOGLE_MAPS_SERVER_KEY } } : {}),
  };
}
