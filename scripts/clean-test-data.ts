/**
 * `npm run limpiar-pruebas -- <ID_CORRIDA>` (§8.1, punto 2): borra lo que una corrida de pruebas dejó registrado
 * en `tmp/test-runs/<ID_CORRIDA>/` y no alcanzó a limpiar (por ejemplo, si el proceso se cortó).
 * Sin argumento, lista las corridas pendientes. Prohibido con NODE_ENV=production.
 */
import fs from 'node:fs';
import { crearAdaptadores } from '../src/composition/adapters.js';
import { cargarConfiguracion } from '../src/config/config.js';
import { RelojSistema } from '../src/infrastructure/adapters/system-clock.js';
import { crearPool } from '../src/infrastructure/db/pool.js';
import { loggerNulo } from '../src/shared/log.js';
import { cleanupRun } from '../tests/support/cleanup.js';
import { assertRunId, RunRegistry } from '../tests/support/run-registry.js';

async function main(): Promise<number> {
  if (process.env.NODE_ENV === 'production') {
    console.error('limpiar-pruebas: prohibido con NODE_ENV=production');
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

  if (fs.existsSync('.env')) process.loadEnvFile('.env');
  const config = cargarConfiguracion({ ...process.env, NODE_ENV: process.env.NODE_ENV ?? 'development' });
  const pool = crearPool({
    url: config.bd.url, caRuta: config.bd.caRuta, tamano: 2, statementTimeoutMs: config.bd.statementTimeoutMs, logger: loggerNulo,
  });
  const adapters = crearAdaptadores(config, loggerNulo, new RelojSistema());
  try {
    for (const registry of registries) {
      const report = await cleanupRun(registry, {
        db: pool, auth: adapters.administradorAuth, storage: adapters.almacen, nodeEnv: process.env.NODE_ENV,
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
    console.error(`limpiar-pruebas: ${(e as Error).message}`);
    process.exit(1);
  },
);
