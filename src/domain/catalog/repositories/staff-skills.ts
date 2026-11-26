import type { Transaccion } from '../../common/unit-of-work.js';

/** Franja semanal de trabajo (`horario_personal`): `day` 1 = lunes … 7 = domingo; horas `HH:MM` locales. */
export interface WeeklySlot {
  day: number;
  start: string;
  end: string;
}

export interface StaffSkills {
  categoryIds: string[];
  schedule: WeeklySlot[];
}

/** Categorías y horarios del personal (módulo catalog, mandato **LE**: `personal_categoria`, `horario_personal`). */
export interface StaffSkillsRepository {
  get(staffId: string, tx?: Transaccion): Promise<StaffSkills>;
  /** Reemplaza las categorías. Devuelve las que no existen (y no guarda nada si hay alguna). */
  setCategories(staffId: string, categoryIds: readonly string[], tx: Transaccion): Promise<{ missing: string[] }>;
  /** Reemplaza el horario semanal. */
  setSchedule(staffId: string, schedule: readonly WeeklySlot[], tx: Transaccion): Promise<void>;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Valida un horario semanal: días 1–7, horas `HH:MM`, fin después del inicio y sin franjas que se solapen el mismo
 * día. Devuelve el primer problema en texto para el cliente, o null si es válido.
 */
export function scheduleProblem(schedule: readonly WeeklySlot[]): string | null {
  for (const s of schedule) {
    if (!Number.isInteger(s.day) || s.day < 1 || s.day > 7) return 'El día debe ser de 1 (lunes) a 7 (domingo)';
    if (!HHMM.test(s.start) || !HHMM.test(s.end)) return 'Las horas van en formato HH:MM';
    if (s.end <= s.start) return 'La hora de fin debe ser posterior a la de inicio';
  }
  const byDay = new Map<number, WeeklySlot[]>();
  for (const s of schedule) byDay.set(s.day, [...(byDay.get(s.day) ?? []), s]);
  for (const slots of byDay.values()) {
    const sorted = [...slots].sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i]!.start < sorted[i - 1]!.end) return 'Dos franjas del mismo día se solapan';
    }
  }
  return null;
}
