import type { Pool } from 'pg';
import type { CompanySlot, CompanySlots, SlotUpdateResult } from '../../../domain/catalog/repositories/company-slots.js';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** Cupos de la empresa (módulo catalog, §5.3). */
export const MANDATO: Mandato = 'LE';

const SLOT_SELECT = `
  select c.id_cupo, c.fecha_hora_inicio, c.fecha_hora_fin, c.capacidad, c.cupos_ocupados,
         (select count(*)::int from public.reserva r where r.id_cupo = c.id_cupo) as reservas
    from public.cupo c`;

interface SlotRow { id_cupo: string; fecha_hora_inicio: Date; fecha_hora_fin: Date; capacidad: number; cupos_ocupados: number; reservas: number }

const toSlot = (r: SlotRow): CompanySlot => ({
  slotId: r.id_cupo, startsAt: r.fecha_hora_inicio, endsAt: r.fecha_hora_fin, capacity: r.capacidad, occupied: r.cupos_ocupados, bookings: r.reservas,
});

export class CompanySlotsPg extends RepositorioPg implements CompanySlots {
  constructor(pool: Pool) {
    super(pool);
  }

  async list(companyId: string, range: { from: Date; to: Date }, page: { limit: number; offset: number }): Promise<{ items: CompanySlot[]; total: number }> {
    const where = 'where c.id_empresa = $1 and c.fecha_hora_inicio >= $2 and c.fecha_hora_inicio < $3';
    const [rows, count] = await Promise.all([
      this.consultar<SlotRow>(undefined, `${SLOT_SELECT} ${where} order by c.fecha_hora_inicio, c.id_cupo limit $4 offset $5`,
        [companyId, range.from, range.to, page.limit, page.offset]),
      this.consultar<{ n: number }>(undefined, `select count(*)::int as n from public.cupo c ${where}`, [companyId, range.from, range.to]),
    ]);
    return { items: rows.rows.map(toSlot), total: count.rows[0]?.n ?? 0 };
  }

  async get(companyId: string, slotId: string, tx?: Transaccion): Promise<CompanySlot | null> {
    const r = await this.consultar<SlotRow>(tx, `${SLOT_SELECT} where c.id_empresa = $1 and c.id_cupo = $2`, [companyId, slotId]);
    return r.rows[0] ? toSlot(r.rows[0]) : null;
  }

  /** Serializa las altas y cambios de franja de una empresa: sin índice único, así no entran dos iguales a la vez. */
  private async lockCompany(companyId: string, tx: Transaccion): Promise<void> {
    await this.consultar(tx, "select pg_advisory_xact_lock(hashtext('cupos:' || $1))", [companyId]);
  }

  private async sameRangeExists(companyId: string, startsAt: Date, endsAt: Date, exceptSlotId: string | null, tx: Transaccion): Promise<boolean> {
    const r = await this.consultar(tx,
      `select 1 from public.cupo where id_empresa = $1 and fecha_hora_inicio = $2 and fecha_hora_fin = $3
          and ($4::uuid is null or id_cupo <> $4)`, [companyId, startsAt, endsAt, exceptSlotId]);
    return (r.rowCount ?? 0) > 0;
  }

  async create(companyId: string, slot: { startsAt: Date; endsAt: Date; capacity: number }, tx: Transaccion): Promise<CompanySlot | 'duplicate'> {
    await this.lockCompany(companyId, tx);
    if (await this.sameRangeExists(companyId, slot.startsAt, slot.endsAt, null, tx)) return 'duplicate';
    const r = await this.consultar<{ id: string }>(tx,
      `insert into public.cupo (id_empresa, fecha_hora_inicio, fecha_hora_fin, capacidad) values ($1, $2, $3, $4)
       returning id_cupo as id`, [companyId, slot.startsAt, slot.endsAt, slot.capacity]);
    return (await this.get(companyId, r.rows[0]!.id, tx))!;
  }

  async update(companyId: string, slotId: string, changes: { startsAt?: Date; endsAt?: Date; capacity?: number }, now: Date, tx: Transaccion): Promise<SlotUpdateResult> {
    await this.lockCompany(companyId, tx);
    // La fila bloqueada: una reserva simultánea espera a que termine el cambio (y viceversa).
    const current = (await this.consultar<SlotRow>(tx, `${SLOT_SELECT} where c.id_empresa = $1 and c.id_cupo = $2 for update of c`, [companyId, slotId])).rows[0];
    if (!current) return 'not_found';
    if (current.fecha_hora_inicio.getTime() <= now.getTime()) return 'past';
    if (changes.capacity !== undefined && changes.capacity < current.cupos_ocupados) return 'below_occupied';
    const startsAt = changes.startsAt ?? current.fecha_hora_inicio;
    const endsAt = changes.endsAt ?? current.fecha_hora_fin;
    const moved = startsAt.getTime() !== current.fecha_hora_inicio.getTime() || endsAt.getTime() !== current.fecha_hora_fin.getTime();
    if (moved) {
      // Una reserva congeló la fecha del cupo (`reserva.fecha_hora`): mover el cupo la dejaría desincronizada.
      if (current.reservas > 0) return 'has_bookings';
      if (await this.sameRangeExists(companyId, startsAt, endsAt, slotId, tx)) return 'duplicate';
    }
    await this.consultar(tx,
      'update public.cupo set fecha_hora_inicio = $3, fecha_hora_fin = $4, capacidad = $5 where id_cupo = $2 and id_empresa = $1',
      [companyId, slotId, startsAt, endsAt, changes.capacity ?? current.capacidad]);
    return (await this.get(companyId, slotId, tx))!;
  }

  async delete(companyId: string, slotId: string, tx: Transaccion): Promise<'deleted' | 'not_found' | 'has_bookings'> {
    const current = (await this.consultar<SlotRow>(tx, `${SLOT_SELECT} where c.id_empresa = $1 and c.id_cupo = $2 for update of c`, [companyId, slotId])).rows[0];
    if (!current) return 'not_found';
    if (current.reservas > 0) return 'has_bookings';
    await this.consultar(tx, 'delete from public.cupo where id_cupo = $2 and id_empresa = $1', [companyId, slotId]);
    return 'deleted';
  }
}
