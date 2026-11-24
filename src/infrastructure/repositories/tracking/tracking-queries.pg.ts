import type { Pool } from 'pg';
import type {
  RealtimeSnapshot, RealtimeSnapshots, TrackingQueries, TrackingView,
} from '../../../domain/tracking/repositories/tracking-queries.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** Seguimiento del hogar (módulo tracking, §5.3): solo lectura; la fuente tras una desconexión es PostgreSQL (RF-06). */
export const MANDATO: Mandato = 'L';

export class TrackingQueriesPg extends RepositorioPg implements TrackingQueries, RealtimeSnapshots {
  constructor(pool: Pool) {
    super(pool);
  }

  async snapshot(bookingId: string): Promise<RealtimeSnapshot | null> {
    const r = (await this.consultar<{ estado_reserva: string; evento: string | null; eta_minutos: number | null; fecha: Date }>(undefined,
      `select r.estado_reserva::text as estado_reserva, s.evento_seguimiento::text as evento, s.eta_minutos,
              coalesce(s.fecha_evento, r.fecha_actualizacion) as fecha
         from public.reserva r
         left join lateral (select evento_seguimiento, eta_minutos, fecha_evento from public.seguimiento
                             where id_reserva = r.id_reserva order by fecha_evento desc, id_seguimiento desc limit 1) s on true
        where r.id_reserva = $1`, [bookingId])).rows[0];
    return r ? { state: r.estado_reserva, lastEvent: r.evento, etaMinutes: r.eta_minutos, at: r.fecha } : null;
  }

  async forHousehold(householdId: string, bookingId: string): Promise<TrackingView | null> {
    // Del personal solo se leen nombre y foto: `documento_identidad` nunca sale de la base (RS-15).
    const row = (await this.consultar<{
      estado_reserva: string; nombre_comercial: string; telefono_contacto: string;
      nombres: string | null; apellidos: string | null; foto_url: string | null; id_personal: string | null;
    }>(undefined,
      `select r.estado_reserva, e.nombre_comercial, e.telefono_contacto, r.id_personal, p.nombres, p.apellidos, p.foto_url
         from public.reserva r
         join public.empresa e on e.id_empresa = r.id_empresa
         left join public.personal p on p.id_personal = r.id_personal
        where r.id_reserva = $2 and r.id_usuario = $1`, [householdId, bookingId])).rows[0];
    if (!row) return null;

    const milestones = (await this.consultar<{ evento_seguimiento: string; eta_minutos: number | null; fecha_evento: Date }>(undefined,
      `select evento_seguimiento, eta_minutos, fecha_evento from public.seguimiento
        where id_reserva = $1 order by fecha_evento, id_seguimiento`, [bookingId])).rows;

    return {
      bookingId,
      state: row.estado_reserva,
      milestones: milestones.map((m) => ({ event: m.evento_seguimiento, etaMinutes: m.eta_minutos, at: m.fecha_evento })),
      staff: row.id_personal ? { firstNames: row.nombres ?? '', lastNames: row.apellidos ?? '', photoUrl: row.foto_url } : null,
      company: { name: row.nombre_comercial, phone: row.telefono_contacto },
    };
  }
}
