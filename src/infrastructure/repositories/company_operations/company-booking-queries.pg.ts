import type { Pool } from 'pg';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type {
  CompanyBookingDetail, CompanyBookingFilter, CompanyBookingQueries, CompanyBookingSummary, CompanyVisibleState, StaffCandidate,
} from '../../../domain/company_operations/repositories/company-booking-queries.js';
import { escapeLike, likeContains } from '../../../shared/list-query.js';
import type { Mandate } from '../../../shared/mandate.js';
import { numericToCents } from '../../db/money-pg.js';
import { toCoordinate } from '../../db/coordinates-pg.js';
import { PgRepository } from '../pg-repository.js';

/** Reservas de la empresa (módulo company_operations, §5.3): vista cruzada de solo lectura. */
export const MANDATE: Mandate = 'L';

/**
 * Visibles para la empresa: `agendada` solo para consulta (BE-008, decisión de Randy del 15-dic-2026; antes "nunca agendadas"); una
 * `cancelada` solo si llegó a tener un pago aprobado (fue confirmada), así que una agendada cuya retención venció o cuyo pago se
 * rechazó deja de verse al cancelarse.
 */
const VISIBLE = `(r.estado_reserva in ('agendada', 'confirmada', 'en_camino', 'en_ejecucion', 'completada')
  or (r.estado_reserva = 'cancelada' and exists (select 1 from public.pago pg where pg.id_reserva = r.id_reserva and pg.estado in ('aprobado', 'reembolsado'))))`;

const SUMMARY_SELECT = `
  select r.id_reserva, r.codigo_reserva, r.estado_reserva, r.fecha_hora, r.categoria_nombre as categoria, r.direccion_sector, r.precio_total,
         r.id_personal, p.nombres, p.apellidos, r.requiere_revision, r.motivo_revision
    from public.reserva r
    join public.categoria_servicio c on c.id_categoria = r.id_categoria
    left join public.personal p on p.id_personal = r.id_personal`;

interface SummaryRow {
  id_reserva: string; codigo_reserva: string; estado_reserva: CompanyVisibleState; fecha_hora: Date; categoria: string;
  direccion_sector: string; precio_total: string; id_personal: string | null; nombres: string | null; apellidos: string | null;
  requiere_revision: boolean; motivo_revision: string | null;
}

const toSummary = (r: SummaryRow): CompanyBookingSummary => ({
  bookingId: r.id_reserva, code: r.codigo_reserva, state: r.estado_reserva, startsAt: r.fecha_hora, categoryName: r.categoria,
  sector: r.direccion_sector, totalCents: numericToCents(r.precio_total),
  staff: r.id_personal ? { staffId: r.id_personal, firstNames: r.nombres ?? '', lastNames: r.apellidos ?? '' } : null,
  requiresReview: r.requiere_revision, reviewReason: r.motivo_revision,
});

export class CompanyBookingQueriesPg extends PgRepository implements CompanyBookingQueries {
  constructor(pool: Pool) {
    super(pool);
  }

  async list(companyId: string, filter: CompanyBookingFilter, page: { limit: number; offset: number }): Promise<{ items: CompanyBookingSummary[]; total: number }> {
    // DEC-15: `query` busca por código de la reserva o por el nombre del cliente (texto literal, sin comodines del cliente).
    // BE-008: en una agendada solo cuenta el código; el nombre del hogar no se revela hasta la confirmación (RS-18).
    const where = `where r.id_empresa = $1 and ${VISIBLE} and ($2::public.estado_reserva is null or r.estado_reserva = $2)
       and ($3::boolean is null or r.requiere_revision = $3::boolean)
       and ($4::uuid is null or r.id_categoria = $4::uuid)
       and ($5::uuid is null or r.id_personal = $5::uuid)
       and ($6::timestamptz is null or r.fecha_hora >= $6::timestamptz)
       and ($7::timestamptz is null or r.fecha_hora < $7::timestamptz)
       and ($8::text is null or ${likeContains("r.codigo_reserva || ' ' || case when r.estado_reserva = 'agendada' then '' else coalesce((select u.nombres || ' ' || u.apellidos from public.usuario u where u.id_usuario = r.id_usuario), '') end", 8)})
       and ($9::boolean is null or (r.id_personal is null) = $9::boolean)`;
    const params = [companyId, filter.state ?? null, filter.requiresReview ?? null, filter.categoryId ?? null, filter.staffId ?? null,
      filter.from ?? null, filter.to ?? null, filter.query === undefined ? null : escapeLike(filter.query), filter.unassigned ?? null];
    const [rows, count] = await Promise.all([
      this.query<SummaryRow>(undefined, `${SUMMARY_SELECT} ${where} order by r.fecha_hora desc, r.id_reserva limit $10 offset $11`, [...params, page.limit, page.offset]),
      this.query<{ n: number }>(undefined, `select count(*)::int as n from public.reserva r ${where}`, params),
    ]);
    return { items: rows.rows.map(toSummary), total: count.rows[0]?.n ?? 0 };
  }

