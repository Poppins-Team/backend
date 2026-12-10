import type { Pool } from 'pg';
import type {
  AddonView, CategoryView, CompanyCard, FeaturedCompany, CompanyProfile, CompanySort, CompareCompaniesQuery, ComparisonQueries, ReviewView, SlotView,
} from '../../../domain/catalog/repositories/comparison-queries.js';
import type { Mandate } from '../../../shared/mandate.js';
import { centsToNumeric, numericToCents } from '../../db/money-pg.js';
import { normalizedSectorSql } from '../../db/sector-sql.js';
import { PgRepository } from '../pg-repository.js';

/** Solo lectura (§5.3): consultas que cruzan catálogo, reservas y reseñas. */
export const MANDATE: Mandate = 'L';

/**
 * D-37: órdenes permitidos. El texto del ORDER BY sale de este mapa constante, nunca de la petición (RS-09). El
 * último criterio (id) hace el orden total: estable e igual para todos.
 */
const ORDER_BY: Readonly<Record<CompanySort, string>> = {
  recomendado: '(next_in_range is null), precio asc, calificacion_promedio desc, total_resenas desc, nombre_comercial asc, id_empresa asc',
  precio: 'precio asc, calificacion_promedio desc, total_resenas desc, nombre_comercial asc, id_empresa asc',
  calificacion: 'calificacion_promedio desc, total_resenas desc, precio asc, nombre_comercial asc, id_empresa asc',
};

const CANDIDATES = `
  with addr as (
    select ${normalizedSectorSql('d.sector')} as sector, ${normalizedSectorSql('d.ciudad')} as ciudad, d.id_sector
      from public.direccion d where d.id_direccion = $1 and d.id_usuario = $2
  ), candidates as (
    select e.id_empresa, e.nombre_comercial, e.descripcion, e.logo_url, e.calificacion_promedio, e.total_resenas,
           se.precio, se.duracion_estimada,
           (select min(c.fecha_hora_inicio) from public.cupo c
             where c.id_empresa = e.id_empresa and c.cupos_ocupados < c.capacidad and c.fecha_hora_inicio > now()
               and c.fecha_hora_inicio >= $4 and c.fecha_hora_inicio < $5) as next_in_range,
           (select min(c.fecha_hora_inicio) from public.cupo c
             where c.id_empresa = e.id_empresa and c.cupos_ocupados < c.capacidad and c.fecha_hora_inicio > now()) as next_slot
      from public.empresa e
      join public.servicio_empresa se on se.id_empresa = e.id_empresa and se.id_categoria = $3 and se.activo
      join public.categoria_servicio cat on cat.id_categoria = se.id_categoria and cat.activa
     where e.estado_operativo = 'certificada'
       -- BACKEND-3 G2.4 (D-4): por id_sector cuando la zona y la dirección lo tienen; si no, por el texto normalizado
       -- sin mayúsculas, acentos ni prefijo (D-36, sin depender de la extensión unaccent).
       and exists (select 1 from public.zona_empresa z, addr a
                    where z.id_empresa = e.id_empresa
                      and case when z.id_sector is not null and a.id_sector is not null then z.id_sector = a.id_sector
                               else ${normalizedSectorSql('z.zona')} in (a.sector, a.ciudad) end)
       and ($6::numeric is null or se.precio <= $6::numeric)
       and ($7::numeric is null or e.calificacion_promedio >= $7::numeric)
  )`;

interface CardRow {
  id_empresa: string;
  nombre_comercial: string;
  descripcion: string | null;
  logo_url: string | null;
  calificacion_promedio: string;
  total_resenas: number;
  precio: string;
  duracion_estimada: number;
  next_in_range: Date | null;
  next_slot: Date | null;
  total: string;
}

export class ComparisonQueriesPg extends PgRepository implements ComparisonQueries {
  constructor(pool: Pool) {
    super(pool);
  }

  async categories(): Promise<CategoryView[]> {
    const r = await this.query<{ id_categoria: string; nombre: string; descripcion: string | null; codigo: string; precio_referencial: string | null; duracion_referencial: number | null }>(
      undefined,
      `select id_categoria, nombre, descripcion, codigo, precio_referencial, duracion_referencial
         from public.categoria_servicio where activa order by orden, nombre, id_categoria`);
    return r.rows.map((c) => ({
      categoryId: c.id_categoria, name: c.nombre, description: c.descripcion, code: c.codigo,
      referencePriceCents: numericToCents(c.precio_referencial), referenceDurationMinutes: c.duracion_referencial,
    }));
  }

  async addons(): Promise<AddonView[]> {
    const r = await this.query<{ id_servicio_adicional: string; nombre: string }>(undefined,
      'select id_servicio_adicional, nombre from public.servicio_adicional order by nombre, id_servicio_adicional');
    return r.rows.map((a) => ({ addonId: a.id_servicio_adicional, name: a.nombre }));
  }

