import type { Pool } from 'pg';
import type {
  AccountIncident, AccountTicket, AdminAccountDetail, AdminAccountFilter, AdminAccountQueries, AdminAccountState, AdminAccountSummary,
} from '../../../domain/identity/repositories/account-queries.js';
import type { AdminLevel, Role } from '../../../domain/identity/roles.js';
import { orderClause } from '../../../shared/list-query.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Cuentas de los cuatro roles para el administrador (módulo identity, §5.3): solo lectura. */
export const MANDATE: Mandate = 'L';

/** Las cuatro tablas de perfil en una sola forma, con el estado normalizado (`invitado` → `invitada`). */
const ACCOUNTS = `
  select 'hogar'::text as rol, u.id_usuario as id, u.nombres, u.apellidos, u.correo, u.estado_cuenta::text as estado,
         null::text as nivel, null::uuid as id_empresa, null::text as empresa, u.fecha_creacion
    from public.usuario u
  union all
  select 'responsable', r.id_responsable, r.nombres, r.apellidos, r.correo,
         case r.estado_cuenta when 'activo' then 'activa' when 'suspendido' then 'suspendida' else 'invitada' end,
         null, e.id_empresa, e.nombre_comercial, r.fecha_creacion
    from public.responsable_empresa r join public.empresa e on e.id_empresa = r.id_empresa
  union all
  select 'personal', p.id_personal, p.nombres, p.apellidos, p.correo, p.estado_cuenta::text,
         null, e.id_empresa, e.nombre_comercial, p.fecha_creacion
    from public.personal p
    join public.zona_empresa z on z.id_zona_empresa = p.id_zona_empresa
    join public.empresa e on e.id_empresa = z.id_empresa
  union all
  select 'administrador', a.id_administrador, a.nombres, a.apellidos, a.correo, null, a.nivel_permiso::text, null, null, a.fecha_creacion
    from public.administrador a`;

interface Row {
  rol: Role; id: string; nombres: string; apellidos: string; correo: string; estado: AdminAccountState | null; nivel: AdminLevel | null;
  id_empresa: string | null; empresa: string | null; fecha_creacion: Date;
}

const toSummary = (r: Row): AdminAccountSummary => ({
  role: r.rol, profileId: r.id, firstNames: r.nombres, lastNames: r.apellidos, email: r.correo, state: r.estado, level: r.nivel,
  companyId: r.id_empresa, companyName: r.empresa, createdAt: r.fecha_creacion,
});

export class AdminAccountQueriesPg extends PgRepository implements AdminAccountQueries {
  constructor(pool: Pool) {
    super(pool);
  }

  async list(filter: AdminAccountFilter, page: { limit: number; offset: number }): Promise<{ items: AdminAccountSummary[]; total: number }> {
    // `q` se busca como texto literal (strpos), no como patrón: un % o un _ del cliente no cambian la búsqueda (RS-09).
    const where = `where ($1::text is null or c.rol = $1::text)
                     and ($2::text is null or c.estado = $2::text)
                     and ($3::text is null or strpos(lower(c.nombres || ' ' || c.apellidos || ' ' || c.correo), lower($3::text)) > 0)
                     and ($4::uuid is null or c.id_empresa = $4::uuid)
                     and ($5::text is null or c.nivel = $5::text)
                     and ($6::timestamptz is null or c.fecha_creacion >= $6::timestamptz)
                     and ($7::timestamptz is null or c.fecha_creacion < $7::timestamptz)`;
    const params = [filter.role ?? null, filter.state ?? null, filter.q ?? null, filter.companyId ?? null, filter.level ?? null, filter.from ?? null, filter.to ?? null];
    const order = orderClause({ createdAt: 'c.fecha_creacion', name: "lower(c.nombres || ' ' || c.apellidos)" }, filter.sort, filter.direction,
      'c.fecha_creacion desc, c.id', 'c.id');
    const [rows, count] = await Promise.all([
      this.query<Row>(undefined, `select c.* from (${ACCOUNTS}) c ${where} order by ${order} limit $8 offset $9`,
        [...params, page.limit, page.offset]),
      this.query<{ n: number }>(undefined, `select count(*)::int as n from (${ACCOUNTS}) c ${where}`, params),
    ]);
    return { items: rows.rows.map(toSummary), total: count.rows[0]?.n ?? 0 };
  }

  async detail(role: Role, profileId: string): Promise<AdminAccountDetail | null> {
    const row = (await this.query<Row>(undefined, `select c.* from (${ACCOUNTS}) c where c.rol = $1::text and c.id = $2`, [role, profileId])).rows[0];
    if (!row) return null;

    const phone = role === 'hogar'
      ? (await this.query<{ numero: string }>(undefined,
        'select numero from public.telefono_usuario where id_usuario = $1 order by es_principal desc, fecha_creacion limit 1', [profileId])).rows[0]?.numero ?? null
      : role === 'responsable'
        ? (await this.query<{ telefono: string | null }>(undefined, 'select telefono from public.responsable_empresa where id_responsable = $1', [profileId])).rows[0]?.telefono ?? null
        : role === 'personal'
          ? (await this.query<{ numero: string }>(undefined,
            'select numero from public.telefono_personal where id_personal = $1 order by es_principal desc, fecha_creacion limit 1', [profileId])).rows[0]?.numero ?? null
          : null;

    const bookingCount = role === 'hogar' || role === 'personal'
      ? (await this.query<{ n: number }>(undefined,
        `select count(*)::int as n from public.reserva where ${role === 'hogar' ? 'id_usuario' : 'id_personal'} = $1`, [profileId])).rows[0]?.n ?? 0
      : 0;

    let tickets: AccountTicket[] = [];
    if (role === 'hogar' || role === 'responsable') {
      const r = await this.query<{
        id_ticket: string; codigo_ticket: string; tipo: string; prioridad: string; estado_ticket: string; id_reserva: string | null; fecha_creacion: Date;
      }>(undefined,
        `select id_ticket, codigo_ticket, tipo::text as tipo, prioridad::text as prioridad, estado_ticket::text as estado_ticket, id_reserva, fecha_creacion
           from public.ticket_soporte where ${role === 'hogar' ? 'id_usuario' : 'id_responsable'} = $1
          order by fecha_creacion desc, id_ticket limit 50`, [profileId]);
      tickets = r.rows.map((t) => ({
        ticketId: t.id_ticket, code: t.codigo_ticket, type: t.tipo, priority: t.prioridad, state: t.estado_ticket, bookingId: t.id_reserva, createdAt: t.fecha_creacion,
      }));
    }

    let incidents: AccountIncident[] = [];
    if (role === 'personal') {
      const r = await this.query<{ id_incidencia: string; id_reserva: string; tipo_incidencia: string; estado: string; fecha_creacion: Date }>(undefined,
        `select id_incidencia, id_reserva, tipo_incidencia::text as tipo_incidencia, estado::text as estado, fecha_creacion
           from public.incidencia where id_personal = $1 order by fecha_creacion desc, id_incidencia limit 50`, [profileId]);
      incidents = r.rows.map((i) => ({ incidentId: i.id_incidencia, bookingId: i.id_reserva, type: i.tipo_incidencia, state: i.estado, createdAt: i.fecha_creacion }));
    }

    return { ...toSummary(row), phone, bookingCount, tickets, incidents };
  }
}
