import type { Pool } from 'pg';
import type {
  AddonRecord, CatalogAdmin, CatalogDeleteResult, CategoryInput, CategoryRecord,
} from '../../../domain/catalog/repositories/catalog-admin.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import { Conflict } from '../../../shared/errors.js';
import type { Mandate } from '../../../shared/mandate.js';
import { centsToNumeric, numericToCents } from '../../db/money-pg.js';
import { PgRepository } from '../pg-repository.js';

/** Categorías y servicios adicionales del catálogo general (módulo catalog, §5.3). */
export const MANDATE: Mandate = 'LE';

interface CategoryRow {
  id_categoria: string; nombre: string; descripcion: string | null; precio_referencial: string | null; duracion_referencial: number | null; fecha_creacion: Date;
  codigo: string; activa: boolean; orden: number;
}

const toCategory = (r: CategoryRow): CategoryRecord => ({
  categoryId: r.id_categoria, name: r.nombre, description: r.descripcion,
  referencePriceCents: r.precio_referencial === null ? null : numericToCents(r.precio_referencial),
  referenceDurationMinutes: r.duracion_referencial, code: r.codigo, active: r.activa, order: r.orden, createdAt: r.fecha_creacion,
});

const CATEGORY_COLUMNS = 'id_categoria, nombre, descripcion, precio_referencial, duracion_referencial, fecha_creacion, codigo, activa, orden';
const duplicateName = {
  categoria_servicio_nombre_key: () => new Conflict('Ya existe una categoría con ese nombre', 'category_name_taken'),
  ux_categoria_nombre_normalizado: () => new Conflict('Ya existe una categoría con ese nombre', 'category_name_taken'),
  uq_categoria_codigo: () => new Conflict('Ya existe una categoría con ese código', 'category_code_taken'),
};
const duplicateAddon = {
  servicio_adicional_nombre_key: () => new Conflict('Ya existe un servicio adicional con ese nombre', 'duplicate_name'),
  ux_servicio_adicional_nombre_normalizado: () => new Conflict('Ya existe un servicio adicional con ese nombre', 'duplicate_name'),
};

export class CatalogAdminPg extends PgRepository implements CatalogAdmin {
  constructor(pool: Pool) {
    super(pool);
  }

  async listCategories(): Promise<CategoryRecord[]> {
    const r = await this.query<CategoryRow>(undefined, `select ${CATEGORY_COLUMNS} from public.categoria_servicio order by orden, nombre, id_categoria`, []);
    return r.rows.map(toCategory);
  }

  async getCategory(categoryId: string, tx?: Transaction): Promise<CategoryRecord | null> {
    const r = await this.query<CategoryRow>(tx, `select ${CATEGORY_COLUMNS} from public.categoria_servicio where id_categoria = $1`, [categoryId]);
    return r.rows[0] ? toCategory(r.rows[0]) : null;
  }

  async createCategory(input: CategoryInput, tx: Transaction): Promise<string> {
    const r = await this.query<{ id: string }>(tx,
      `insert into public.categoria_servicio (nombre, descripcion, precio_referencial, duracion_referencial, codigo, activa, orden)
       values ($1, $2, $3, $4, $5, $6, coalesce($7::integer, (select coalesce(max(orden), 0) + 10 from public.categoria_servicio)))
       returning id_categoria as id`,
      [input.name, input.description ?? null, input.referencePriceCents === undefined || input.referencePriceCents === null ? null : centsToNumeric(input.referencePriceCents),
        input.referenceDurationMinutes ?? null, input.code ?? null, input.active ?? true, input.order ?? null],
      { perConstraint: duplicateName });
    return r.rows[0]!.id;
  }

