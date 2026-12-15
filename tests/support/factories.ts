import { randomBytes, randomUUID } from 'node:crypto';
import type { AuthAdmin } from '../../src/domain/identity/ports.js';
import type { AdminLevel, Role } from '../../src/domain/identity/roles.js';
import { centsToNumeric } from '../../src/infrastructure/db/money-pg.js';
import type { SqlExecutor } from './cleanup.js';
import type { RegisteredTable, RunRegistry } from './run-registry.js';
import { signIn, signInWithTotp, type Session, type SessionConfig } from './sessions.js';

/**
 * Fábricas de datos de prueba contra el proyecto real (§8.1, CP1.5). Todo lo que crean:
 * - lleva la marca de la corrida (correos `<rol>.<n>.<ID_CORRIDA>@pruebas.poppins.invalid`, `app_metadata.prueba`,
 *   nombres de empresa y categoría con `[PRUEBA <ID_CORRIDA>]`);
 * - queda anotado en el registro de la corrida en cuanto existe, para que la limpieza lo borre aunque la prueba falle.
 */

export interface FactoryContext {
  db: SqlExecutor;
  auth: AuthAdmin;
  registry: RunRegistry;
  sessions: SessionConfig;
}

export interface TestAccount {
  role: Role;
  authId: string;
  profileId: string;
  email: string;
  password: string;
}

export interface TestHousehold extends TestAccount {
  addressId: string;
  address: { street: string; sector: string; city: string };
}

export interface TestAdmin extends TestAccount {
  level: AdminLevel;
}

export interface TestCompany {
  companyId: string;
  zoneId: string;
  manager: TestAccount;
}

export interface TestStaff extends TestAccount {
  companyId: string;
  zoneId: string;
}

export interface TestSlot {
  slotId: string;
  companyId: string;
  startsAt: Date;
}

export const BOOKING_STATES = ['agendada', 'confirmada', 'en_camino', 'en_ejecucion', 'completada', 'cancelada'] as const;
export type BookingState = (typeof BOOKING_STATES)[number];

export interface TestBooking {
  bookingId: string;
  code: string;
  state: BookingState;
  householdProfileId: string;
  companyId: string;
  staffProfileId: string | null;
  slotId: string;
  paymentId: string | null;
  priceCents: number;
}

const STAFF_STATES: readonly BookingState[] = ['en_camino', 'en_ejecucion', 'completada'];
const PAID_STATES: readonly BookingState[] = ['confirmada', 'en_camino', 'en_ejecucion', 'completada'];

export class TestDataFactory {
  private seq = 0;
  private defaultCategory: Promise<string> | undefined;
  private readonly sessionCache = new Map<string, Promise<Session>>();

  constructor(private readonly ctx: FactoryContext) {}

  get runId(): string {
    return this.ctx.registry.runId;
  }

  /** Prefijo visible de la corrida (§8.1). */
  get mark(): string {
    return `[PRUEBA ${this.runId}]`;
  }

  async household(options: { sector?: string; city?: string } = {}): Promise<TestHousehold> {
    const account = await this.account('hogar');
    await this.insert('public.usuario', 'id_usuario',
      `insert into public.usuario (id_usuario, id_auth, nombres, apellidos, correo)
       values ($1, $2, 'Hogar', $3, $4) returning id_usuario`,
      [account.profileId, account.authId, this.mark, account.email]);
    const address = { street: 'Calle de Prueba 1', sector: options.sector ?? 'Piantini', city: options.city ?? 'Santo Domingo' };
    const addressId = await this.insert('public.direccion', 'id_direccion',
      `insert into public.direccion (id_usuario, alias, calle, sector, ciudad, es_principal)
       values ($1, 'Casa', $2, $3, $4, true) returning id_direccion`,
      [account.profileId, address.street, address.sector, address.city]);
    return { ...account, addressId, address };
  }