  async featuredCompanies(limit: number): Promise<FeaturedCompany[]> {
    const r = await this.query<{
      id_empresa: string; nombre_comercial: string; descripcion: string | null; logo_url: string | null;
      calificacion_promedio: string; total_resenas: number; precio_desde: string;
    }>(undefined,
      `select e.id_empresa, e.nombre_comercial, e.descripcion, e.logo_url, e.calificacion_promedio, e.total_resenas,
              (select min(se.precio) from public.servicio_empresa se join public.categoria_servicio c using (id_categoria)
                where se.id_empresa = e.id_empresa and se.activo and c.activa) as precio_desde
         from public.empresa e
        where e.estado_operativo = 'certificada'
          and exists (select 1 from public.servicio_empresa se join public.categoria_servicio c using (id_categoria)
                       where se.id_empresa = e.id_empresa and se.activo and c.activa)
        order by e.calificacion_promedio desc, e.total_resenas desc, e.nombre_comercial asc, e.id_empresa asc
        limit $1`, [limit]);
    return r.rows.map((c) => ({
      companyId: c.id_empresa, tradeName: c.nombre_comercial, description: c.descripcion, logoUrl: c.logo_url,
      rating: Number(c.calificacion_promedio), reviewCount: c.total_resenas, fromPriceCents: numericToCents(c.precio_desde),
    }));
  }

  async compareCompanies(q: CompareCompaniesQuery): Promise<{ items: CompanyCard[]; total: number } | null> {
    const owned = await this.query(undefined, 'select 1 from public.direccion where id_direccion = $1 and id_usuario = $2', [q.addressId, q.householdId]);
    if ((owned.rowCount ?? 0) === 0) return null;
    const orderBy = ORDER_BY[q.sort];
    if (!orderBy) throw new Error('orden no permitido');

    const filters = [
      q.addressId, q.householdId, q.categoryId, q.from, q.to,
      q.maxPriceCents === undefined ? null : centsToNumeric(q.maxPriceCents),
      q.minRating === undefined ? null : q.minRating,
      q.onlyAvailable,
    ];
    const rows = (await this.query<CardRow>(undefined,
      `${CANDIDATES}
       select *, count(*) over () as total from candidates
        where (not $8::boolean or next_in_range is not null)
        order by ${orderBy}
        limit $9 offset $10`,
      [...filters, q.limit, q.offset])).rows;

    let total = rows[0] ? Number(rows[0].total) : 0;
    if (!rows[0] && q.offset > 0) {
      const count = await this.query<{ n: string }>(undefined,
        `${CANDIDATES} select count(*) as n from candidates where (not $8::boolean or next_in_range is not null)`, filters);
      total = Number(count.rows[0]?.n ?? 0);
    }
    return {
      total,
      items: rows.map((c) => ({
        companyId: c.id_empresa, tradeName: c.nombre_comercial, description: c.descripcion, logoUrl: c.logo_url,
        priceCents: numericToCents(c.precio), durationMinutes: c.duracion_estimada,
        rating: Number(c.calificacion_promedio), reviewCount: c.total_resenas,
        hasAvailability: c.next_in_range !== null, nextSlotAt: c.next_slot,
      })),
    };
  }

