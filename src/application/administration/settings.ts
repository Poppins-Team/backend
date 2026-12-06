import type { Transaction, UnitOfWork } from '../../domain/common/unit-of-work.js';
import {
  SETTING_KEYS, type SettingKey, type Settings, type SettingsStore, type StoredSetting,
} from '../../domain/administration/repositories/settings.js';
import type { Clock } from '../../shared/clock.js';
import { ValidationError } from '../../shared/errors.js';
import type { RecordAudit } from '../audit/contract.js';
import type { SettingsChanges, SettingsService, SettingsView } from './contract.js';

export interface SettingsServiceDeps {
  store: SettingsStore;
  /** La semilla: lo que dice el `.env` (solo se usa para las claves que aún no existen en la base). */
  defaults: Settings;
  unitOfWork: UnitOfWork;
  audit: RecordAudit;
  clock: Clock;
  /** DEC-07: al cambiar las horas de SLA de una prioridad, recalcula los tickets no resueltos (misma transacción). */
  recalculateSla?: (priority: 'alta' | 'media' | 'baja', hours: number | null, tx: Transaction) => Promise<unknown>;
  /** Vida de la caché en memoria; 60 segundos por defecto (CO-5). */
  ttlMs?: number;
}

const DESCRIPTIONS: Record<SettingKey, string> = {
  comision_por_defecto: 'Comisión de Poppins (%) cuando la empresa no tiene una propia',
  itbis: 'ITBIS (%) que se congela al agendar',
  penalidad_confirmada: 'Penalidad (%) al cancelar una reserva confirmada',
  penalidad_en_camino: 'Penalidad (%) al cancelar con el personal en camino',
  tolerancia_puntualidad_minutos: 'Minutos de gracia para contar una llegada como puntual',
  sla_horas_alta: 'Horas de SLA de un ticket de prioridad alta (vacío: sin SLA)',
  sla_horas_media: 'Horas de SLA de un ticket de prioridad media (vacío: sin SLA)',
  sla_horas_baja: 'Horas de SLA de un ticket de prioridad baja (vacío: sin SLA)',
};

const PERCENT_KEYS: ReadonlySet<SettingKey> = new Set(['comision_por_defecto', 'itbis', 'penalidad_confirmada', 'penalidad_en_camino']);
const SLA_MAX_HOURS = 8_760;

const hasAtMostTwoDecimals = (n: number) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6;

/** Valida un valor antes de guardarlo; la base tiene los mismos límites (M-006). */
function validate(key: SettingKey, value: number | null): void {
  const fail = (message: string): never => { throw new ValidationError(message, { clave: key }, 'invalid_setting'); };
  if (value === null) {
    if (!key.startsWith('sla_horas_')) fail('Este parámetro no admite un valor vacío');
    return;
  }
  if (!Number.isFinite(value) || !hasAtMostTwoDecimals(value)) fail('El valor debe ser un número con hasta dos decimales');
  if (PERCENT_KEYS.has(key) && (value < 0 || value > 100)) fail('El porcentaje debe estar entre 0 y 100');
  if (key === 'tolerancia_puntualidad_minutos' && (!Number.isInteger(value) || value < 0 || value > 1_440)) fail('Los minutos deben ser un entero entre 0 y 1440');
  if (key.startsWith('sla_horas_') && (value <= 0 || value > SLA_MAX_HOURS)) fail(`Las horas de SLA deben ser mayores que 0 y no pasar de ${SLA_MAX_HOURS}`);
}

function toSettings(rows: readonly StoredSetting[]): Settings {
  const v = (key: SettingKey) => rows.find((r) => r.key === key)?.value ?? null;
  const sla = (key: SettingKey) => { const x = v(key); return x === null ? {} : { [key.replace('sla_horas_', '')]: x }; };
  return {
    defaultCommission: v('comision_por_defecto') ?? 0, itbisRate: v('itbis') ?? 0,
    confirmedCancellationPenalty: v('penalidad_confirmada') ?? 0, enRouteCancellationPenalty: v('penalidad_en_camino') ?? 0,
    punctualityToleranceMinutes: v('tolerancia_puntualidad_minutos') ?? 0,
    slaHours: { ...sla('sla_horas_alta'), ...sla('sla_horas_media'), ...sla('sla_horas_baja') },
  };
}

function toView(rows: readonly StoredSetting[]): SettingsView {
  const s = toSettings(rows);
  const updated = rows.map((r) => r.updatedAt.getTime());
  return {
    ...s,
    slaHours: { alta: s.slaHours.alta ?? null, media: s.slaHours.media ?? null, baja: s.slaHours.baja ?? null },
    updatedAt: updated.length > 0 ? new Date(Math.max(...updated)) : null,
  };
}

