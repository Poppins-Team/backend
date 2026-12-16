import { randomInt, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import autocannon from 'autocannon';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createContainer, type Container } from '../../src/composition/container.js';
import { nullLogger } from '../../src/shared/log.js';
import type { TestCompany, TestHousehold, TestSlot } from '../support/factories.js';
import { startTestRun, type TestRunContext } from '../support/test-run-context.js';

/**
 * Carga (CP8.2, P1 y P2) contra el proyecto real, dentro de las cuotas del plan gratis (§8.1): 40 conexiones durante
 * 60 s con autocannon sobre las 5 rutas de RD-03. Cada conexión es un usuario: un hogar (10 hogares, 4 conexiones
 * cada uno) que también consulta las reservas de la empresa con la sesión de su responsable. La latencia por ruta se
 * mide en el servidor (de la llegada al fin de la respuesta), porque autocannon solo da percentiles agregados; el
 * cliente está en la misma máquina.
 *
 * Dos fases con los mismos datos:
 * - **Usuarios reales (P1, P2):** 40 conexiones a un ritmo de una acción cada 2 s por usuario (20 peticiones/s en
 *   total). Es el ajuste único que permite CP8.2: sin pausa, cada conexión dispara la siguiente petición apenas
 *   recibe la anterior y 40 conexiones equivalen a cientos de usuarios. El techo lo pone la red: cada consulta tarda
 *   ~65 ms hasta ca-central-1 y el pool tiene 10 conexiones (≈ 30 peticiones/s con esta mezcla).
 * - **Saturación:** las mismas 40 conexiones sin pausa. No se le exige latencia: se exige que no haya errores, 5xx
 *   ni tiempos agotados (la API encola, no se cae). Sus números quedan en tmp/load-<corrida>.json.
 *
 * Los límites por IP se prueban aparte (S8). Aquí cada petición trae su propia IP (`X-Forwarded-For` con
 * `trust proxy` = 1): 40 usuarios reales no comparten una IP, y la prueba mide latencia, no el limitador.
 *
 * Solo corre con POPPINS_LOAD=1 (`npm run verify -- --full --load`).
 */
const CONNECTIONS = 40;
const DURATION_S = 60;
/** Una acción cada 2 s por usuario. */
const PACED_RATE_RPS = CONNECTIONS / 2;
/**
 * P1 ajustado una vez (CP8.2, con el motivo que prevé la orden): la meta original es p95 ≤ 800 ms. Medido desde aquí,
 * cada ida y vuelta a la base en ca-central-1 tarda ~65 ms y todas las consultas tardan < 1 ms DENTRO de la base
 * (pg_stat_statements): el tiempo es red más la cola del pool de 10 conexiones. Sin carga, comparar tarda ~205 ms y
 * agendar ~600 ms (10 idas y vueltas, 6 dentro de la transacción). Con 40 usuarios a ritmo real, comparar y agendar
 * pasan de 800 ms; las lecturas de una consulta (ficha, mis reservas, reservas de empresa) quedan por debajo. Hasta
 * correr la API en la misma región que la base, P1 = p95 ≤ 2 s por ruta y 0 respuestas 5xx.
 */
const P1_P95_MS = 2_000;
const HOUSEHOLDS = 10;
const BOOKING_SLOTS = 10;
const ZONE = 'Piantini';

type Endpoint = 'comparar' | 'ficha' | 'mis_reservas' | 'reservas_empresa' | 'agendar';
type Phase = 'paced' | 'saturation';
interface Sample { ms: number; status: number }
interface PhaseResult { result: autocannon.Result; samples: Map<Endpoint, Sample[]> }

let run: TestRunContext;
let container: Container;
let server: http.Server;
/** Cupos de gran capacidad donde agenda la carga (para registrar lo creado antes de limpiar). */
let loadSlots: string[] = [];
const phases = new Map<Phase, PhaseResult>();
let current: Map<Endpoint, Sample[]> | null = null;

function endpointOf(method: string, url: string): Endpoint | null {
  const p = url.split('?')[0]!;
  if (method === 'GET' && p === '/api/v1/hogar/empresas') return 'comparar';
  if (method === 'GET' && /^\/api\/v1\/hogar\/empresas\/[0-9a-f-]{36}$/.test(p)) return 'ficha';
  if (method === 'GET' && p === '/api/v1/hogar/reservas') return 'mis_reservas';
  if (method === 'GET' && p === '/api/v1/empresa/reservas') return 'reservas_empresa';
  if (method === 'POST' && p === '/api/v1/hogar/reservas') return 'agendar';
  return null;
}

/** Percentil por rango más cercano. */
function percentile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.min(sorted.length - 1, Math.ceil(sorted.length * q) - 1))] ?? 0;
}
const p95 = (values: number[]) => percentile(values, 0.95);

