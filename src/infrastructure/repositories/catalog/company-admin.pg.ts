import type { Pool } from 'pg';
import type {
  CompanyAdmin, CompanyOperationalStatus, CompanyProfileAdmin, CompanyProfileChanges, CompanyZone, OfferedAddon, OfferedService,
} from '../../../domain/catalog/repositories/company-admin.js';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { Mandato } from '../../../shared/mandate.js';
import { centavosANumeric, numericACentavos } from '../../db/money-pg.js';
import { RepositorioPg } from '../pg-repository.js';

/** Perfil, zonas, servicios y precios de la empresa (módulo catalog, §5.3). Siempre filtrado por `id_empresa`. */
export const MANDATO: Mandato = 'LE';

/** Columnas editables del perfil (lista blanca: los nombres nunca vienen del cliente, RS-09). */
const PROFILE_COLUMNS: Readonly<Record<keyof CompanyProfileChanges, string>> = {
  tradeName: 'nombre_comercial',
  description: 'descripcion',
  phone: 'telefono_contacto',
  bank: 'banco',
  accountNumber: 'numero_cuenta',
};

const ZONE_SELECT = `
  select z.id_zona_empresa, z.zona, z.provincia,
         (select count(*)::int from public.personal p where p.id_zona_empresa = z.id_zona_empresa) as personal
    from public.zona_empresa z`;

const toZone = (r: { id_zona_empresa: string; zona: string; provincia: string; personal: number }): CompanyZone => ({
  zoneId: r.id_zona_empresa, zone: r.zona, province: r.provincia, staffCount: r.personal,
});

export class CompanyAdminPg extends RepositorioPg implements CompanyAdmin {
  constructor(pool: Pool) {
    super(pool);
  }