  async detail(companyId: string, bookingId: string, tx?: Transaction): Promise<CompanyBookingDetail | null> {
    const row = (await this.query<SummaryRow & {
      id_categoria: string; id_cupo: string; cupo_inicio: Date; cupo_fin: Date; direccion_alias: string | null; direccion_calle: string;
      direccion_ciudad: string; direccion_latitud: string | null; direccion_longitud: string | null; cantidad_habitaciones: number | null; notas: string | null; precio_categoria: string; subtotal: string; itbis: string;
      fecha_asignacion: Date | null; fecha_confirmacion_recepcion: Date | null; hora_llegada_real: Date | null; hora_inicio_real: Date | null; fecha_creacion: Date; hora_fin_real: Date | null; fecha_en_camino: Date | null; motivo_cancelacion: string | null;
      pago_estado: string | null; monto_cobrado: string | null; comision_poppins: string | null; monto_neto: string | null; monto_reembolsado: string | null;
    }>(tx,
      `select r.id_reserva, r.codigo_reserva, r.estado_reserva, r.fecha_hora, r.categoria_nombre as categoria, r.direccion_sector, r.precio_total,
              r.id_personal, p.nombres, p.apellidos, r.requiere_revision, r.motivo_revision, r.id_categoria, r.id_cupo, cu.fecha_hora_inicio as cupo_inicio, cu.fecha_hora_fin as cupo_fin,
              r.direccion_alias, r.direccion_calle, r.direccion_ciudad, r.direccion_latitud, r.direccion_longitud, r.cantidad_habitaciones, r.notas, r.precio_categoria, r.subtotal, r.itbis,
              r.fecha_asignacion, r.fecha_confirmacion_recepcion, r.hora_llegada_real, r.hora_inicio_real, r.fecha_creacion, r.hora_fin_real, r.motivo_cancelacion,
              (select max(s.fecha_evento) from public.seguimiento s where s.id_reserva = r.id_reserva and s.evento_seguimiento = 'en_camino') as fecha_en_camino,
              pg.estado as pago_estado, pg.monto_cobrado, pg.comision_poppins, pg.monto_neto, pg.monto_reembolsado
         from public.reserva r
         join public.categoria_servicio c on c.id_categoria = r.id_categoria
         join public.cupo cu on cu.id_cupo = r.id_cupo
         left join public.personal p on p.id_personal = r.id_personal
         left join public.pago pg on pg.id_reserva = r.id_reserva
        where r.id_empresa = $1 and r.id_reserva = $2 and ${VISIBLE}`, [companyId, bookingId])).rows[0];
    if (!row) return null;
    const addons = await this.query<{ nombre: string; precio_congelado: string }>(tx,
      `select rsa.nombre_congelado as nombre, rsa.precio_congelado from public.reserva_servicio_adicional rsa
        where rsa.id_reserva = $1 order by rsa.nombre_congelado`, [bookingId]);
    return {
      ...toSummary(row),
      categoryId: row.id_categoria,
      slot: { slotId: row.id_cupo, startsAt: row.cupo_inicio, endsAt: row.cupo_fin },
      address: { alias: row.direccion_alias, street: row.direccion_calle, sector: row.direccion_sector, city: row.direccion_ciudad, latitude: toCoordinate(row.direccion_latitud), longitude: toCoordinate(row.direccion_longitud) },
      rooms: row.cantidad_habitaciones, notes: row.notas,
      breakdown: {
        categoryPriceCents: numericToCents(row.precio_categoria),
        addons: addons.rows.map((a) => ({ name: a.nombre, priceCents: numericToCents(a.precio_congelado) })),
        subtotalCents: numericToCents(row.subtotal), itbisCents: numericToCents(row.itbis), totalCents: numericToCents(row.precio_total),
      },
      payment: row.pago_estado === null ? null : {
        state: row.pago_estado, chargedCents: numericToCents(row.monto_cobrado!), commissionCents: numericToCents(row.comision_poppins!),
        netCents: numericToCents(row.monto_neto!), refundedCents: numericToCents(row.monto_reembolsado!),
      },
      assignedAt: row.fecha_asignacion, receptionConfirmedAt: row.fecha_confirmacion_recepcion,
      arrivedAt: row.hora_llegada_real, startedAt: row.hora_inicio_real,
      createdAt: row.fecha_creacion, enRouteAt: row.fecha_en_camino, finishedAt: row.hora_fin_real,
      cancellationReason: row.motivo_cancelacion,
    };
  }