  /**
   * Ficha en UNA consulta (CP8.2): antes eran 5 en serie y cada ida y vuelta hasta ca-central-1 cuesta ~65 ms.
   * Los precios viajan como texto (`numeric::text`) para no perder decimales en el JSON.
   */
  async companyProfile(companyId: string): Promise<CompanyProfile | null> {
    const company = (await this.query<{
      id_empresa: string; nombre_comercial: string; descripcion: string | null; logo_url: string | null; calificacion_promedio: string; total_resenas: number;
      servicios: { id_categoria: string; nombre: string; descripcion: string | null; precio: string; duracion_estimada: number }[];
      adicionales: { id_servicio_adicional: string; nombre: string; precio: string }[];
      zonas: { zona: string; provincia: string }[];
      distribucion: Record<string, number>;
    }>(undefined,
      `select e.id_empresa, e.nombre_comercial, e.descripcion, e.logo_url, e.calificacion_promedio, e.total_resenas,
              coalesce((select json_agg(json_build_object('id_categoria', se.id_categoria, 'nombre', c.nombre, 'descripcion', se.descripcion, 'precio', se.precio::text,
                                                          'duracion_estimada', se.duracion_estimada) order by c.orden, c.nombre, se.id_categoria)
                          from public.servicio_empresa se join public.categoria_servicio c using (id_categoria)
                         where se.id_empresa = e.id_empresa and se.activo and c.activa), '[]'::json) as servicios,
              coalesce((select json_agg(json_build_object('id_servicio_adicional', a.id_servicio_adicional, 'nombre', a.nombre, 'precio', esa.precio::text)
                                        order by a.nombre, a.id_servicio_adicional)
                          from public.empresa_servicio_adicional esa join public.servicio_adicional a using (id_servicio_adicional)
                         where esa.id_empresa = e.id_empresa and esa.activo), '[]'::json) as adicionales,
              coalesce((select json_agg(json_build_object('zona', z.zona, 'provincia', z.provincia) order by z.provincia, z.zona, z.id_zona_empresa)
                          from public.zona_empresa z where z.id_empresa = e.id_empresa), '[]'::json) as zonas,
              coalesce((select json_object_agg(d.calificacion, d.n)
                          from (select r.calificacion, count(*)::int as n
                                  from public.resena r join public.reserva rv on rv.id_reserva = r.id_reserva
                                 where rv.id_empresa = e.id_empresa and r.estado_moderacion <> 'oculta'
                                 group by r.calificacion) d), '{}'::json) as distribucion
         from public.empresa e where e.id_empresa = $1 and e.estado_operativo = 'certificada'`, [companyId])).rows[0];
    if (!company) return null;

    const ratingDistribution: CompanyProfile['ratingDistribution'] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const [rating, n] of Object.entries(company.distribucion)) {
      const key = rating as keyof CompanyProfile['ratingDistribution'];
      if (key in ratingDistribution) ratingDistribution[key] = n;
    }
    return {
      companyId: company.id_empresa, tradeName: company.nombre_comercial, description: company.descripcion, logoUrl: company.logo_url,
      rating: Number(company.calificacion_promedio), reviewCount: company.total_resenas,
      services: company.servicios.map((s) => ({ categoryId: s.id_categoria, categoryName: s.nombre, description: s.descripcion, priceCents: numericToCents(s.precio), durationMinutes: s.duracion_estimada })),
      addons: company.adicionales.map((a) => ({ addonId: a.id_servicio_adicional, name: a.nombre, priceCents: numericToCents(a.precio) })),
      zones: company.zonas.map((z) => ({ zone: z.zona, province: z.provincia })),
      ratingDistribution,
    };
  }

  async companyReviews(companyId: string, limit: number, offset: number): Promise<{ items: ReviewView[]; total: number }> {
    const rows = (await this.query<{ id_resena: string; calificacion: number; comentario: string | null; fecha_creacion: Date; etiquetas: string[]; total: string }>(
      undefined,
      `select r.id_resena, r.calificacion, r.comentario, r.fecha_creacion,
              coalesce(array_agg(t.etiqueta::text order by t.etiqueta::text) filter (where t.etiqueta is not null), '{}') as etiquetas,
              count(*) over () as total
         from public.resena r
         join public.reserva rv on rv.id_reserva = r.id_reserva
         left join public.resena_etiqueta t on t.id_resena = r.id_resena
        where rv.id_empresa = $1 and r.estado_moderacion <> 'oculta'
        group by r.id_resena
        order by r.fecha_creacion desc, r.id_resena desc
        limit $2 offset $3`, [companyId, limit, offset])).rows;
    let total = rows[0] ? Number(rows[0].total) : 0;
    if (!rows[0] && offset > 0) {
      const count = await this.query<{ n: string }>(undefined,
        `select count(*) as n from public.resena r join public.reserva rv on rv.id_reserva = r.id_reserva
          where rv.id_empresa = $1 and r.estado_moderacion <> 'oculta'`, [companyId]);
      total = Number(count.rows[0]?.n ?? 0);
    }
    return {
      total,
      items: rows.map((r) => ({ reviewId: r.id_resena, rating: r.calificacion, comment: r.comentario, tags: r.etiquetas, createdAt: r.fecha_creacion })),
    };
  }

  async freeSlots(companyId: string, categoryId: string, from: Date, to: Date): Promise<SlotView[] | null> {
    const offers = await this.query(undefined,
      `select 1 from public.empresa e join public.servicio_empresa se on se.id_empresa = e.id_empresa and se.id_categoria = $2 and se.activo
        join public.categoria_servicio c on c.id_categoria = se.id_categoria and c.activa
        where e.id_empresa = $1 and e.estado_operativo = 'certificada'`, [companyId, categoryId]);
    if ((offers.rowCount ?? 0) === 0) return null;
    const r = await this.query<{ id_cupo: string; fecha_hora_inicio: Date; fecha_hora_fin: Date; libres: number }>(undefined,
      `select id_cupo, fecha_hora_inicio, fecha_hora_fin, capacidad - cupos_ocupados as libres
         from public.cupo
        where id_empresa = $1 and cupos_ocupados < capacidad and fecha_hora_inicio > now()
          and fecha_hora_inicio >= $2 and fecha_hora_inicio < $3
        order by fecha_hora_inicio, id_cupo
        limit 200`, [companyId, from, to]);
    return r.rows.map((s) => ({ slotId: s.id_cupo, startsAt: s.fecha_hora_inicio, endsAt: s.fecha_hora_fin, freeCapacity: s.libres }));
  }
}
