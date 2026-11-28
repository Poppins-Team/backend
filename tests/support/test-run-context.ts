import type pg from 'pg';
import { createAdapters, type Adapters } from '../../src/composition/adapters.js';
import type { Config } from '../../src/config/config.js';
import { SystemClock } from '../../src/infrastructure/adapters/system-clock.js';
import { createPool } from '../../src/infrastructure/db/pool.js';
import { nullLogger } from '../../src/shared/log.js';
import { cleanupRun, type CleanupReport } from './cleanup.js';
import { TestDataFactory } from './factories.js';
import { realConfig } from './real-env.js';
import { RunRegistry } from './run-registry.js';
import { newRunId } from './test-run.js';

/**
 * Todo lo que necesita una prueba que crea datos en el proyecto real (§8.1): la configuración, el pool como
 * `poppins_api`, los adaptadores, el registro de la corrida, las fábricas y la limpieza. Uso:
 *
 *   const run = await startTestRun();
 *   afterAll(() => run.finish());
 */
export interface TestRunContext {
  runId: string;
  config: Config;
  pool: pg.Pool;
  adapters: Adapters;
  registry: RunRegistry;
  factory: TestDataFactory;
  /** Limpia lo registrado y cierra el pool. Se puede llamar una sola vez. */
  finish(): Promise<CleanupReport>;
}

export async function startTestRun(): Promise<TestRunContext> {
  const config = realConfig();
  const pool = createPool({
    url: config.db.url, pathCa: config.db.pathCa, size: 3, statementTimeoutMs: config.db.statementTimeoutMs, logger: nullLogger,
  });
  const adapters = createAdapters(config, nullLogger, new SystemClock());
  const runId = newRunId();
  const registry = new RunRegistry(runId);
  const factory = new TestDataFactory({
    db: pool,
    auth: adapters.authAdmin,
    registry,
    sessions: { supabaseUrl: config.supabase.url, anonKey: config.supabase.anonKey },
  });

  let finished = false;
  return {
    runId, config, pool, adapters, registry, factory,
    async finish() {
      if (finished) throw new Error('La corrida ya se limpió');
      finished = true;
      try {
        return await cleanupRun(registry, {
          db: pool, auth: adapters.authAdmin, storage: adapters.storage, nodeEnv: process.env.NODE_ENV,
        });
      } finally {
        await pool.end();
      }
    },
  };
}