  /** Empresa certificada con una zona y un responsable activo (D-30). */
  async certifiedCompany(options: { zone?: string } = {}): Promise<TestCompany> {
    const n = this.next();
    const companyId = await this.insert('public.empresa', 'id_empresa',
      `insert into public.empresa (razon_social, nombre_comercial, rnc, correo_empresarial, telefono_contacto,
         direccion_fiscal, estado_operativo, fecha_certificacion)
       values ($1, $2, $3, $4, '809-000-0000', 'Calle de Prueba 2', 'certificada', now()) returning id_empresa`,
      [`${this.mark} Empresa ${n} SRL`, `${this.mark} Empresa ${n}`, `PRB-${this.runId}-${n}`, this.email('empresa', n)]);
    const zoneId = await this.insert('public.zona_empresa', 'id_zona_empresa',
      `insert into public.zona_empresa (id_empresa, zona, provincia) values ($1, $2, 'Distrito Nacional')
       returning id_zona_empresa`, [companyId, options.zone ?? 'Piantini']);
    const manager = await this.account('responsable');
    await this.insert('public.responsable_empresa', 'id_responsable',
      `insert into public.responsable_empresa (id_responsable, id_empresa, id_auth, nombres, apellidos, correo,
         estado_cuenta, fecha_activacion)
       values ($1, $2, $3, 'Responsable', $4, $5, 'activo', now()) returning id_responsable`,
      [manager.profileId, companyId, manager.authId, this.mark, manager.email]);
    return { companyId, zoneId, manager };
  }

  /** Personal verificado y activo de la empresa (RN-04). */
  async verifiedStaff(company: TestCompany): Promise<TestStaff> {
    const account = await this.account('personal');
    await this.insert('public.personal', 'id_personal',
      `insert into public.personal (id_personal, id_zona_empresa, id_auth, nombres, apellidos, correo, estado_verificacion)
       values ($1, $2, $3, 'Personal', $4, $5, 'aprobada') returning id_personal`,
      [account.profileId, company.zoneId, account.authId, this.mark, account.email]);
    return { ...account, companyId: company.companyId, zoneId: company.zoneId };
  }

  /** Personal anonimizado (cuenta borrada): correo como 'eliminado+...@poppins.invalid' (D-22). */
  async insertAnonimizedStaff(company: TestCompany): Promise<TestStaff> {
    const profileId = randomUUID();
    const email = `eliminado+anonimizado+${profileId}@poppins.invalid`;
    const { idAuth } = await this.ctx.auth.create({
      email: email, password: `Prueba-${randomBytes(9).toString('base64url')}-7a`, confirmedEmail: true,
      appMetadata: { rol: 'personal', id_perfil: profileId, prueba: this.runId },
    });
    this.ctx.registry.addAuthUser(idAuth);
    await this.insert('public.personal', 'id_personal',
      `insert into public.personal (id_personal, id_zona_empresa, id_auth, nombres, apellidos, correo, estado_cuenta, estado_verificacion)
       values ($1, $2, $3, 'Usuario', '', $4, 'suspendida', 'aprobada') returning id_personal`,
      [profileId, company.zoneId, idAuth, email]);
    return {
      role: 'personal', authId: idAuth, profileId, email, password: '', companyId: company.companyId, zoneId: company.zoneId,
    };
  }

  /** Administrador del nivel pedido. `superadmin` necesita M-002 aplicada. Su sesión es `aal2` (ver `session`). */
  async admin(level: AdminLevel): Promise<TestAdmin> {
    const account = await this.account('administrador');
    await this.insert('public.administrador', 'id_administrador',
      `insert into public.administrador (id_administrador, id_auth, nombres, apellidos, correo, nivel_permiso)
       values ($1, $2, 'Administrador', $3, $4, $5::public.nivel_permiso_admin) returning id_administrador`,
      [account.profileId, account.authId, this.mark, account.email, level]);
    return { ...account, level };
  }

  /** Categoría marcada de la corrida (§8.1, punto 7): no depende de que la semilla esté aplicada. */
  async category(): Promise<string> {
    const n = this.next();
    return this.insert('public.categoria_servicio', 'id_categoria',
      `insert into public.categoria_servicio (nombre, descripcion, codigo) values ($1, 'Categoría de prueba', $2) returning id_categoria`,
      [`${this.mark} Limpieza ${n}`, `t${this.mark.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(-12)}${n}`]);
  }

  /** Categoría marcada de la corrida con precio y duración referencial (BE-005). */
  async createCategoryWithRef(priceCents: number | null, durationMinutes: number | null): Promise<string> {
    const n = this.next();
    return this.insert('public.categoria_servicio', 'id_categoria',
      `insert into public.categoria_servicio (nombre, descripcion, codigo, precio_referencial, duracion_referencial)
       values ($1, 'Categoría de prueba con referencia', $2, $3, $4) returning id_categoria`,
      [`${this.mark} Limpieza con referencia ${n}`, `t${this.mark.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(-12)}${n}`,
        priceCents === null ? null : centsToNumeric(priceCents), durationMinutes]);
  }

