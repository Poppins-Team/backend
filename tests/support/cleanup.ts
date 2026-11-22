import type { AlmacenArchivos, Bucket } from '../../src/domain/common/file-storage.js';
import type { AdministradorAuth } from '../../src/domain/identity/ports.js';
import { CLEANUP_ORDER, type RunRegistry } from './run-registry.js';

/**
 * Limpieza segura de una corrida (§8.1, puntos 2 a 4):
 * - borra solo los ids del registro, tabla por tabla en orden de dependencias, siempre con `where <pk> = any($1)`;
 * - un administrador referenciado por la bitácora (solo inserción, RS-21) no se puede borrar: se anonimiza;
 * - después borra las credenciales de Auth y los archivos de la corrida;
 * - se niega a correr con `NODE_ENV=production`.
 */

export interface SqlExecutor {
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
}

export interface CleanupDeps {
  db: SqlExecutor;
  auth: Pick<AdministradorAuth, 'eliminar'>;
  storage: Pick<AlmacenArchivos, 'eliminar'>;
  nodeEnv: string | undefined;
}

export interface CleanupReport {
  deletedRows: Record<string, number>;
  anonymizedAdmins: number;
  deletedAuthUsers: number;
  deletedFiles: number;
}

export async function cleanupRun(registry: RunRegistry, deps: CleanupDeps): Promise<CleanupReport> {
  if (deps.nodeEnv === 'production') {
    throw new Error('limpiar-pruebas: prohibido con NODE_ENV=production');
  }
  const report: CleanupReport = { deletedRows: {}, anonymizedAdmins: 0, deletedAuthUsers: 0, deletedFiles: 0 };

  for (const [table, pk] of CLEANUP_ORDER) {
    const ids = registry.rows(table);
    if (ids.length === 0) continue;
    // Tabla y columna salen de la lista fija CLEANUP_ORDER; los ids van siempre como parámetro.
    const r = await deps.db.query(`delete from ${table} where ${pk} = any($1::uuid[])`, [ids]);
    report.deletedRows[table] = r.rowCount ?? 0;
  }

  for (const adminId of registry.rows('public.administrador')) {
    const used = await deps.db.query(
      'select exists (select 1 from public.bitacora_auditoria where id_administrador = $1) as used', [adminId]);
    if (used.rows[0]?.used === true) {
      await deps.db.query(
        `update public.administrador
            set nombres = 'Administrador de prueba', apellidos = 'Anonimizado',
                correo = 'eliminado+' || id_administrador || '@pruebas.poppins.invalid', id_auth = null
          where id_administrador = $1`, [adminId]);
      report.anonymizedAdmins++;
    } else {
      const r = await deps.db.query('delete from public.administrador where id_administrador = $1', [adminId]);
      report.deletedRows['public.administrador'] = (report.deletedRows['public.administrador'] ?? 0) + (r.rowCount ?? 0);
    }
  }

  for (const authId of registry.authUsers) {
    await deps.auth.eliminar(authId);
    report.deletedAuthUsers++;
  }

  const byBucket = new Map<Bucket, string[]>();
  for (const f of registry.files) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
  for (const [bucket, paths] of byBucket) {
    await deps.storage.eliminar(bucket, paths);
    report.deletedFiles += paths.length;
  }

  registry.discard();
  return report;
}
