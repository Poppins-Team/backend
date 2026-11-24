import type { Pool } from 'pg';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { AdminIncident, AdminIncidents, Incident, Incidents, IncidentState, IncidentType } from '../../../domain/support/repositories/incidents.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** Incidencias del personal en campo (módulo support, §5.3). */
export const MANDATO: Mandato = 'LE';

const SELECT = `
  select i.id_incidencia, i.id_reserva, r.codigo_reserva, i.tipo_incidencia, i.descripcion, i.estado, i.fecha_creacion, i.fecha_resolucion
    from public.incidencia i
    join public.reserva r on r.id_reserva = i.id_reserva`;

interface Row {
  id_incidencia: string; id_reserva: string; codigo_reserva: string; tipo_incidencia: IncidentType; descripcion: string | null;
  estado: IncidentState; fecha_creacion: Date; fecha_resolucion: Date | null;
}

const toIncident = (r: Row): Incident => ({
  incidentId: r.id_incidencia, bookingId: r.id_reserva, bookingCode: r.codigo_reserva, type: r.tipo_incidencia, description: r.descripcion,
  state: r.estado, createdAt: r.fecha_creacion, resolvedAt: r.fecha_resolucion,
});

export class IncidentsPg extends RepositorioPg implements Incidents, AdminIncidents {
  constructor(pool: Pool) {
    super(pool);
  }

  async open(input: { bookingId: string; staffId: string; type: IncidentType; description: string | null }, tx: Transaccion): Promise<string> {
    const r = await this.consultar<{ id: string }>(tx,
      `insert into public.incidencia (id_reserva, id_personal, tipo_incidencia, descripcion)
       values ($1, $2, $3::public.tipo_incidencia, $4) returning id_incidencia as id`,
      [input.bookingId, input.staffId, input.type, input.description]);
    return r.rows[0]!.id;
  }

  async listForStaff(staffId: string, filter: { state?: IncidentState }, page: { limit: number; offset: number }): Promise<{ items: Incident[]; total: number }> {
    const where = 'where i.id_personal = $1 and ($2::public.estado_incidencia is null or i.estado = $2::public.estado_incidencia)';
    const [rows, count] = await Promise.all([
      this.consultar<Row>(undefined, `${SELECT} ${where} order by i.fecha_creacion desc, i.id_incidencia limit $3 offset $4`,
        [staffId, filter.state ?? null, page.limit, page.offset]),
      this.consultar<{ n: number }>(undefined, `select count(*)::int as n from public.incidencia i ${where}`, [staffId, filter.state ?? null]),
    ]);
    return { items: rows.rows.map(toIncident), total: count.rows[0]?.n ?? 0 };
  }

  async getForStaff(staffId: string, incidentId: string, tx?: Transaccion): Promise<Incident | null> {
    const r = await this.consultar<Row>(tx, `${SELECT} where i.id_incidencia = $2 and i.id_personal = $1`, [staffId, incidentId]);
    return r.rows[0] ? toIncident(r.rows[0]) : null;
  }

  async listForAdmin(filter: { state?: IncidentState }, page: { limit: number; offset: number }): Promise<{ items: AdminIncident[]; total: number }> {
    const where = 'where ($1::public.estado_incidencia is null or i.estado = $1::public.estado_incidencia)';
    const [rows, count] = await Promise.all([
      this.consultar<AdminRow>(undefined, `${ADMIN_SELECT} ${where} order by i.fecha_creacion desc, i.id_incidencia limit $2 offset $3`,
        [filter.state ?? null, page.limit, page.offset]),
      this.consultar<{ n: number }>(undefined, `select count(*)::int as n from public.incidencia i ${where}`, [filter.state ?? null]),
    ]);
    return { items: rows.rows.map(toAdminIncident), total: count.rows[0]?.n ?? 0 };
  }

  async getForAdmin(incidentId: string, tx?: Transaccion): Promise<AdminIncident | null> {
    const r = await this.consultar<AdminRow>(tx, `${ADMIN_SELECT} where i.id_incidencia = $1`, [incidentId]);
    return r.rows[0] ? toAdminIncident(r.rows[0]) : null;
  }

  async setState(incidentId: string, state: IncidentState, tx: Transaccion): Promise<boolean> {
    const r = await this.consultar(tx,
      `update public.incidencia
          set estado = $2::text::public.estado_incidencia,
              fecha_resolucion = case when $2::text = 'resuelta' then coalesce(fecha_resolucion, now()) else null end
        where id_incidencia = $1`, [incidentId, state]);
    return (r.rowCount ?? 0) > 0;
  }
}

const ADMIN_SELECT = `
  select i.id_incidencia, i.id_reserva, r.codigo_reserva, i.tipo_incidencia, i.descripcion, i.estado, i.fecha_creacion, i.fecha_resolucion,
         p.id_personal, p.nombres || ' ' || p.apellidos as nombre_personal, e.id_empresa, e.nombre_comercial
    from public.incidencia i
    join public.reserva r on r.id_reserva = i.id_reserva
    join public.personal p on p.id_personal = i.id_personal
    join public.empresa e on e.id_empresa = r.id_empresa`;

interface AdminRow extends Row {
  id_personal: string; nombre_personal: string; id_empresa: string; nombre_comercial: string;
}

const toAdminIncident = (r: AdminRow): AdminIncident => ({
  ...toIncident(r), staffId: r.id_personal, staffName: r.nombre_personal, companyId: r.id_empresa, companyName: r.nombre_comercial,
});