  async candidates(companyId: string, bookingId: string, timeZone: string, staffId?: string, tx?: Transaction): Promise<StaffCandidate[]> {
    // El horario semanal está en horas locales: la franja del cupo se convierte a la zona del negocio.
    const r = await this.query<{
      id_personal: string; nombres: string; apellidos: string; estado_verificacion: string; estado_cuenta: string; estado_disponibilidad: string;
      tiene_categoria: boolean; horario_compatible: boolean; ocupado: boolean;
    }>(tx,
      `with b as (
         select r.id_reserva, r.id_categoria, cu.fecha_hora_inicio as ini, cu.fecha_hora_fin as fin
           from public.reserva r join public.cupo cu on cu.id_cupo = r.id_cupo
          where r.id_reserva = $2 and r.id_empresa = $1)
       select p.id_personal, p.nombres, p.apellidos, p.estado_verificacion, p.estado_cuenta, p.estado_disponibilidad,
              exists (select 1 from public.personal_categoria pc join public.categoria_servicio ca on ca.id_categoria = pc.id_categoria and ca.activa
                       where pc.id_personal = p.id_personal and pc.id_categoria = b.id_categoria) as tiene_categoria,
              exists (select 1 from public.horario_personal h
                       where h.id_personal = p.id_personal
                         and h.dia = extract(isodow from (b.ini at time zone $3))::int
                         and (b.ini at time zone $3)::date = (b.fin at time zone $3)::date
                         and h.hora_inicio <= (b.ini at time zone $3)::time
                         and h.hora_fin >= (b.fin at time zone $3)::time) as horario_compatible,
              exists (select 1 from public.reserva o join public.cupo oc on oc.id_cupo = o.id_cupo
                       where o.id_personal = p.id_personal and o.id_reserva <> b.id_reserva
                         and o.estado_reserva in ('confirmada', 'en_camino', 'en_ejecucion')
                         and oc.fecha_hora_inicio < b.fin and oc.fecha_hora_fin > b.ini) as ocupado
         from b
         cross join public.personal p
         join public.zona_empresa z on z.id_zona_empresa = p.id_zona_empresa
        where z.id_empresa = $1 and ($4::uuid is null or p.id_personal = $4)
        order by p.apellidos, p.nombres, p.id_personal`, [companyId, bookingId, timeZone, staffId ?? null]);
    return r.rows.map((x) => ({
      staffId: x.id_personal, firstNames: x.nombres, lastNames: x.apellidos,
      verified: x.estado_verificacion === 'aprobada', active: x.estado_cuenta === 'activa', available: x.estado_disponibilidad === 'disponible',
      hasCategory: x.tiene_categoria, scheduleFits: x.horario_compatible, busy: x.ocupado,
    }));
  }

  async belongs(companyId: string, bookingId: string): Promise<boolean> {
    const r = await this.query(undefined, 'select 1 from public.reserva where id_reserva = $1 and id_empresa = $2', [bookingId, companyId]);
    return (r.rowCount ?? 0) > 0;
  }

  async lockStaff(staffId: string, tx: Transaction): Promise<void> {
    await this.query(tx, "select pg_advisory_xact_lock(hashtext('personal:' || $1))", [staffId]);
  }
}