  async slot(company: TestCompany, options: { capacity?: number; startsAt?: Date } = {}): Promise<TestSlot> {
    const n = this.next();
    const startsAt = options.startsAt ?? new Date(Date.now() + (48 + n) * 3_600_000);
    const endsAt = new Date(startsAt.getTime() + 2 * 3_600_000);
    const slotId = await this.insert('public.cupo', 'id_cupo',
      `insert into public.cupo (id_empresa, fecha_hora_inicio, fecha_hora_fin, capacidad)
       values ($1, $2, $3, $4) returning id_cupo`,
      [company.companyId, startsAt, endsAt, options.capacity ?? 3]);
    return { slotId, companyId: company.companyId, startsAt };
  }

  /**
   * Reserva en el estado pedido. Respeta las reglas de la base: `confirmada` y posteriores llevan un pago aprobado
   * (RN-05) y desde `en_camino` llevan personal verificado de la empresa (RN-04). Ocupa un lugar del cupo salvo
   * si está cancelada.
   */
  async booking(state: BookingState, parts: {
    household?: TestHousehold; company?: TestCompany; staff?: TestStaff; slot?: TestSlot; priceCents?: number;
  } = {}): Promise<TestBooking> {
    const household = parts.household ?? (await this.household());
    const company = parts.company ?? (await this.certifiedCompany());
    const slot = parts.slot ?? (await this.slot(company));
    const staff = parts.staff ?? (STAFF_STATES.includes(state) ? await this.verifiedStaff(company) : undefined);
    const categoryId = await (this.defaultCategory ??= this.category());
    const priceCents = parts.priceCents ?? 150_000;
    const price = centsToNumeric(priceCents);
    const code = `PRB-${this.runId}-${this.next()}`;

    const bookingId = await this.insert('public.reserva', 'id_reserva',
      `insert into public.reserva (codigo_reserva, id_usuario, id_empresa, id_personal, id_responsable, id_categoria,
         id_cupo, direccion_alias, direccion_calle, direccion_sector, direccion_ciudad, fecha_hora, precio_categoria,
         subtotal, precio_total, estado_reserva, fecha_asignacion, motivo_cancelacion)
       values ($1, $2, $3, $4, $5, $6, $7, 'Casa', $8, $9, $10, $11, $12, $12, $12,
               $13::public.estado_reserva, $14, $15)
       returning id_reserva`,
      [code, household.profileId, company.companyId, staff?.profileId ?? null, staff ? company.manager.profileId : null,
        categoryId, slot.slotId, household.address.street, household.address.sector, household.address.city,
        slot.startsAt, price, state === 'cancelada' ? 'cancelada' : 'agendada', staff ? new Date() : null,
        state === 'cancelada' ? 'Cancelada por la fábrica de pruebas' : null]);

    let paymentId: string | null = null;
    if (PAID_STATES.includes(state)) {
      paymentId = await this.insert('public.pago', 'id_pago',
        `insert into public.pago (id_reserva, monto_cobrado, metodo_pago, referencia_transaccion, fecha_transaccion, estado)
         values ($1, $2, 'tarjeta_credito', $3, now(), 'aprobado') returning id_pago`,
        [bookingId, price, `${code}-PAGO`]);
      const now = Date.now();
      await this.ctx.db.query(
        `update public.reserva
            set estado_reserva = $2::public.estado_reserva,
                fecha_confirmacion_recepcion = $3, hora_llegada_real = $4, hora_inicio_real = $4, hora_fin_real = $5
          where id_reserva = $1`,
        [bookingId, state,
          STAFF_STATES.includes(state) ? new Date(now) : null,
          state === 'en_ejecucion' || state === 'completada' ? new Date(now - 2 * 3_600_000) : null,
          state === 'completada' ? new Date(now) : null]);
    }
    if (state !== 'cancelada') {
      await this.ctx.db.query('update public.cupo set cupos_ocupados = cupos_ocupados + 1 where id_cupo = $1', [slot.slotId]);
    }
    return {
      bookingId, code, state, householdProfileId: household.profileId, companyId: company.companyId,
      staffProfileId: staff?.profileId ?? null, slotId: slot.slotId, paymentId, priceCents,
    };
  }

