import type pg from 'pg';
import { SuperadminAlreadyExistsError, type SuperadminProfile, type SuperadminStore } from './superadmin.js';

/** Implementación con `pg` como `poppins_api` del almacén que usa `create-superadmin`. */
export class SuperadminStorePg implements SuperadminStore {
  constructor(private readonly pool: pg.Pool) {}

  async missingMigrations(): Promise<string[]> {
    const r = await this.pool.query<{ consent: boolean; level: boolean }>(
      `select to_regclass('interno.consentimiento') is not null as consent,
              exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
                       where t.typname = 'nivel_permiso_admin' and e.enumlabel = 'superadmin') as level`);
    const row = r.rows[0];
    const missing: string[] = [];
    if (!row?.consent) missing.push('M-001 (esquema interno)');
    if (!row?.level) missing.push('M-002 (nivel superadmin)');
    return missing;
  }

  async superadminExists(): Promise<boolean> {
    const r = await this.pool.query<{ exists: boolean }>(
      "select exists (select 1 from public.administrador where nivel_permiso::text = 'superadmin') as exists");
    return r.rows[0]?.exists === true;
  }

  async insertProfile(p: SuperadminProfile): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      // Dos ejecuciones simultáneas del script no pueden crear dos superadmins.
      await client.query("select pg_advisory_xact_lock(hashtext('poppins:create-superadmin'))");
      const exists = await client.query<{ exists: boolean }>(
        "select exists (select 1 from public.administrador where nivel_permiso::text = 'superadmin') as exists");
      if (exists.rows[0]?.exists) throw new SuperadminAlreadyExistsError();
      await client.query(
        `insert into public.administrador (id_administrador, id_auth, nombres, apellidos, correo, nivel_permiso)
         values ($1, $2, $3, $4, $5, 'superadmin')`,
        [p.adminId, p.authId, p.firstNames, p.lastNames, p.email]);
      await client.query(
        `insert into interno.consentimiento (id_auth, rol, version_politica, canal)
         values ($1, 'administrador', $2, 'script')`,
        [p.authId, p.policyVersion]);
      await client.query('commit');
    } catch (e) {
      await client.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }
}
