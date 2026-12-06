import type { Pool } from 'pg';
import type { ScheduleBooking, ScheduleQueries, ScheduleSlot } from '../../../domain/company_operations/repositories/agenda-queries.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Agenda de la empresa (módulo company_operations, §5.3): vista cruzada de solo lectura. */
export const MANDATE: Mandate = 'L';

export class ScheduleQueriesPg extends PgRepository implements ScheduleQueries {
  constructor(pool: Pool) {
    super(pool);
  }

  async assignableStaff(companyId: string, startsAt: Date, endsAt: Date): Promise<number> {
    const r = await this.query<{ n: number }>(undefined,
      `with franja as (
         select (($2::timestamptz) at time zone 'America/Santo_Domingo') as inicio, (($3::timestamptz) at time zone 'America/Santo_Domingo') as fin)
       select count(distinct p.id_personal)::int as n
         from public.personal p
         join public.zona_empresa z on z.id_zona_empresa = p.id_zona_empresa
         join public.horario_personal h on h.id_personal = p.id_personal
         cross join franja f
        where z.id_empresa = $1 and p.estado_verificacion = 'aprobada' and p.estado_cuenta = 'activa' and p.estado_disponibilidad = 'disponible'
          and h.dia = extract(isodow from f.inicio)::int and f.inicio::date = f.fin::date
          and h.hora_inicio <= f.inicio::time and h.hora_fin >= f.fin::time`, [companyId, startsAt, endsAt]);
    return r.rows[0]?.n ?? 0;
  }

  async schedule(companyId: string, range: { from: Date; to: Date }): Promise<ScheduleSlot[]> {
    const [slots, bookings] = await Promise.all([
      this.query<{ id_cupo: string; fecha_hora_inicio: Date; fecha_hora_fin: Date; capacidad: number; cupos_ocupados: number }>(undefined,
        `select id_cupo, fecha_hora_inicio, fecha_hora_fin, capacidad, cupos_ocupados from public.cupo
          where id_empresa = $1 and fecha_hora_inicio >= $2 and fecha_hora_inicio < $3
          order by fecha_hora_inicio, id_cupo`, [companyId, range.from, range.to]),
      // Solo el sector de la dirección: la agenda es un resumen; la dirección completa está en el detalle (RS-18).
      this.query<{
        id_reserva: string; id_cupo: string; codigo_reserva: string; estado_reserva: ScheduleBooking['state']; fecha_hora: Date;
        categoria: string; direccion_sector: string; id_personal: string | null; nombres: string | null; apellidos: string | null;
      }>(undefined,
        `select r.id_reserva, r.id_cupo, r.codigo_reserva, r.estado_reserva, r.fecha_hora, r.categoria_nombre as categoria, r.direccion_sector,
                r.id_personal, p.nombres, p.apellidos
           from public.reserva r
           join public.cupo cu on cu.id_cupo = r.id_cupo
           join public.categoria_servicio c on c.id_categoria = r.id_categoria
           left join public.personal p on p.id_personal = r.id_personal
          where r.id_empresa = $1 and cu.fecha_hora_inicio >= $2 and cu.fecha_hora_inicio < $3
            and r.estado_reserva in ('confirmada', 'en_camino', 'en_ejecucion')
          order by r.fecha_hora, r.codigo_reserva`, [companyId, range.from, range.to]),
    ]);
    const bySlot = new Map<string, ScheduleBooking[]>();
    for (const b of bookings.rows) {
      bySlot.set(b.id_cupo, [...(bySlot.get(b.id_cupo) ?? []), {
        bookingId: b.id_reserva, code: b.codigo_reserva, state: b.estado_reserva, startsAt: b.fecha_hora, categoryName: b.categoria,
        sector: b.direccion_sector,
        staff: b.id_personal ? { staffId: b.id_personal, firstNames: b.nombres ?? '', lastNames: b.apellidos ?? '' } : null,
      }]);
    }
    return slots.rows.map((s) => ({
      slotId: s.id_cupo, startsAt: s.fecha_hora_inicio, endsAt: s.fecha_hora_fin, capacity: s.capacidad, occupied: s.cupos_ocupados,
      bookings: bySlot.get(s.id_cupo) ?? [],
    }));
  }
}
