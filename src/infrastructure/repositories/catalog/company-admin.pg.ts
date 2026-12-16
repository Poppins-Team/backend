import type { Pool } from 'pg';
import type {
  CompanyAdmin, CompanyAllProfileChanges, CompanyOperationalStatus, CompanyProfileAdmin, CompanyZone, OfferedAddon, OfferedService, ServiceChanges,
} from '../../../domain/catalog/repositories/company-admin.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import { Conflict } from '../../../shared/errors.js';
import type { Mandate } from '../../../shared/mandate.js';
import type { FieldCipher } from '../../db/field-cipher.js';
import { centsToNumeric, numericToCents } from '../../db/money-pg.js';
import { PgRepository } from '../pg-repository.js';

/** Perfil, zonas, servicios y precios de la empresa (módulo catalog, §5.3). Siempre filtrado por `id_empresa`. */
export const MANDATE: Mandate = 'LE';

/** Columnas editables del perfil (lista blanca: los nombres nunca vienen del cliente, RS-09). */
const PROFILE_COLUMNS: Readonly<Record<keyof CompanyAllProfileChanges, string>> = {
  // BACKEND-3 G4: los datos del registro, solo desde el administrador (el servicio lo comprueba).
  legalName: 'razon_social',
  rnc: 'rnc',
  businessEmail: 'correo_empresarial',
  fiscalAddress: 'direccion_fiscal',
  tradeName: 'nombre_comercial',
  description: 'descripcion',
  phone: 'telefono_contacto',
  bank: 'banco',
  accountNumber: 'numero_cuenta',
};

const ZONE_SELECT = `
  select z.id_zona_empresa, z.zona, z.provincia, z.id_sector,
         (select count(*)::int from public.personal p where p.id_zona_empresa = z.id_zona_empresa) as personal
    from public.zona_empresa z`;

const toZone = (r: { id_zona_empresa: string; zona: string; provincia: string; personal: number; id_sector: string | null }): CompanyZone => ({
  zoneId: r.id_zona_empresa, zone: r.zona, province: r.provincia, staffCount: r.personal, sectorId: r.id_sector,
});

/** DEC-11: el número de cuenta se guarda cifrado (contexto propio); las filas anteriores en claro se leen tal cual hasta correr el script. */
export const ACCOUNT_NUMBER_CONTEXT = 'empresa.numero_cuenta';

const duplicated = () => new Conflict('Ya existe una empresa registrada con ese RNC o correo empresarial', 'duplicate_company');

export class CompanyAdminPg extends PgRepository implements CompanyAdmin {
  constructor(pool: Pool, private readonly cipher: FieldCipher) {
    super(pool);
  }

  async profile(companyId: string, tx?: Transaction): Promise<CompanyProfileAdmin | null> {
    const r = (await this.query<{
      razon_social: string; rnc: string; correo_empresarial: string; direccion_fiscal: string; nombre_comercial: string;
      descripcion: string | null; telefono_contacto: string; logo_url: string | null; banco: string | null; numero_cuenta: string | null;
      estado_operativo: CompanyOperationalStatus; fecha_certificacion: Date | null; tasa_comision: string | null;
      calificacion_promedio: string; total_resenas: number;
    }>(tx,
      `select razon_social, rnc, correo_empresarial, direccion_fiscal, nombre_comercial, descripcion, telefono_contacto, logo_url,
              banco, numero_cuenta, estado_operativo, fecha_certificacion, tasa_comision, calificacion_promedio, total_resenas
         from public.empresa where id_empresa = $1`, [companyId])).rows[0];
    return r ? {
      companyId, legalName: r.razon_social, rnc: r.rnc, businessEmail: r.correo_empresarial, fiscalAddress: r.direccion_fiscal,
      tradeName: r.nombre_comercial, description: r.descripcion, phone: r.telefono_contacto, logoPath: r.logo_url,
      bank: r.banco, accountNumber: r.numero_cuenta === null ? null : (r.numero_cuenta.startsWith('v1:') ? this.cipher.decrypt(r.numero_cuenta, ACCOUNT_NUMBER_CONTEXT) : r.numero_cuenta), status: r.estado_operativo, certifiedAt: r.fecha_certificacion,
      commissionRate: r.tasa_comision === null ? null : Number(r.tasa_comision),
      rating: Number(r.calificacion_promedio), totalReviews: r.total_resenas,
    } : null;
  }