  async profile(companyId: string, tx?: Transaccion): Promise<CompanyProfileAdmin | null> {
    const r = (await this.consultar<{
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
      bank: r.banco, accountNumber: r.numero_cuenta, status: r.estado_operativo, certifiedAt: r.fecha_certificacion,
      commissionRate: r.tasa_comision === null ? null : Number(r.tasa_comision),
      rating: Number(r.calificacion_promedio), totalReviews: r.total_resenas,
    } : null;
  }

  async updateProfile(companyId: string, changes: CompanyProfileChanges, tx: Transaccion): Promise<void> {
    const entries = (Object.keys(PROFILE_COLUMNS) as (keyof CompanyProfileChanges)[]).filter((k) => changes[k] !== undefined);
    if (entries.length === 0) return;
    const sets = entries.map((k, i) => `${PROFILE_COLUMNS[k]} = $${i + 2}`).join(', ');
    await this.consultar(tx, `update public.empresa set ${sets} where id_empresa = $1`, [companyId, ...entries.map((k) => changes[k])]);
  }

  async setLogo(companyId: string, logoPath: string, tx: Transaccion): Promise<{ previous: string | null }> {
    const previous = (await this.consultar<{ logo_url: string | null }>(tx,
      'select logo_url from public.empresa where id_empresa = $1 for update', [companyId])).rows[0]?.logo_url ?? null;
    await this.consultar(tx, 'update public.empresa set logo_url = $2 where id_empresa = $1', [companyId, logoPath]);
    return { previous };
  }

  async zones(companyId: string): Promise<CompanyZone[]> {
    const r = await this.consultar<Parameters<typeof toZone>[0]>(undefined, `${ZONE_SELECT} where z.id_empresa = $1 order by z.provincia, z.zona, z.id_zona_empresa`, [companyId]);
    return r.rows.map(toZone);
  }

  async addZone(companyId: string, zone: { zone: string; province: string }, tx: Transaccion): Promise<CompanyZone> {
    const r = await this.consultar<{ id: string }>(tx,
      'insert into public.zona_empresa (id_empresa, zona, provincia) values ($1, $2, $3) returning id_zona_empresa as id', [companyId, zone.zone, zone.province]);
    return { zoneId: r.rows[0]!.id, zone: zone.zone, province: zone.province, staffCount: 0 };
  }

  async updateZone(companyId: string, zoneId: string, changes: { zone?: string; province?: string }, tx: Transaccion): Promise<CompanyZone | null> {
    await this.consultar(tx,
      `update public.zona_empresa set zona = coalesce($3, zona), provincia = coalesce($4, provincia)
        where id_zona_empresa = $2 and id_empresa = $1`, [companyId, zoneId, changes.zone ?? null, changes.province ?? null]);
    const r = await this.consultar<Parameters<typeof toZone>[0]>(tx, `${ZONE_SELECT} where z.id_zona_empresa = $2 and z.id_empresa = $1`, [companyId, zoneId]);
    return r.rows[0] ? toZone(r.rows[0]) : null;
  }

  async deleteZone(companyId: string, zoneId: string, tx: Transaccion): Promise<'deleted' | 'not_found' | 'has_staff'> {
    const zone = (await this.consultar<{ personal: number }>(tx,
      `select (select count(*)::int from public.personal p where p.id_zona_empresa = z.id_zona_empresa) as personal
         from public.zona_empresa z where z.id_zona_empresa = $2 and z.id_empresa = $1 for update`, [companyId, zoneId])).rows[0];
    if (!zone) return 'not_found';
    if (zone.personal > 0) return 'has_staff';
    await this.consultar(tx, 'delete from public.zona_empresa where id_zona_empresa = $2 and id_empresa = $1', [companyId, zoneId]);
    return 'deleted';
  }

  async zoneBelongs(companyId: string, zoneId: string, tx?: Transaccion): Promise<boolean> {
    const r = await this.consultar(tx, 'select 1 from public.zona_empresa where id_zona_empresa = $2 and id_empresa = $1', [companyId, zoneId]);
    return (r.rowCount ?? 0) > 0;
  }

  async services(companyId: string): Promise<OfferedService[]> {
    const r = await this.consultar<{ id_categoria: string; nombre: string; precio: string; duracion_estimada: number }>(undefined,
      `select se.id_categoria, c.nombre, se.precio, se.duracion_estimada
         from public.servicio_empresa se join public.categoria_servicio c using (id_categoria)
        where se.id_empresa = $1 order by c.nombre, se.id_categoria`, [companyId]);
    return r.rows.map((x) => ({ categoryId: x.id_categoria, categoryName: x.nombre, priceCents: numericACentavos(x.precio), durationMinutes: x.duracion_estimada }));
  }

  async upsertService(companyId: string, categoryId: string, s: { priceCents: number; durationMinutes: number }, tx: Transaccion): Promise<'ok' | 'no_category'> {
    const exists = await this.consultar(tx, 'select 1 from public.categoria_servicio where id_categoria = $1', [categoryId]);
    if ((exists.rowCount ?? 0) === 0) return 'no_category';
    await this.consultar(tx,
      `insert into public.servicio_empresa (id_empresa, id_categoria, precio, duracion_estimada) values ($1, $2, $3, $4)
       on conflict (id_empresa, id_categoria) do update set precio = excluded.precio, duracion_estimada = excluded.duracion_estimada`,
      [companyId, categoryId, centavosANumeric(s.priceCents), s.durationMinutes]);
    return 'ok';
  }

  async deleteService(companyId: string, categoryId: string, tx: Transaccion): Promise<boolean> {
    const r = await this.consultar(tx, 'delete from public.servicio_empresa where id_empresa = $1 and id_categoria = $2', [companyId, categoryId]);
    return (r.rowCount ?? 0) > 0;
  }

  async addons(companyId: string): Promise<OfferedAddon[]> {
    const r = await this.consultar<{ id_servicio_adicional: string; nombre: string; precio: string }>(undefined,
      `select esa.id_servicio_adicional, sa.nombre, esa.precio
         from public.empresa_servicio_adicional esa join public.servicio_adicional sa using (id_servicio_adicional)
        where esa.id_empresa = $1 order by sa.nombre, esa.id_servicio_adicional`, [companyId]);
    return r.rows.map((x) => ({ addonId: x.id_servicio_adicional, name: x.nombre, priceCents: numericACentavos(x.precio) }));
  }

  async upsertAddon(companyId: string, addonId: string, priceCents: number, tx: Transaccion): Promise<'ok' | 'no_addon'> {
    const exists = await this.consultar(tx, 'select 1 from public.servicio_adicional where id_servicio_adicional = $1', [addonId]);
    if ((exists.rowCount ?? 0) === 0) return 'no_addon';
    await this.consultar(tx,
      `insert into public.empresa_servicio_adicional (id_empresa, id_servicio_adicional, precio) values ($1, $2, $3)
       on conflict (id_empresa, id_servicio_adicional) do update set precio = excluded.precio`,
      [companyId, addonId, centavosANumeric(priceCents)]);
    return 'ok';
  }

  async deleteAddon(companyId: string, addonId: string, tx: Transaccion): Promise<boolean> {
    const r = await this.consultar(tx, 'delete from public.empresa_servicio_adicional where id_empresa = $1 and id_servicio_adicional = $2', [companyId, addonId]);
    return (r.rowCount ?? 0) > 0;
  }
}
