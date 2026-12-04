import type { Transaction } from '../../common/unit-of-work.js';

/** Claves de `interno.parametro` (M-006). Son datos guardados: se quedan en español. */
export const SETTING_KEYS = [
  'comision_por_defecto', 'itbis', 'penalidad_confirmada', 'penalidad_en_camino', 'tolerancia_puntualidad_minutos',
  'sla_horas_alta', 'sla_horas_media', 'sla_horas_baja',
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

/** Un parámetro tal como se guarda. */
export interface StoredSetting {
  key: SettingKey;
  /** Nulo solo en los SLA (sin SLA para esa prioridad). */
  value: number | null;
  description: string;
  updatedAt: Date;
  /** Quien lo cambió por última vez; nulo si es la semilla. */
  adminId: string | null;
}

/** Los parámetros generales ya interpretados (DC-9): lo que leen los casos de uso. */
export interface Settings {
  /** Porcentaje de comisión de Poppins si la empresa no tiene una propia (D-26). */
  defaultCommission: number;
  /** Porcentaje de ITBIS que se congela al agendar. */
  itbisRate: number;
  /** Porcentaje que se retiene al cancelar una reserva confirmada. */
  confirmedCancellationPenalty: number;
  /** Porcentaje que se retiene al cancelar con el personal en camino. */
  enRouteCancellationPenalty: number;
  /** Minutos de gracia para contar una llegada como puntual. */
  punctualityToleranceMinutes: number;
  /** Horas de SLA por prioridad del ticket; sin la llave, sin SLA. */
  slaHours: { alta?: number; media?: number; baja?: number };
}

/** Lo que los casos de uso piden: los parámetros vigentes (con caché corta). */
export interface SettingsProvider {
  current(): Promise<Settings>;
}

/**
 * Parámetros generales (módulo administration, mandato **LE**: `interno.parametro`). Los valores del `.env` son solo
 * la semilla: `seedMissing` agrega las claves que falten y no toca las que ya existen.
 */
export interface SettingsStore {
  all(tx?: Transaction): Promise<StoredSetting[]>;
  /** Como `all` pero bloquea las filas hasta el fin de la transacción (para registrar el valor anterior). */
  lockAll(tx: Transaction): Promise<StoredSetting[]>;
  seedMissing(defaults: readonly { key: SettingKey; value: number | null; description: string }[]): Promise<void>;
  update(changes: readonly { key: SettingKey; value: number | null }[], adminId: string, tx: Transaction): Promise<void>;
}