  async updateProfile(companyId: string, changes: CompanyAllProfileChanges, tx: Transaction): Promise<void> {
    const entries = (Object.keys(PROFILE_COLUMNS) as (keyof CompanyAllProfileChanges)[]).filter((k) => changes[k] !== undefined);
    if (entries.length === 0) return;
    const sets = entries.map((k, i) => `${PROFILE_COLUMNS[k]} = $${i + 2}`).join(', ');
    await this.query(tx, `update public.empresa set ${sets} where id_empresa = $1`, [companyId, ...entries.map((k) => (k === 'accountNumber' && typeof changes[k] === 'string' ? this.cipher.encrypt(changes[k], ACCOUNT_NUMBER_CONTEXT) : changes[k]))],
      { perConstraint: { empresa_rnc_key: duplicated, empresa_correo_empresarial_key: duplicated } });
  }

  async setLogo(companyId: string, logoPath: string, tx: Transaction): Promise<{ previous: string | null }> {
    const previous = (await this.query<{ logo_url: string | null }>(tx,
      'select logo_url from public.empresa where id_empresa = $1 for update', [companyId])).rows[0]?.logo_url ?? null;
    await this.query(tx, 'update public.empresa set logo_url = $2 where id_empresa = $1', [companyId, logoPath]);
    return { previous };
  }

  async zones(companyId: string): Promise<CompanyZone[]> {
    const r = await this.query<Parameters<typeof toZone>[0]>(undefined, `${ZONE_SELECT} where z.id_empresa = $1 order by z.provincia, z.zona, z.id_zona_empresa`, [companyId]);
    return r.rows.map(toZone);
  }

  async addZone(companyId: string, zone: { zone: string; province: string; sectorId?: string | null }, tx: Transaction): Promise<CompanyZone> {
    const r = await this.query<{ id: string }>(tx,
      'insert into public.zona_empresa (id_empresa, zona, provincia, id_sector) values ($1, $2, $3, $4) returning id_zona_empresa as id',
      [companyId, zone.zone, zone.province, zone.sectorId ?? null]);
    return { zoneId: r.rows[0]!.id, zone: zone.zone, province: zone.province, staffCount: 0, sectorId: zone.sectorId ?? null };
  }

  async updateZone(companyId: string, zoneId: string, changes: { zone?: string; province?: string; sectorId?: string | null }, tx: Transaction): Promise<CompanyZone | null> {
    await this.query(tx,
      `update public.zona_empresa set zona = coalesce($3, zona), provincia = coalesce($4, provincia),
              id_sector = case when $5 then $6::uuid else id_sector end
        where id_zona_empresa = $2 and id_empresa = $1`,
      [companyId, zoneId, changes.zone ?? null, changes.province ?? null, changes.sectorId !== undefined, changes.sectorId ?? null]);
    const r = await this.query<Parameters<typeof toZone>[0]>(tx, `${ZONE_SELECT} where z.id_zona_empresa = $2 and z.id_empresa = $1`, [companyId, zoneId]);
    return r.rows[0] ? toZone(r.rows[0]) : null;
  }

  async deleteZone(companyId: string, zoneId: string, tx: Transaction): Promise<'deleted' | 'not_found' | 'has_staff'> {
    const zone = (await this.query<{ personal: number }>(tx,
      `select (select count(*)::int from public.personal p where p.id_zona_empresa = z.id_zona_empresa) as personal
         from public.zona_empresa z where z.id_zona_empresa = $2 and z.id_empresa = $1 for update`, [companyId, zoneId])).rows[0];
    if (!zone) return 'not_found';
    if (zone.personal > 0) return 'has_staff';
    await this.query(tx, 'delete from public.zona_empresa where id_zona_empresa = $2 and id_empresa = $1', [companyId, zoneId]);
    return 'deleted';
  }

  async zoneBelongs(companyId: string, zoneId: string, tx?: Transaction): Promise<boolean> {
    const r = await this.query(tx, 'select 1 from public.zona_empresa where id_zona_empresa = $2 and id_empresa = $1', [companyId, zoneId]);
    return (r.rowCount ?? 0) > 0;
  }

