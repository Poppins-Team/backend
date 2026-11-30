import type { Pool } from 'pg';
import type { SettingKey, SettingsStore, StoredSetting } from '../../../domain/administration/repositories/settings.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Parámetros generales, `interno.parametro` (módulo administration, §5.3). */
export const MANDATE: Mandate = 'LE';

interface Row {
  clave: SettingKey; valor: string | null; descripcion: string; fecha_actualizacion: Date; id_administrador: string | null;
}

const toStored = (r: Row): StoredSetting => ({
  key: r.clave, value: r.valor === null ? null : Number(r.valor), description: r.descripcion,
  updatedAt: r.fecha_actualizacion, adminId: r.id_administrador,
});

export class SettingsPg extends PgRepository implements SettingsStore {
  constructor(pool: Pool) {
    super(pool);
  }

  async all(tx?: Transaction): Promise<StoredSetting[]> {
    const r = await this.query<Row>(tx, 'select clave, valor, descripcion, fecha_actualizacion, id_administrador from interno.parametro order by clave');
    return r.rows.map(toStored);
  }

  async lockAll(tx: Transaction): Promise<StoredSetting[]> {
    const r = await this.query<Row>(tx, 'select clave, valor, descripcion, fecha_actualizacion, id_administrador from interno.parametro order by clave for update');
    return r.rows.map(toStored);
  }

  async seedMissing(defaults: readonly { key: SettingKey; value: number | null; description: string }[]): Promise<void> {
    // Una sentencia por clave: si dos procesos arrancan a la vez, el que llega segundo no cambia nada.
    for (const d of defaults) {
      await this.query(undefined,
        'insert into interno.parametro (clave, valor, descripcion) values ($1, $2, $3) on conflict (clave) do nothing',
        [d.key, d.value === null ? null : d.value.toFixed(2), d.description]);
    }
  }

  async update(changes: readonly { key: SettingKey; value: number | null }[], adminId: string, tx: Transaction): Promise<void> {
    for (const c of changes) {
      await this.query(tx,
        'update interno.parametro set valor = $2, fecha_actualizacion = now(), id_administrador = $3 where clave = $1',
        [c.key, c.value === null ? null : c.value.toFixed(2), adminId]);
    }
  }
}
