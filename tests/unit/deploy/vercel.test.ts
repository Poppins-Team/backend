import fs from 'node:fs';
import tls from 'node:tls';
import type { Pool } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app.js';
import { loadConfig, ConfigError } from '../../../src/config/config.js';
import { SimulatedGateway } from '../../../src/infrastructure/adapters/simulated-gateway.js';
import { SimulatedGatewayStatePg } from '../../../src/infrastructure/repositories/payments/simulated-gateway-state.pg.js';
import { runWorkerTick, type WorkerTasks } from '../../../src/worker-runner.js';
import { applyFile, createReferenceDb } from '../../support/db/ephemeral-db.js';
import { FakeClock } from '../../support/doubles/fake-clock.js';
import { fakeCases } from '../../support/doubles/fake-cases.js';
import { fakeEnvironment } from '../../support/http/test-app.js';

const nullLogger = { child: () => nullLogger, fatal() {}, error() {}, warn() {}, info() {}, debug() {}, trace() {} } as never;
const SECRET = 'secreto-del-worker-de-prueba-0123456789'; // gitleaks:allow (valor ficticio)

function problemsOf(env: Record<string, string>): string[] {
  try {
    loadConfig(env);
    return [];
  } catch (e) {
    if (e instanceof ConfigError) return e.problems.map((p) => p.variable);
    throw e;
  }
}

describe('despliegue en Vercel: configuración', () => {
  it('PR-112-001 · el certificado puede venir en DATABASE_CA sin ruta; sin ninguno de los dos, o con un valor que no es PEM, no arranca [B1]', () => {
    const pem = tls.rootCertificates[0]!;
    const c = loadConfig(fakeEnvironment({ DATABASE_CA_PATH: '', DATABASE_CA: pem.replace(/\n/g, '\\n') }));
    expect(c.db.ca).toBe(pem);
    expect(loadConfig(fakeEnvironment()).db.ca).toBeUndefined();
    const remote = { DATABASE_URL: 'postgresql://usuario:clave@db.ejemplo.com:5432/postgres' };
    expect(problemsOf(fakeEnvironment({ ...remote, DATABASE_CA_PATH: '' }))).toEqual(['DATABASE_CA_PATH']);
    expect(problemsOf(fakeEnvironment({ DATABASE_CA: 'no es un certificado' }))).toEqual(['DATABASE_CA']);
  });

  it('PR-131-001 · PB-01 · una base en este mismo equipo no exige el certificado (la pila local de pruebas no usa TLS); en producción sí [B1.3]', () => {
    expect(problemsOf(fakeEnvironment({ DATABASE_CA_PATH: '' }))).toEqual([]);
    expect(problemsOf(fakeEnvironment({ DATABASE_CA_PATH: '', NODE_ENV: 'production' }))).toContain('DATABASE_CA_PATH');
  });

  it('PR-112-002 · el estado del simulador es memory salvo que se pida database; el secreto del worker es opcional y de 32 o más [B1]', () => {
    const c = loadConfig(fakeEnvironment());
    expect(c.payments.simulatorStore).toBe('memory');
    expect(c.workerTickSecret).toBeUndefined();
    const deployed = loadConfig(fakeEnvironment({ PAYMENTS_SIMULATOR_STORE: 'database', WORKER_TICK_SECRET: SECRET }));
    expect(deployed.payments.simulatorStore).toBe('database');
    expect(deployed.workerTickSecret).toBe(SECRET);
    expect(problemsOf(fakeEnvironment({ WORKER_TICK_SECRET: 'corto', PAYMENTS_SIMULATOR_STORE: 'redis' })).sort())
      .toEqual(['PAYMENTS_SIMULATOR_STORE', 'WORKER_TICK_SECRET']);
  });
});

describe('despliegue en Vercel: disparador del worker', () => {
  const tasks = (overrides: Partial<WorkerTasks> = {}): WorkerTasks => ({
    processOutbox: vi.fn(async () => ({ published: 2, retried: 0, failed: 0 })),
    expireHolds: vi.fn(async () => ({ confirmed: 0, cancelled: 1 })),
    purgeIdempotency: vi.fn(async () => 3),
    ...overrides,
  });
  const appWith = (t: WorkerTasks | null) => createApp({
    cases: fakeCases('notFound'),
    logger: nullLogger,
    http: {
      originsCors: [], globalRateLimitPerMinute: 100, trustProxy: 0,
      ...(t ? { workerTick: { secret: SECRET, run: () => runWorkerTick(t, { logger: nullLogger }) } } : {}),
    },
  });

  it('PR-112-003 · sin secreto la ruta no existe; sin el secreto correcto es 401 y no corre nada [B1]', async () => {
    expect((await request(appWith(null)).post('/internal/worker/tick').set('Authorization', `Bearer ${SECRET}`)).status).toBe(404);
    const t = tasks();
    const app = appWith(t);
    expect((await request(app).post('/internal/worker/tick')).status).toBe(401);
    expect((await request(app).post('/internal/worker/tick').set('Authorization', `Bearer ${SECRET}x`)).status).toBe(401);
    expect(t.processOutbox).not.toHaveBeenCalled();
  });

  it('PR-112-004 · con el secreto corre las tres tareas una vez; si una falla, las demás corren y responde 500 [B1]', async () => {
    const ok = tasks();
    const first = await request(appWith(ok)).post('/internal/worker/tick').set('Authorization', `Bearer ${SECRET}`);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({
      ok: true, tasks: { outbox: { published: 2, retried: 0, failed: 0 }, holds: { confirmed: 0, cancelled: 1 }, idempotency: 3 },
    });
    expect(ok.processOutbox).toHaveBeenCalledTimes(1);

    const broken = tasks({ processOutbox: vi.fn(async () => { throw new Error('CANARIO-detalle'); }) });
    const second = await request(appWith(broken)).post('/internal/worker/tick').set('Authorization', `Bearer ${SECRET}`);
    expect(second.status).toBe(500);
    expect(second.body.tasks).toEqual({ outbox: null, holds: { confirmed: 0, cancelled: 1 }, idempotency: 3 });
    expect(second.text).not.toContain('CANARIO');
    expect(broken.purgeIdempotency).toHaveBeenCalledTimes(1);
  });
});

