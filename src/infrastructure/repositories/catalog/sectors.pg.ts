import type { Pool } from 'pg';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { SectorFilter, SectorInput, SectorRecord, Sectors } from '../../../domain/catalog/repositories/sectors.js';
import { Conflict } from '../../../shared/errors.js';
import type { Mandate } from '../../../shared/mandate.js';
import { normalizedSectorSql } from '../../db/sector-sql.js';
import { PgRepository } from '../pg-repository.js';

/** Catálogo de sectores (BACKEND-3 G2, M-022): módulo catalog, lectura y escritura. */
export const MANDATE: Mandate = 'LE';

interface Row { id_sector: string; nombre: string; provincia: string; activo: boolean; fecha_creacion: Date }
const toSector = (r: Row): SectorRecord => ({ sectorId: r.id_sector, name: r.nombre, province: r.provincia, active: r.activo, createdAt: r.fecha_creacion });
const COLUMNS = 'id_sector, nombre, provincia, activo, fecha_creacion';
/** Espacios simples y sin los de los extremos: así se guarda el nombre. */
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();

/** La carrera entre dos altas iguales la resuelve el índice único de M-022. */
const DUPLICATE = { uq_sector_nombre_provincia: () => new Conflict('Ya existe un sector con ese nombre en esa provincia', 'sector_name_taken') };

/** Otro sector con el mismo nombre normalizado en la misma provincia (sin mayúsculas ni espacios en los extremos). */
const SAME_NAME = `select 1 from public.sector
                    where ${normalizedSectorSql('nombre')} = ${normalizedSectorSql('$1::text')}
                      and lower(btrim(provincia)) = lower(btrim($2::text))
                      and ($3::uuid is null or id_sector <> $3::uuid)`;

export class SectorsPg extends PgRepository implements Sectors {
  constructor(pool: Pool) {
    super(pool);
  }

  async list(filter: SectorFilter, page?: { limit: number; offset: number }): Promise<{ items: SectorRecord[]; total: number }> {
    const where = `where ($1::boolean is null or activo = $1::boolean)
                     and ($2::text is null or lower(btrim(provincia)) = lower(btrim($2::text)))
                     and ($3::text is null or ${normalizedSectorSql('nombre')} like '%' || ${normalizedSectorSql('$3::text')} || '%')`;
    const params = [filter.active ?? null, filter.province ?? null, filter.q ?? null];
    const [rows, count] = await Promise.all([
      this.query<Row>(undefined,
        `select ${COLUMNS} from public.sector ${where}
          order by lower(nombre), lower(provincia), id_sector
          limit $4 offset $5`, [...params, page?.limit ?? null, page?.offset ?? 0]),
      this.query<{ n: number }>(undefined, `select count(*)::int as n from public.sector ${where}`, params),
    ]);
    return { items: rows.rows.map(toSector), total: count.rows[0]?.n ?? 0 };
  }

  async get(sectorId: string, tx?: Transaction): Promise<SectorRecord | null> {
    const r = await this.query<Row>(tx, `select ${COLUMNS} from public.sector where id_sector = $1`, [sectorId]);
    return r.rows[0] ? toSector(r.rows[0]) : null;
  }

  async create(input: SectorInput, tx: Transaction): Promise<{ kind: 'created'; sectorId: string } | { kind: 'duplicate' }> {
    const name = tidy(input.name);
    const province = tidy(input.province);
    if (((await this.query(tx, SAME_NAME, [name, province, null])).rowCount ?? 0) > 0) return { kind: 'duplicate' };
    const r = await this.query<{ id_sector: string }>(tx,
      'insert into public.sector (nombre, provincia) values ($1, $2) returning id_sector', [name, province], { perConstraint: DUPLICATE });
    return { kind: 'created', sectorId: r.rows[0]!.id_sector };
  }

  async update(sectorId: string, changes: Partial<SectorInput> & { active?: boolean }, tx: Transaction): Promise<'updated' | 'not_found' | 'duplicate'> {
    const current = (await this.query<Row>(tx, `select ${COLUMNS} from public.sector where id_sector = $1 for update`, [sectorId])).rows[0];
    if (!current) return 'not_found';
    const name = changes.name !== undefined ? tidy(changes.name) : current.nombre;
    const province = changes.province !== undefined ? tidy(changes.province) : current.provincia;
    if (((await this.query(tx, SAME_NAME, [name, province, sectorId])).rowCount ?? 0) > 0) return 'duplicate';
    await this.query(tx, 'update public.sector set nombre = $2, provincia = $3, activo = coalesce($4, activo) where id_sector = $1',
      [sectorId, name, province, changes.active ?? null], { perConstraint: DUPLICATE });
    return 'updated';
  }

  async delete(sectorId: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx, 'delete from public.sector where id_sector = $1', [sectorId]);
    return (r.rowCount ?? 0) > 0;
  }
}