  /** La empresa ofrece la categoría con ese precio (servicio_empresa; se borra en cascada con la empresa). */
  async offerService(company: TestCompany, categoryId: string, priceCents: number, durationMinutes = 120): Promise<void> {
    await this.ctx.db.query(
      'insert into public.servicio_empresa (id_empresa, id_categoria, precio, duracion_estimada) values ($1, $2, $3, $4)',
      [company.companyId, categoryId, centsToNumeric(priceCents), durationMinutes]);
  }

  /** Servicio adicional marcado de la corrida. */
  async addon(): Promise<string> {
    return this.insert('public.servicio_adicional', 'id_servicio_adicional',
      'insert into public.servicio_adicional (nombre) values ($1) returning id_servicio_adicional', [`${this.mark} Adicional ${this.next()}`]);
  }

  async offerAddon(company: TestCompany, addonId: string, priceCents: number): Promise<void> {
    await this.ctx.db.query(
      'insert into public.empresa_servicio_adicional (id_empresa, id_servicio_adicional, precio) values ($1, $2, $3)',
      [company.companyId, addonId, centsToNumeric(priceCents)]);
  }

  async setCompanyStatus(company: TestCompany, status: 'pendiente' | 'certificada' | 'suspendida'): Promise<void> {
    await this.ctx.db.query('update public.empresa set estado_operativo = $2::public.estado_operativo_empresa where id_empresa = $1',
      [company.companyId, status]);
  }

  /** Reseña de una reserva completada (el trigger lo exige) con sus etiquetas; la reputación la recalcula el trigger. */
  async review(booking: TestBooking, rating: number, options: { comment?: string; tags?: readonly string[]; status?: 'visible' | 'oculta' } = {}): Promise<string> {
    const reviewId = await this.insert('public.resena', 'id_resena',
      `insert into public.resena (id_reserva, calificacion, comentario, estado_moderacion)
       values ($1, $2, $3, $4::public.estado_moderacion_resena) returning id_resena`,
      [booking.bookingId, rating, options.comment ?? null, options.status ?? 'visible']);
    for (const tag of options.tags ?? []) {
      await this.ctx.db.query('insert into public.resena_etiqueta (id_resena, etiqueta) values ($1, $2::public.etiqueta_resena)', [reviewId, tag]);
    }
    return reviewId;
  }

  /** Sesión real de la cuenta: `aal2` con TOTP para administradores (D-34), `aal1` para el resto. Se reutiliza. */
  session(account: TestAccount): Promise<Session> {
    let s = this.sessionCache.get(account.authId);
    if (!s) {
      s = account.role === 'administrador'
        ? signInWithTotp(this.ctx.sessions, account.email, account.password)
        : signIn(this.ctx.sessions, account.email, account.password);
      this.sessionCache.set(account.authId, s);
    }
    return s;
  }

  private next(): number {
    return ++this.seq;
  }

  private email(kind: string, n: number): string {
    return `${kind}.${n}.${this.runId}@pruebas.poppins.invalid`.toLowerCase();
  }

  /** Credencial de Auth con el perfil ya decidido en `app_metadata` (D-20) y la marca de la corrida. */
  private async account(role: Role): Promise<TestAccount> {
    const profileId = randomUUID();
    const email = this.email(role, this.next());
    const password = `Prueba-${randomBytes(9).toString('base64url')}-7a`;
    const { idAuth } = await this.ctx.auth.create({
      email: email, password: password, confirmedEmail: true,
      appMetadata: { rol: role, id_perfil: profileId, prueba: this.runId },
    });
    this.ctx.registry.addAuthUser(idAuth);
    return { role, authId: idAuth, profileId, email, password };
  }

  /** Inserta, anota el id en el registro y lo devuelve. */
  private async insert(table: RegisteredTable, idColumn: string, sql: string, params: unknown[]): Promise<string> {
    const r = await this.ctx.db.query(sql, params);
    const id = r.rows[0]?.[idColumn];
    if (typeof id !== 'string') throw new Error(`${table}: el insert no devolvió ${idColumn}`);
    this.ctx.registry.addRow(table, id);
    return id;
  }
}