describe('despliegue en Vercel: estado compartido de la pasarela simulada (M-011)', () => {
  let db: PGlite;
  const scalar = async <T>(sql: string, values: unknown[] = []) => Object.values((await db.query<Record<string, T>>(sql, values)).rows[0]!)[0] as T;

  beforeAll(async () => {
    db = await createReferenceDb();
    await applyFile(db, 'm001');
    await applyFile(db, 'm011');
    await applyFile(db, 'm011');
  }, 60_000);

  afterAll(async () => {
    await db?.close();
  });

  /** Un "proceso": su propia pasarela sobre el mismo estado guardado. */
  const instance = () => new SimulatedGateway({
    signatureSecret: 'secreto-de-firma-de-prueba-0123456789', // gitleaks:allow (valor ficticio)
    urlBaseApi: 'http://localhost:3000', clock: new FakeClock('2026-03-01T10:00:00.000Z'),
    state: new SimulatedGatewayStatePg({ query: (sql: string, values: unknown[]) => db.query(sql, values) } as unknown as Pool),
  });

  it('PR-112-005 · M-011: tabla con RLS, solo poppins_api; es idempotente [B1]', async () => {
    expect(await scalar<boolean>("select relrowsecurity from pg_class where oid = 'interno.pasarela_simulada'::regclass")).toBe(true);
    const privilege = (role: string, priv: string) => scalar<boolean>('select has_table_privilege($1, $2, $3)', [role, 'interno.pasarela_simulada', priv]);
    for (const priv of ['select', 'insert', 'update', 'delete']) {
      expect(await privilege('poppins_api', priv)).toBe(true);
      expect(await privilege('anon', priv)).toBe(false);
      expect(await privilege('authenticated', priv)).toBe(false);
    }
  });

  it('PR-112-006 · el cobro creado en un proceso se paga en otro y se reembolsa en un tercero, sin reembolsar dos veces [B1]', async () => {
    const reference = 'ref-compartida-0001';
    await instance().createSession({ reference, amount: 150000, currency: 'DOP', description: 'Reserva PP-ABC123' });
    const payer = instance();
    const { cuerpo, firma } = await payer.pay(reference, 'aprobado');
    expect(instance().verifyNotification(cuerpo, firma)).toEqual({ reference, result: 'aprobado' });
    expect(await instance().query(reference)).toMatchObject({ result: 'aprobado', amount: 150000, date: new Date('2026-03-01T10:00:00.000Z') });
    // Un resultado ya fijado no cambia, tampoco desde otro proceso.
    await instance().pay(reference, 'rechazado');
    expect((await instance().query(reference)).result).toBe('aprobado');

    const refund = (refundReference: string, amount: number) => instance().refund({ reference, refundReference, amount }).then((r) => r.result);
    expect(await refund('RQ-1', 100000)).toBe('aprobado');
    expect(await refund('RQ-1', 100000)).toBe('aprobado');
    expect(await refund('RQ-2', 60000)).toBe('rechazado');
    expect(await refund('RQ-3', 50000)).toBe('aprobado');
  });

  it('PR-112-007 · un token emitido en un proceso lo reconoce otro; la reversa de M-011 borra la tabla [B1]', async () => {
    const token = await instance().issueToken('4242');
    expect(await instance().queryToken(token)).toEqual({ lastDigits: '4242' });
    expect(await instance().queryToken('tok_sim_desconocido')).toBeNull();
    await applyFile(db, 'm011Reverse');
    await applyFile(db, 'm011Reverse');
    expect(await scalar<boolean>("select to_regclass('interno.pasarela_simulada') is null")).toBe(true);
  });
});

describe('despliegue en Vercel: entrada', () => {
  it('PR-112-008 · server.ts de la raíz importa express y exporta la app sin abrir un puerto [B1]', async () => {
    expect(fs.readFileSync('server.ts', 'utf8')).toMatch(/^import express from 'express';/m);
    const previous = { ...process.env };
    Object.assign(process.env, fakeEnvironment({ LOG_LEVEL: 'silent' }));
    try {
      const { default: app } = await import('../../../server.js');
      expect((await request(app).get('/api/v1/salud')).status).toBe(200);
    } finally {
      process.env = previous;
    }
  });
});