/** Valores de un cambio de la API, en las claves de la base. */
function toKeyed(changes: SettingsChanges): Map<SettingKey, number | null> {
  const m = new Map<SettingKey, number | null>();
  const set = (key: SettingKey, value: number | null | undefined) => { if (value !== undefined) m.set(key, value); };
  set('comision_por_defecto', changes.defaultCommission);
  set('itbis', changes.itbisRate);
  set('penalidad_confirmada', changes.confirmedCancellationPenalty);
  set('penalidad_en_camino', changes.enRouteCancellationPenalty);
  set('tolerancia_puntualidad_minutos', changes.punctualityToleranceMinutes);
  set('sla_horas_alta', changes.slaHours?.alta);
  set('sla_horas_media', changes.slaHours?.media);
  set('sla_horas_baja', changes.slaHours?.baja);
  return m;
}

/**
 * Parámetros generales (CO-5, DC-9). Los casos de uso leen de aquí y no de la configuración: `current()` devuelve los
 * valores vigentes con una caché de 60 segundos que se invalida al editar (otra instancia de la API los ve en cuanto
 * vence la suya). Al iniciar, las claves que falten se siembran con el `.env`. Un cambio aplica solo a lo nuevo: lo
 * que ya se congeló en reservas y pagos no se toca. Cada cambio queda en la bitácora con el valor anterior y el nuevo.
 */
export function createSettingsService(deps: SettingsServiceDeps): SettingsService {
  const ttlMs = deps.ttlMs ?? 60_000;
  let cache: { at: number; rows: StoredSetting[] } | null = null;

  const seed: { key: SettingKey; value: number | null; description: string }[] = [
    { key: 'comision_por_defecto', value: deps.defaults.defaultCommission },
    { key: 'itbis', value: deps.defaults.itbisRate },
    { key: 'penalidad_confirmada', value: deps.defaults.confirmedCancellationPenalty },
    { key: 'penalidad_en_camino', value: deps.defaults.enRouteCancellationPenalty },
    { key: 'tolerancia_puntualidad_minutos', value: deps.defaults.punctualityToleranceMinutes },
    { key: 'sla_horas_alta', value: deps.defaults.slaHours.alta ?? null },
    { key: 'sla_horas_media', value: deps.defaults.slaHours.media ?? null },
    { key: 'sla_horas_baja', value: deps.defaults.slaHours.baja ?? null },
  ].map((d) => ({ ...d, description: DESCRIPTIONS[d.key as SettingKey] })) as { key: SettingKey; value: number | null; description: string }[];

  /** Las filas de la base; si falta alguna clave, se siembra con el `.env` (una sola vez) y se vuelve a leer. */
  async function load(): Promise<StoredSetting[]> {
    let rows = await deps.store.all();
    if (SETTING_KEYS.some((k) => !rows.some((r) => r.key === k))) {
      await deps.store.seedMissing(seed);
      rows = await deps.store.all();
    }
    return rows;
  }

  async function rows(): Promise<StoredSetting[]> {
    const now = deps.clock.now().getTime();
    if (cache && now - cache.at < ttlMs) return cache.rows;
    const fresh = await load();
    cache = { at: now, rows: fresh };
    return fresh;
  }

  return {
    async current() {
      return toSettings(await rows());
    },

    async view() {
      // El backoffice siempre ve lo guardado, no una caché.
      return toView(await load());
    },

    async update(actor, changes) {
      const requested = toKeyed(changes);
      for (const [key, value] of requested) validate(key, value);
      await load();
      await deps.unitOfWork.run(async (tx) => {
        const before = await deps.store.lockAll(tx);
        const changed = [...requested].filter(([key, value]) => before.find((r) => r.key === key)?.value !== value);
        if (changed.length === 0) return;
        await deps.store.update(changed.map(([key, value]) => ({ key, value })), actor.profileId, tx);
        for (const [key, value] of changed) {
          const old = before.find((r) => r.key === key)?.value ?? null;
          await deps.audit({
            actor, action: 'cambiar_parametro', entity: 'parametro', entityId: null,
            detail: { clave: key },
            previousValue: old === null ? null : String(old), newValue: value === null ? null : String(value),
          }, tx);
          if (key.startsWith('sla_horas_')) await deps.recalculateSla?.(key.replace('sla_horas_', '') as 'alta' | 'media' | 'baja', value, tx);
        }
      });
      cache = null;
      return toView(await load());
    },
  };
}