  async updateCategory(categoryId: string, c: Partial<CategoryInput>, tx: Transaction): Promise<boolean> {
    // Cada campo se cambia solo si viene (bandera $n); null borra los opcionales.
    const r = await this.query(tx,
      `update public.categoria_servicio
          set nombre = case when $2::boolean then $3::text else nombre end,
              descripcion = case when $4::boolean then $5::text else descripcion end,
              precio_referencial = case when $6::boolean then $7::numeric else precio_referencial end,
              duracion_referencial = case when $8::boolean then $9::integer else duracion_referencial end,
              activa = case when $10::boolean then $11::boolean else activa end,
              orden = case when $12::boolean then $13::integer else orden end
        where id_categoria = $1`,
      [categoryId,
        c.name !== undefined, c.name ?? null,
        c.description !== undefined, c.description ?? null,
        c.referencePriceCents !== undefined, c.referencePriceCents === undefined || c.referencePriceCents === null ? null : centsToNumeric(c.referencePriceCents),
        c.referenceDurationMinutes !== undefined, c.referenceDurationMinutes ?? null,
        c.active !== undefined, c.active ?? null,
        c.order !== undefined, c.order ?? null],
      { perConstraint: duplicateName });
    return (r.rowCount ?? 0) > 0;
  }

  async deleteCategory(categoryId: string, tx: Transaction): Promise<CatalogDeleteResult> {
    const r = await this.query<{ existe: boolean; en_uso: boolean }>(tx,
      `select true as existe,
              exists (select 1 from public.servicio_empresa where id_categoria = $1)
           or exists (select 1 from public.reserva where id_categoria = $1)
           or exists (select 1 from public.personal_categoria where id_categoria = $1) as en_uso
         from public.categoria_servicio where id_categoria = $1 for update`, [categoryId]);
    const row = r.rows[0];
    if (!row) return 'not_found';
    if (row.en_uso) return 'in_use';
    await this.query(tx, 'delete from public.categoria_servicio where id_categoria = $1', [categoryId]);
    return 'deleted';
  }

  async listAddons(): Promise<AddonRecord[]> {
    const r = await this.query<{ id_servicio_adicional: string; nombre: string }>(undefined,
      'select id_servicio_adicional, nombre from public.servicio_adicional order by nombre, id_servicio_adicional', []);
    return r.rows.map((x) => ({ addonId: x.id_servicio_adicional, name: x.nombre }));
  }

  async getAddon(addonId: string, tx?: Transaction): Promise<AddonRecord | null> {
    const r = (await this.query<{ id_servicio_adicional: string; nombre: string }>(tx,
      'select id_servicio_adicional, nombre from public.servicio_adicional where id_servicio_adicional = $1', [addonId])).rows[0];
    return r ? { addonId: r.id_servicio_adicional, name: r.nombre } : null;
  }

  async createAddon(name: string, tx: Transaction): Promise<string> {
    const r = await this.query<{ id: string }>(tx,
      'insert into public.servicio_adicional (nombre) values ($1) returning id_servicio_adicional as id', [name], { perConstraint: duplicateAddon });
    return r.rows[0]!.id;
  }

  async updateAddon(addonId: string, name: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx, 'update public.servicio_adicional set nombre = $2 where id_servicio_adicional = $1', [addonId, name],
      { perConstraint: duplicateAddon });
    return (r.rowCount ?? 0) > 0;
  }

  async deleteAddon(addonId: string, tx: Transaction): Promise<CatalogDeleteResult> {
    const r = await this.query<{ en_uso: boolean }>(tx,
      `select exists (select 1 from public.empresa_servicio_adicional where id_servicio_adicional = $1)
           or exists (select 1 from public.reserva_servicio_adicional where id_servicio_adicional = $1) as en_uso
         from public.servicio_adicional where id_servicio_adicional = $1 for update`, [addonId]);
    const row = r.rows[0];
    if (!row) return 'not_found';
    if (row.en_uso) return 'in_use';
    await this.query(tx, 'delete from public.servicio_adicional where id_servicio_adicional = $1', [addonId]);
    return 'deleted';
  }
}
