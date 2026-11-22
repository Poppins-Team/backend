import type pg from 'pg';
import { crearAdaptadores, type Adaptadores } from '../../src/composition/adapters.js';
import type { Configuracion } from '../../src/config/config.js';
import { RelojSistema } from '../../src/infrastructure/adapters/system-clock.js';
import { crearPool } from '../../src/infrastructure/db/pool.js';
import { loggerNulo } from '../../src/shared/log.js';
import { cleanupRun, type CleanupReport } from './cleanup.js';
import { TestDataFactory } from './factories.js';
import { configuracionReal } from './real-env.js';
import { RunRegistry } from './run-registry.js';
import { idCorrida } from './test-run.js';

/**
 * Todo lo que necesita una prueba que crea datos en el proyecto real (§8.1): la configuración, el pool como
 * `poppins_api`, los adaptadores, el registro de la corrida, las fábricas y la limpieza. Uso:
 *
 *   const run = await startTestRun();
 *   afterAll(() => run.finish());
 */
export interface TestRunContext {
  runId: string;
  config: Configuracion;
  pool: pg.Pool;
  adapters: Adaptadores;
  registry: RunRegistry;
  factory: TestDataFactory;
  /** Limpia lo registrado y cierra el pool. Se puede llamar una sola vez. */
  finish(): Promise<CleanupReport>;
}

export async function startTestRun(): Promise<TestRunContext> {
  const config = configuracionReal();
  const pool = crearPool({
    url: config.bd.url, caRuta: config.bd.caRuta, tamano: 3, statementTimeoutMs: config.bd.statementTimeoutMs, logger: loggerNulo,
  });
  const adapters = crearAdaptadores(config, loggerNulo, new RelojSistema());
  const runId = idCorrida();
  const registry = new RunRegistry(runId);
  const factory = new TestDataFactory({
    db: pool,
    auth: adapters.administradorAuth,
    registry,
    sessions: { supabaseUrl: config.supabase.url, anonKey: config.supabase.llaveAnonima },
  });

  let finished = false;
  return {
    runId, config, pool, adapters, registry, factory,
    async finish() {
      if (finished) throw new Error('La corrida ya se limpió');
      finished = true;
      try {
        return await cleanupRun(registry, {
          db: pool, auth: adapters.administradorAuth, storage: adapters.almacen, nodeEnv: process.env.NODE_ENV,
        });
      } finally {
        await pool.end();
      }
    },
  };
}
