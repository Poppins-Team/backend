import { beforeEach, describe, expect, it } from 'vitest';
import type { AuditEvent } from '../../../src/application/audit/contract.js';
import { createSettingsService } from '../../../src/application/administration/settings.js';
import { SETTING_KEYS, type SettingKey, type SettingsStore, type StoredSetting } from '../../../src/domain/administration/repositories/settings.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import { FakeClock } from '../../support/doubles/fake-clock.js';
import { TEST_SETTINGS } from '../../support/settings.js';

/** CO-5: parámetros generales con un almacén en memoria. */
const superadmin: ActorContext = { authId: 'a', role: 'administrador', profileId: 'adm-1', aal: 'aal2', accountStatus: 'active', level: 'superadmin' };
const env = { ...TEST_SETTINGS, itbisRate: 18, slaHours: { baja: 72 } };

let rows: Map<SettingKey, StoredSetting>;
let calls: { all: number; seed: number; update: number };
let audits: AuditEvent[];
const clock = new FakeClock(new Date('2026-11-28T12:00:00Z'));

const store: SettingsStore = {
  all: async () => { calls.all++; return [...rows.values()]; },
  lockAll: async () => [...rows.values()],
  seedMissing: async (defaults) => {
    calls.seed++;
    for (const d of defaults) if (!rows.has(d.key)) rows.set(d.key, { key: d.key, value: d.value, description: d.description, updatedAt: clock.now(), adminId: null });
  },
  update: async (changes, adminId) => {
    calls.update++;
    for (const c of changes) rows.set(c.key, { ...rows.get(c.key)!, value: c.value, updatedAt: clock.now(), adminId });
  },
};

const service = () => createSettingsService({
  store, defaults: env, unitOfWork: { run: (work) => work({ type: 'transaction' } as never) }, audit: async (e) => { audits.push(e); }, clock,
});

beforeEach(() => {
  rows = new Map();
  calls = { all: 0, seed: 0, update: 0 };
  audits = [];
});

describe('parámetros generales', () => {
  it('PR-105-001 · con la tabla vacía se siembra una sola vez con los valores del .env y la API arranca con ellos; una clave ya guardada no se pisa [DC-9]', async () => {
    const s = service();
    expect(await s.current()).toEqual({
      defaultCommission: 15, itbisRate: 18, confirmedCancellationPenalty: 15, enRouteCancellationPenalty: 30,
      punctualityToleranceMinutes: 15, slaHours: { baja: 72 },
    });
    expect([...rows.keys()].sort()).toEqual([...SETTING_KEYS].sort());
    expect(calls.seed).toBe(1);
    // Otro arranque con otro .env: lo guardado manda.
    const other = createSettingsService({ store, defaults: { ...env, itbisRate: 0 }, unitOfWork: { run: (w) => w({ type: 'transaction' } as never) }, audit: async () => undefined, clock });
    expect((await other.current()).itbisRate).toBe(18);
    expect(calls.seed).toBe(1);
  });

  it('PR-105-002 · la caché dura 60 segundos y se invalida al editar [DC-9]', async () => {
    const s = service();
    await s.current();
    const reads = calls.all;
    await s.current();
    expect(calls.all).toBe(reads);
    clock.advance(59_000);
    await s.current();
    expect(calls.all).toBe(reads);
    clock.advance(2_000);
    await s.current();
    expect(calls.all).toBe(reads + 1);

    await s.update(superadmin, { itbisRate: 16 });
    expect((await s.current()).itbisRate).toBe(16);
  });

  it('PR-105-003 · editar guarda quién y cuándo, registra en la bitácora el valor anterior y el nuevo de cada cambio y no escribe si nada cambió [DC-9, S15]', async () => {
    const s = service();
    const view = await s.update(superadmin, { itbisRate: 16, slaHours: { alta: 24, baja: null } });
    expect(view).toMatchObject({ itbisRate: 16, slaHours: { alta: 24, media: null, baja: null } });
    expect(rows.get('itbis')).toMatchObject({ value: 16, adminId: 'adm-1' });
    expect(audits.map((a) => [a.action, a.entity, a.detail, a.previousValue, a.newValue])).toEqual([
      ['cambiar_parametro', 'parametro', { clave: 'itbis' }, '18', '16'],
      ['cambiar_parametro', 'parametro', { clave: 'sla_horas_alta' }, null, '24'],
      ['cambiar_parametro', 'parametro', { clave: 'sla_horas_baja' }, '72', null],
    ]);
    const updates = calls.update;
    await s.update(superadmin, { itbisRate: 16 });
    expect(calls.update).toBe(updates);
    expect(audits).toHaveLength(3);
  });

  it('PR-105-004 · valores fuera de rango (porcentaje > 100 o negativo, minutos no enteros, SLA ≤ 0, vacío donde no se admite) → 400 y no se guarda nada [S5, DC-9]', async () => {
    const s = service();
    const bad = [
      { itbisRate: 101 }, { defaultCommission: -1 }, { confirmedCancellationPenalty: 15.555 }, { punctualityToleranceMinutes: 10.5 },
      { punctualityToleranceMinutes: 2_000 }, { slaHours: { alta: 0 } }, { slaHours: { media: -5 } }, { slaHours: { baja: 9_000 } },
      { itbisRate: Number.NaN },
    ];
    for (const changes of bad) {
      await expect(s.update(superadmin, changes)).rejects.toMatchObject({ httpStatus: 400, code: 'invalid_setting' });
    }
    await expect(s.update(superadmin, { itbisRate: null as unknown as number })).rejects.toMatchObject({ httpStatus: 400, code: 'invalid_setting' });
    expect(calls.update).toBe(0);
    expect(audits).toEqual([]);
  });
});