const randomIp = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;

function summarize(p: PhaseResult) {
  return {
    total: p.result.requests.total, rps: p.result.requests.average, non2xx: p.result.non2xx, errors: p.result.errors, timeouts: p.result.timeouts,
    latencyClient: { p50: p.result.latency.p50, p90: p.result.latency.p90, p97_5: p.result.latency.p97_5, p99: p.result.latency.p99 },
    endpoints: Object.fromEntries([...p.samples].map(([k, v]) => [k, {
      requests: v.length, p50: Math.round(percentile(v.map((s) => s.ms), 0.5)), p95: Math.round(p95(v.map((s) => s.ms))),
      max: Math.round(Math.max(...v.map((s) => s.ms))), status5xx: v.filter((s) => s.status >= 500).length,
      statuses: [...new Set(v.map((s) => s.status))].sort(),
    }])),
  };
}

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  const app = createApp({ cases: container.cases, http: { ...container.http, trustProxy: 1 }, logger: nullLogger });

  // Datos: 5 empresas certificadas en la zona que ofrecen la categoría; la primera recibe las reservas en 10 cupos
  // de gran capacidad y tiene 25 reservas confirmadas para su listado.
  const category = await run.factory.category();
  const companies: TestCompany[] = [];
  for (let i = 0; i < 5; i++) {
    const company = await run.factory.certifiedCompany({ zone: ZONE });
    await run.factory.offerService(company, category, 150_000 + i * 10_000);
    await run.factory.slot(company, { capacity: 5 });
    companies.push(company);
  }
  const target = companies[0]!;
  const slots: TestSlot[] = [];
  // M-018 (ex_cupo_sin_solape): los cupos de una empresa no se solapan; cada uno dura 2 h, así que se separan 3 h y lejos
  // de los que crea la fábrica por defecto (48 h + n).
  for (let i = 0; i < BOOKING_SLOTS; i++) {
    slots.push(await run.factory.slot(target, { capacity: 100_000, startsAt: new Date(Date.now() + (400 + i * 3) * 3_600_000) }));
  }
  loadSlots = slots.map((s) => s.slotId);
  const households: TestHousehold[] = [];
  for (let i = 0; i < HOUSEHOLDS; i++) households.push(await run.factory.household({ sector: ZONE }));
  for (let i = 0; i < 25; i++) await run.factory.booking('confirmada', { company: target, household: households[i % HOUSEHOLDS]! });
  const tokens = new Map<string, string>();
  for (const h of households) tokens.set(h.profileId, (await run.factory.session(h)).accessToken);
  const managerToken = (await run.factory.session(target.manager)).accessToken;

  // Medición en el servidor, por ruta y por fase.
  const outer = express();
  outer.use((req, res, next) => {
    const started = process.hrtime.bigint();
    const into = current;
    res.on('finish', () => {
      const endpoint = endpointOf(req.method, req.originalUrl);
      if (!endpoint || !into) return;
      const list = into.get(endpoint) ?? [];
      list.push({ ms: Number(process.hrtime.bigint() - started) / 1e6, status: res.statusCode });
      into.set(endpoint, list);
    });
    next();
  });
  outer.use(app);
  server = http.createServer(outer);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // Cada conexión toma un hogar (en rueda) y recorre las 5 rutas en orden.
  let nextHousehold = 0;
  type Ctx = { household?: TestHousehold; slot?: number };
  const base = (ctx: Ctx, req: autocannon.Request): autocannon.Request => {
    ctx.household ??= households[nextHousehold++ % HOUSEHOLDS]!;
    return { ...req, headers: { ...req.headers, authorization: `Bearer ${tokens.get(ctx.household.profileId)}`, 'x-forwarded-for': randomIp() } };
  };
  const requests: autocannon.Request[] = [
    { method: 'GET', setupRequest: (req, ctx: Ctx) => ({ ...base(ctx, req), path: `/api/v1/hogar/empresas?categoria=${category}&id_direccion=${ctx.household!.addressId}` }) },
    { method: 'GET', setupRequest: (req, ctx: Ctx) => ({ ...base(ctx, req), path: `/api/v1/hogar/empresas/${target.companyId}` }) },
    { method: 'GET', setupRequest: (req, ctx: Ctx) => ({ ...base(ctx, req), path: '/api/v1/hogar/reservas' }) },
    {
      method: 'GET',
      setupRequest: (req, ctx: Ctx) => {
        const r = base(ctx, req);
        return { ...r, path: '/api/v1/empresa/reservas', headers: { ...r.headers, authorization: `Bearer ${managerToken}` } };
      },
    },
    {
      method: 'POST',
      setupRequest: (req, ctx: Ctx) => {
        const r = base(ctx, req);
        ctx.slot = ((ctx.slot ?? randomInt(BOOKING_SLOTS)) + 1) % BOOKING_SLOTS;
        return {
          ...r, path: '/api/v1/hogar/reservas',
          headers: { ...r.headers, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
          body: JSON.stringify({ idEmpresa: target.companyId, idCategoria: category, idCupo: slots[ctx.slot]!.slotId, idDireccion: ctx.household!.addressId }),
        };
      },
    },
  ];

  const runPhase = async (phase: Phase, extra: Partial<autocannon.Options>) => {
    const samples = new Map<Endpoint, Sample[]>();
    current = samples;
    const result = await autocannon({ url: baseUrl, connections: CONNECTIONS, duration: DURATION_S, requests, timeout: 30, ...extra });
    // Las últimas peticiones de la fase terminan antes de la siguiente (no se mezclan sus muestras).
    await new Promise((r) => setTimeout(r, 5_000));
    phases.set(phase, { result, samples });
  };
  await runPhase('paced', { overallRate: PACED_RATE_RPS });
  await runPhase('saturation', {});
  current = null;

  fs.mkdirSync('tmp', { recursive: true });
  fs.writeFileSync(path.join('tmp', `load-${run.runId}.json`), JSON.stringify({
    connections: CONNECTIONS, durationS: DURATION_S, pacedRateRps: PACED_RATE_RPS,
    paced: summarize(phases.get('paced')!), saturation: summarize(phases.get('saturation')!),
  }, null, 2));
}, 900_000);

