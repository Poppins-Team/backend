/**
 * `tsx scripts/encrypt-bank-accounts.ts` (DEC-11, ORDEN-CC-BACKEND-2 B5.7): cifra con `FieldCipher` los `empresa.numero_cuenta`
 * que siguen en claro. Idempotente: las filas que ya empiezan con `v1:` se saltan. Lo corre Randy una vez, con la
 * `ENCRYPTION_KEY` del proyecto, después de desplegar este cambio. Con `--dry-run` solo cuenta.
 */
import { loadConfig } from '../src/config/config.js';
import { createPool } from '../src/infrastructure/db/pool.js';
import { FieldCipher } from '../src/infrastructure/db/field-cipher.js';
import { ACCOUNT_NUMBER_CONTEXT } from '../src/infrastructure/repositories/catalog/company-admin.pg.js';
import { nullLogger } from '../src/shared/log.js';

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const config = loadConfig(process.env);
  const pool = createPool({
    url: config.db.url, caPath: config.db.caPath, ...(config.db.ca ? { ca: config.db.ca } : {}), size: 2, statementTimeoutMs: config.db.statementTimeoutMs, logger: nullLogger,
  });
  const cipher = new FieldCipher(config.encryptionKey);
  try {
    const rows = (await pool.query<{ id_empresa: string; numero_cuenta: string }>(
      "select id_empresa, numero_cuenta from public.empresa where numero_cuenta is not null and numero_cuenta not like 'v1:%'")).rows;
    console.log(`${rows.length} número(s) de cuenta en claro${dryRun ? ' (simulacro: no se cambia nada)' : ''}.`);
    if (dryRun) return;
    for (const r of rows) {
      await pool.query('update public.empresa set numero_cuenta = $2 where id_empresa = $1 and numero_cuenta = $3',
        [r.id_empresa, cipher.encrypt(r.numero_cuenta, ACCOUNT_NUMBER_CONTEXT), r.numero_cuenta]);
    }
    console.log('Listo.');
  } finally {
    await pool.end();
  }
}

main().catch((e: unknown) => {
  console.error(`encrypt-bank-accounts: ${(e as Error).message}`);
  process.exit(1);
});
