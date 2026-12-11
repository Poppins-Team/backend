import type { Pool } from 'pg';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { AdminIncident, AdminIncidentFilter, AdminIncidents, Incident, Incidents, IncidentState, IncidentType } from '../../../domain/support/repositories/incidents.js';
import { orderClause } from '../../../shared/list-query.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Incidencias del personal en campo (módulo support, §5.3). */
export const MANDATE: Mandate = 'LE';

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

export class IncidentsPg extends PgRepository implements Incidents, AdminIncidents {
  constructor(pool: Pool) {
    super(pool);
  }

  async open(input: { bookingId: string; staffId: string; type: IncidentType; description: string | null; createdByAdmin?: string }, tx: Transaction): Promise<string> {
    const r = await this.query<{ id: string }>(tx,
      `insert into public.incidencia (id_reserva, id_personal, tipo_incidencia, descripcion, creado_por_administrador)
       values ($1, $2, $3::public.tipo_incidencia, $4, $5) returning id_incidencia as id`,
      [input.bookingId, input.staffId, input.type, input.description, input.createdByAdmin ?? null]);
    return r.rows[0]!.id;
  }

  async listForStaff(staffId: string, filter: { state?: IncidentState }, page: { limit: number; offset: number }): Promise<{ items: Incident[]; total: number }> {
    const where = 'where i.id_personal = $1 and ($2::public.estado_incidencia is null or i.estado = $2::public.estado_incidencia)';
    const [rows, count] = await Promise.all([
      this.query<Row>(undefined, `${SELECT} ${where} order by i.fecha_creacion desc, i.id_incidencia limit $3 offset $4`,
        [staffId, filter.state ?? null, page.limit, page.offset]),
      this.query<{ n: number }>(undefined, `select count(*)::int as n from public.incidencia i ${where}`, [staffId, filter.state ?? null]),
    ]);
    return { items: rows.rows.map(toIncident), total: count.rows[0]?.n ?? 0 };
  }

  async getForStaff(staffId: string, incidentId: string, tx?: Transaction): Promise<Incident | null> {
    const r = await this.query<Row>(tx, `${SELECT} where i.id_incidencia = $2 and i.id_personal = $1`, [staffId, incidentId]);
    return r.rows[0] ? toIncident(r.rows[0]) : null;
  }

  async listForAdmin(filter: AdminIncidentFilter, page: { limit: number; offset: number }): Promise<{ items: AdminIncident[]; total: number }> {
    const where = `where ($1::public.estado_incidencia is null or i.estado = $1::public.estado_incidencia)
                     and ($2::uuid is null or r.id_empresa = $2::uuid)
                     and ($3::public.tipo_incidencia is null or i.tipo_incidencia = $3::public.tipo_incidencia)
                     and ($4::timestamptz is null or i.fecha_creacion >= $4::timestamptz)
                     and ($5::timestamptz is null or i.fecha_creacion < $5::timestamptz)`;
    const params = [filter.state ?? null, filter.companyId ?? null, filter.type ?? null, filter.from ?? null, filter.to ?? null];
    const order = orderClause({ createdAt: 'i.fecha_creacion' }, filter.sort, filter.direction, 'i.fecha_creacion desc, i.id_incidencia', 'i.id_incidencia');
    const [rows, count] = await Promise.all([
      this.query<AdminRow>(undefined, `${ADMIN_SELECT} ${where} order by ${order} limit $6 offset $7`, [...params, page.limit, page.offset]),
      this.query<{ n: number }>(undefined,
        `select count(*)::int as n from public.incidencia i join public.reserva r on r.id_reserva = i.id_reserva ${where}`, params),
    ]);
    return { items: rows.rows.map(toAdminIncident), total: count.rows[0]?.n ?? 0 };
  }

  async getForAdmin(incidentId: string, tx?: Transaction): Promise<AdminIncident | null> {
    const r = await this.query<AdminRow>(tx, `${ADMIN_SELECT} where i.id_incidencia = $1`, [incidentId]);
    return r.rows[0] ? toAdminIncident(r.rows[0]) : null;
  }

  async setState(incidentId: string, state: IncidentState, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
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
