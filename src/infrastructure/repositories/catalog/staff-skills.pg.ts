import type { Pool } from 'pg';
import type { StaffSkills, StaffSkillsRepository, WeeklySlot } from '../../../domain/catalog/repositories/staff-skills.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Categorías y horario semanal del personal (módulo catalog, §5.3). */
export const MANDATE: Mandate = 'LE';

export class StaffSkillsPg extends PgRepository implements StaffSkillsRepository {
  constructor(pool: Pool) {
    super(pool);
  }

  async get(staffId: string, tx?: Transaction): Promise<StaffSkills> {
    const [categories, schedule] = await Promise.all([
      this.query<{ id_categoria: string }>(tx, 'select id_categoria from public.personal_categoria where id_personal = $1 order by id_categoria', [staffId]),
      this.query<{ dia: number; inicio: string; fin: string }>(tx,
        `select dia, to_char(hora_inicio, 'HH24:MI') as inicio, to_char(hora_fin, 'HH24:MI') as fin
           from public.horario_personal where id_personal = $1 order by dia, hora_inicio`, [staffId]),
    ]);
    return {
      categoryIds: categories.rows.map((r) => r.id_categoria),
      schedule: schedule.rows.map((r) => ({ day: r.dia, start: r.inicio, end: r.fin })),
    };
  }

  async setCategories(staffId: string, categoryIds: readonly string[], tx: Transaction): Promise<{ missing: string[] }> {
    const unique = [...new Set(categoryIds)];
    const found = await this.query<{ id_categoria: string }>(tx,
      'select id_categoria from public.categoria_servicio where id_categoria = any($1::uuid[])', [unique]);
    const existing = new Set(found.rows.map((r) => r.id_categoria));
    const missing = unique.filter((id) => !existing.has(id));
    if (missing.length > 0) return { missing };
    await this.query(tx, 'delete from public.personal_categoria where id_personal = $1', [staffId]);
    if (unique.length > 0) {
      await this.query(tx, 'insert into public.personal_categoria (id_personal, id_categoria) select $1, unnest($2::uuid[])', [staffId, unique]);
    }
    return { missing: [] };
  }

  async setSchedule(staffId: string, schedule: readonly WeeklySlot[], tx: Transaction): Promise<void> {
    await this.query(tx, 'delete from public.horario_personal where id_personal = $1', [staffId]);
    if (schedule.length === 0) return;
    await this.query(tx,
      `insert into public.horario_personal (id_personal, dia, hora_inicio, hora_fin)
       select $1, d, i::time, f::time from unnest($2::smallint[], $3::text[], $4::text[]) as t(d, i, f)`,
      [staffId, schedule.map((s) => s.day), schedule.map((s) => s.start), schedule.map((s) => s.end)]);
  }
}
