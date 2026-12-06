/**
 * `npm run clean-tests -- <ID_CORRIDA>` (§8.1, punto 2): borra lo que una corrida de pruebas dejó registrado
 * en `tmp/test-runs/<ID_CORRIDA>/` y no alcanzó a limpiar (por ejemplo, si el proceso se cortó).
 * Sin argumento, lista las corridas pendientes. Prohibido con NODE_ENV=production y contra "Database" (el proyecto
 * principal): solo corre contra la base local de pruebas. Los datos viejos de "Database" se limpian una sola vez con
 * scripts/one-time-test-data-cleanup.sql.
 */
import { createAdapters } from '../src/composition/adapters.js';
import { loadConfig } from '../src/config/config.js';
import { SystemClock } from '../src/infrastructure/adapters/system-clock.js';
import { createPool } from '../src/infrastructure/db/pool.js';
import { nullLogger } from '../src/shared/log.js';
import { cleanupRun } from '../tests/support/cleanup.js';
import { assertNotMainProject } from '../tests/support/main-project-guard.js';
import { assertRunId, RunRegistry } from '../tests/support/run-registry.js';
import { testEnvFile } from '../tests/support/real-env.js';

async function main(): Promise<number> {
  if (process.env.NODE_ENV === 'production') {
    console.error('clean-tests: prohibido con NODE_ENV=production');
    return 1;
  }
  const runId = process.argv[2];
  if (!runId) {
    const pending = RunRegistry.pendingRuns();
    console.log(pending.length === 0 ? 'No hay corridas pendientes de limpiar.' : `Corridas pendientes:\n${pending.join('\n')}`);
    return 0;
  }
  assertRunId(runId);
  const registries = RunRegistry.loadAll(runId);
  if (registries.length === 0) {
    console.log(`No hay registros de la corrida ${runId}.`);
    return 0;
  }

  // ORDEN-CC-BACKEND-2 B1.4: las pruebas ya no escriben en "Database", así que esta limpieza tampoco corre contra ella.
  process.loadEnvFile(testEnvFile());
  assertNotMainProject(process.env);
  const config = loadConfig({ ...process.env, NODE_ENV: process.env.NODE_ENV ?? 'development' });
  const pool = createPool({
    url: config.db.url, caPath: config.db.caPath, ...(config.db.ca ? { ca: config.db.ca } : {}), size: 2, statementTimeoutMs: config.db.statementTimeoutMs, logger: nullLogger,
  });
  const adapters = createAdapters(config, nullLogger, new SystemClock());
  try {
    for (const registry of registries) {
      const report = await cleanupRun(registry, {
        db: pool, auth: adapters.authAdmin, storage: adapters.storage, nodeEnv: process.env.NODE_ENV,
      });
      const rows = Object.values(report.deletedRows).reduce((a, b) => a + b, 0);
      console.log(`${runId}: ${rows} filas, ${report.deletedAuthUsers} credenciales y ${report.deletedFiles} archivos borrados; `
        + `${report.anonymizedAdmins} administradores anonimizados (los referencia la bitácora).`);
    }
  } finally {
    await pool.end();
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(`clean-tests: ${(e as Error).message}`);
    process.exit(1);
  },
);