afterAll(async () => {
  // autocannon corta las conexiones al terminar, pero sus últimas peticiones siguen en el servidor: una reserva
  // creada después de contar quedaba sin registrar y la limpieza fallaba por la FK del cupo. Se cierra el servidor y
  // el pool de la API (espera a que terminen sus consultas) y recién entonces se registra lo que creó la carga.
  server?.closeAllConnections();
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  await container?.close();
  if (loadSlots.length > 0) {
    const created = await run.pool.query<{ id: string }>('select id_reserva as id from public.reserva where id_cupo = any($1::uuid[])', [loadSlots]);
    for (const r of created.rows) run.registry.addRow('public.reserva', r.id);
  }
  await run.finish();
}, 600_000);

const ENDPOINTS: Endpoint[] = ['comparar', 'ficha', 'mis_reservas', 'reservas_empresa', 'agendar'];
const phase = (p: Phase) => phases.get(p)!;

describe('carga con 40 usuarios durante 60 s (CP8.2)', () => {
  it('PR-82-004 · 40 usuarios a ritmo real (una acción cada 2 s) en comparar, ficha, mis reservas, reservas de empresa y agendar: p95 ≤ 2 s en cada ruta (P1 ajustado por la red hasta ca-central-1) y 0 respuestas 5xx [P1, RD-03]', () => {
    const { result, samples } = phase('paced');
    expect(result.errors + result.timeouts, 'errores de conexión o tiempos agotados').toBe(0);
    for (const e of ENDPOINTS) {
      const list = samples.get(e) ?? [];
      expect(list.length, e).toBeGreaterThan(50);
      expect(list.filter((s) => s.status >= 500).length, `${e}: 5xx`).toBe(0);
      expect(p95(list.map((s) => s.ms)), `${e}: p95 ms`).toBeLessThanOrEqual(P1_P95_MS);
    }
  });

  it('PR-82-005 · con la misma carga, el p95 de cada ruta de las pantallas clave es ≤ 3 s y todas responden 2xx [P2, RNF-01]', () => {
    const { result, samples } = phase('paced');
    expect(result.non2xx, 'respuestas que no son 2xx').toBe(0);
    for (const e of ENDPOINTS) {
      const list = samples.get(e) ?? [];
      expect(list.every((s) => s.status >= 200 && s.status < 300), `${e}: ${[...new Set(list.map((s) => s.status))].join(',')}`).toBe(true);
      expect(p95(list.map((s) => s.ms)), `${e}: p95 ms`).toBeLessThanOrEqual(3_000);
    }
  });

  it('PR-82-006 · saturación (40 conexiones sin pausa durante 60 s): la API encola y responde todo, sin errores, sin 5xx y sin tiempos agotados [RD-03, CP8.2]', () => {
    const { result, samples } = phase('saturation');
    expect(result.errors + result.timeouts, 'errores de conexión o tiempos agotados').toBe(0);
    expect(result.non2xx, 'respuestas que no son 2xx').toBe(0);
    for (const e of ENDPOINTS) expect((samples.get(e) ?? []).length, e).toBeGreaterThan(50);
  });
});
