import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';

/** Resultado escalar de una consulta sobre la base efímera. */
export async function scalar<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T> {
  const r = await db.query<Record<string, T>>(sql, params);
  const row = r.rows[0];
  if (!row) throw new Error('la consulta no devolvió filas');
  return Object.values(row)[0] as T;
}

export interface BaseScenario {
  companyId: string;
  zoneId: string;
  managerId: string;
  staffId: string;
  householdId: string;
  categoryId: string;
  slotId: string;
}

interface ScenarioOptions {
  /** Sufijo de los correos de la empresa y del hogar (por ejemplo `@demo.poppins.invalid`). */
  emailDomain?: string;
  companyState?: 'pendiente' | 'certificada' | 'suspendida';
  slotStart?: string;
  slotEnd?: string;
}

/**
 * Una empresa certificada con zona, responsable activo, personal aprobado y un cupo, y un hogar, sobre una base efímera con
 * el catálogo sembrado. Inserta directo por SQL: sirve para probar migraciones, disparadores y scripts SQL.
 */
export async function seedBaseScenario(db: PGlite, options: ScenarioOptions = {}): Promise<BaseScenario> {
  const domain = options.emailDomain ?? '@x.invalid';
  const tag = randomUUID().slice(0, 8);
  const companyId = await scalar<string>(db,
    `insert into public.empresa (razon_social, nombre_comercial, rnc, correo_empresarial, telefono_contacto,
       direccion_fiscal, estado_operativo)
     values ($1, $1, $2, $3, '8090000000', 'Calle 1', $4) returning id_empresa`,
    [`Empresa ${tag}`, `rnc-${tag}`, `empresa.${tag}${domain}`, options.companyState ?? 'certificada']);
  const zoneId = await scalar<string>(db,
    "insert into public.zona_empresa (id_empresa, zona, provincia) values ($1, 'Piantini', 'Distrito Nacional') returning id_zona_empresa",
    [companyId]);
  const managerId = await scalar<string>(db,
    `insert into public.responsable_empresa (id_empresa, nombres, apellidos, correo, estado_cuenta)
     values ($1, 'Rita', 'Jefa', $2, 'activo') returning id_responsable`, [companyId, `jefa.${tag}${domain}`]);
  const staffId = await scalar<string>(db,
    `insert into public.personal (id_zona_empresa, nombres, apellidos, correo, estado_verificacion)
     values ($1, 'Carmen', 'Limpia', $2, 'aprobada') returning id_personal`, [zoneId, `carmen.${tag}${domain}`]);
  const householdId = await scalar<string>(db,
    "insert into public.usuario (nombres, apellidos, correo) values ('Ana', 'Hogar', $1) returning id_usuario",
    [`ana.${tag}${domain}`]);
  const categoryId = await scalar<string>(db,
    'select id_categoria from public.categoria_servicio order by nombre limit 1');
  const slotId = await scalar<string>(db,
    `insert into public.cupo (id_empresa, fecha_hora_inicio, fecha_hora_fin, capacidad)
     values ($1, $2, $3, 3) returning id_cupo`,
    [companyId, options.slotStart ?? '2030-01-10T12:00:00Z', options.slotEnd ?? '2030-01-10T17:00:00Z']);
  await db.query('insert into public.servicio_empresa (id_empresa, id_categoria, precio, duracion_estimada) values ($1, $2, 3000, 120)',
    [companyId, categoryId]);
  return { companyId, zoneId, managerId, staffId, householdId, categoryId, slotId };
}

interface BookingOptions {
  state?: 'agendada' | 'confirmada' | 'en_camino' | 'en_ejecucion' | 'completada' | 'cancelada';
  serviceAt?: string;
  staffId?: string | null;
  receptionConfirmed?: boolean;
  arrivedAt?: string | null;
  startedAt?: string | null;
}

/** Una reserva (con su pago aprobado cuando hace falta) del escenario. Devuelve el id de la reserva. */
export async function seedBooking(db: PGlite, s: BaseScenario, options: BookingOptions = {}): Promise<string> {
  const state = options.state ?? 'confirmada';
  const id = randomUUID();
  const needsPayment = state !== 'agendada' && state !== 'cancelada';
  // Se inserta agendada y se avanza: la base exige el pago aprobado antes de confirmar.
  await db.query(
    `insert into public.reserva (id_reserva, codigo_reserva, id_usuario, id_empresa, id_categoria, id_cupo, direccion_calle,
       direccion_sector, direccion_ciudad, fecha_hora, precio_categoria, subtotal, itbis, precio_total)
     values ($1, $2, $3, $4, $5, $6, 'Calle 2', 'Piantini', 'Santo Domingo', $7, 3000, 3000, 540, 3540)`,
    [id, `R-${id.slice(0, 8)}`, s.householdId, s.companyId, s.categoryId, s.slotId, options.serviceAt ?? '2030-01-10T12:00:00Z']);
  if (needsPayment) {
    await db.query(
      `insert into public.pago (id_reserva, monto_cobrado, metodo_pago, referencia_transaccion, estado, fecha_transaccion)
       values ($1, 3540, 'tarjeta_credito', $2, 'aprobado', now())`, [id, `ref-${id}`]);
  }
  if (state !== 'agendada') {
    const staffId = options.staffId === undefined ? s.staffId : options.staffId;
    await db.query(
      `update public.reserva set estado_reserva = $2, id_personal = $3, id_responsable = $4,
         fecha_asignacion = case when $3::uuid is null then null else now() end,
         fecha_confirmacion_recepcion = case when $5::boolean then now() else null end,
         hora_llegada_real = $6, hora_inicio_real = $7
       where id_reserva = $1`,
      [id, state, staffId, staffId ? s.managerId : null, options.receptionConfirmed ?? false,
        options.arrivedAt ?? null, options.startedAt ?? null]);
  }
  return id;
}