  async services(companyId: string): Promise<OfferedService[]> {
    const r = await this.query<{ id_categoria: string; nombre: string; descripcion: string | null; precio: string; duracion_estimada: number; activo: boolean;
      precio_referencial: string | null; duracion_referencial: number | null }>(undefined,
      `select se.id_categoria, c.nombre, se.descripcion, se.precio, se.duracion_estimada, se.activo,
              c.precio_referencial, c.duracion_referencial
         from public.servicio_empresa se join public.categoria_servicio c using (id_categoria)
        where se.id_empresa = $1 order by c.orden, c.nombre, se.id_categoria`, [companyId]);
    return r.rows.map((x) => ({
      categoryId: x.id_categoria, categoryName: x.nombre, description: x.descripcion, priceCents: numericToCents(x.precio),
      durationMinutes: x.duracion_estimada, active: x.activo,
      referencePriceCents: x.precio_referencial === null ? null : numericToCents(x.precio_referencial),
      referenceDurationMinutes: x.duracion_referencial,
    }));
  }

  async upsertService(companyId: string, categoryId: string, s: ServiceChanges, tx: Transaction): Promise<'ok' | 'no_category'> {
    const exists = await this.query(tx, 'select 1 from public.categoria_servicio where id_categoria = $1', [categoryId]);
    if ((exists.rowCount ?? 0) === 0) return 'no_category';
    // Primero se edita la oferta que ya existe (lo que no viene se conserva). PostgreSQL revisa los NOT NULL antes de buscar el
    // conflicto, así que un INSERT … ON CONFLICT no sirve para una edición parcial.
    const price = s.priceCents === undefined ? null : centsToNumeric(s.priceCents);
    const edited = await this.query(tx,
      `update public.servicio_empresa
          set precio = coalesce($3::numeric, precio), duracion_estimada = coalesce($4::integer, duracion_estimada),
              descripcion = case when $5::boolean then $6::text else descripcion end, activo = coalesce($7::boolean, activo)
        where id_empresa = $1 and id_categoria = $2`,
      [companyId, categoryId, price, s.durationMinutes ?? null, s.description !== undefined, s.description ?? null, s.active ?? null]);
    if ((edited.rowCount ?? 0) > 0) return 'ok';
    // Al crearla, el precio y la duración son obligatorios (NOT NULL → 400).
    await this.query(tx,
      `insert into public.servicio_empresa (id_empresa, id_categoria, precio, duracion_estimada, descripcion, activo)
       values ($1, $2, $3::numeric, $4::integer, $5::text, coalesce($6::boolean, true))`,
      [companyId, categoryId, price, s.durationMinutes ?? null, s.description ?? null, s.active ?? null]);
    return 'ok';
  }

  async deleteService(companyId: string, categoryId: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx, 'delete from public.servicio_empresa where id_empresa = $1 and id_categoria = $2', [companyId, categoryId]);
    return (r.rowCount ?? 0) > 0;
  }

  async addons(companyId: string): Promise<OfferedAddon[]> {
    const r = await this.query<{ id_servicio_adicional: string; nombre: string; precio: string; activo: boolean }>(undefined,
      `select esa.id_servicio_adicional, sa.nombre, esa.precio, esa.activo
         from public.empresa_servicio_adicional esa join public.servicio_adicional sa using (id_servicio_adicional)
        where esa.id_empresa = $1 order by sa.nombre, esa.id_servicio_adicional`, [companyId]);
    return r.rows.map((x) => ({ addonId: x.id_servicio_adicional, name: x.nombre, priceCents: numericToCents(x.precio), active: x.activo }));
  }

  async upsertAddon(companyId: string, addonId: string, a: { priceCents?: number; active?: boolean }, tx: Transaction): Promise<'ok' | 'no_addon'> {
    const exists = await this.query(tx, 'select 1 from public.servicio_adicional where id_servicio_adicional = $1', [addonId]);
    if ((exists.rowCount ?? 0) === 0) return 'no_addon';
    const price = a.priceCents === undefined ? null : centsToNumeric(a.priceCents);
    const edited = await this.query(tx,
      `update public.empresa_servicio_adicional set precio = coalesce($3::numeric, precio), activo = coalesce($4::boolean, activo)
        where id_empresa = $1 and id_servicio_adicional = $2`,
      [companyId, addonId, price, a.active ?? null]);
    if ((edited.rowCount ?? 0) > 0) return 'ok';
    await this.query(tx,
      `insert into public.empresa_servicio_adicional (id_empresa, id_servicio_adicional, precio, activo)
       values ($1, $2, $3::numeric, coalesce($4::boolean, true))`,
      [companyId, addonId, price, a.active ?? null]);
    return 'ok';
  }

  async deleteAddon(companyId: string, addonId: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx, 'delete from public.empresa_servicio_adicional where id_empresa = $1 and id_servicio_adicional = $2', [companyId, addonId]);
    return (r.rowCount ?? 0) > 0;
  }
}
