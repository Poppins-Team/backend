import { beforeEach, describe, expect, it } from 'vitest';
import type { AuditEvent } from '../../../src/application/audit/contract.js';
import { createCatalogAdminService } from '../../../src/application/catalog/catalog-admin.js';
import { createReportsService } from '../../../src/application/reports/admin-reports.js';
import type { CategoryRecord } from '../../../src/domain/catalog/repositories/catalog-admin.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import { csvCell, toCsv } from '../../../src/shared/csv.js';
import { Conflict } from '../../../src/shared/errors.js';
import { FakeClock } from '../../support/doubles/fake-clock.js';

/** Reportes, CSV seguro y catálogo (CP6.5) con dobles en memoria. */
const admin: ActorContext = { authId: 'a-1', role: 'administrador', profileId: 'adm-1', aal: 'aal2', accountStatus: 'active', level: 'operaciones' };
const NOW = new Date('2026-11-23T12:00:00Z');
let ranges: { from: Date; to: Date }[];

function reports() {
  return createReportsService({
    queries: {
      income: async (from, to) => {
        ranges.push({ from, to });
        return {
          byCategory: [{ key: '=HYPERLINK("http://x")', payments: 2, grossCents: 300_000, refundedCents: 0, commissionCents: 45_000, netCents: 255_000 }],
          byMethod: [{ key: 'tarjeta_credito', payments: 2, grossCents: 300_000, refundedCents: 0, commissionCents: 45_000, netCents: 255_000 }],
          totals: { payments: 2, grossCents: 300_000, refundedCents: 0, commissionCents: 45_000, netCents: 255_000 },
          adjustments: { charges: { count: 1, amountCents: 5_000 }, credits: { count: 0, amountCents: 0 } },
        };
      },
      bookingsByState: async () => [{ key: 'completada', count: 3 }],
      ratingTrend: async () => [{ period: '2026-11', reviews: 2, average: 4.5 }],
      companiesByState: async () => [{ key: 'certificada', count: 1 }],
    },
    clock: new FakeClock(NOW),
    timeZone: 'America/Santo_Domingo',
  });
}

beforeEach(() => { ranges = []; });

describe('reportes y CSV', () => {
  it('PR-65-001 · una celda CSV va entre comillas, duplica las comillas internas y neutraliza fórmulas (= + - @, tabulador) [CP6.5, OWASP]', () => {
    expect(csvCell('=1+1')).toBe(`"'=1+1"`);
    expect(csvCell('+57')).toBe(`"'+57"`);
    expect(csvCell('-2')).toBe(`"'-2"`);
    expect(csvCell('@SUM(A1)')).toBe(`"'@SUM(A1)"`);
    expect(csvCell('\tx')).toBe(`"'\tx"`);
    expect(csvCell('dice "hola", ñandú\nsegunda línea')).toBe('"dice ""hola"", ñandú\nsegunda línea"');
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
    expect(toCsv([['a', 1], ['b', null]])).toBe('"a",1\r\n"b",\r\n');
  });

  it('PR-65-002 · el reporte usa por defecto los últimos 30 días; un rango invertido o de más de 366 días es 400 [CP6.5, P6]', async () => {
    const r = await reports().report(admin, 'ingresos', {});
    expect(ranges[0]).toEqual({ from: new Date(NOW.getTime() - 30 * 86_400_000), to: NOW });
    expect(r).toMatchObject({ type: 'ingresos', income: { totals: { grossCents: 300_000 } } });
    await expect(reports().report(admin, 'reservas', { from: NOW, to: new Date(NOW.getTime() - 1) })).rejects.toMatchObject({ httpStatus: 400, code: 'invalid_range' });
    await expect(reports().report(admin, 'reservas', { from: new Date(NOW.getTime() - 367 * 86_400_000), to: NOW })).rejects.toMatchObject({ httpStatus: 400 });
  });

  it('PR-65-003 · el CSV de ingresos trae categoría, método y total, con la categoría peligrosa escapada; los demás tipos también salen en CSV [CP6.5]', async () => {
    const csv = await reports().csv(admin, 'ingresos', {});
    expect(csv).toContain('"categoria","\'=HYPERLINK(""http://x"")",2,300000,0,45000,255000');
    expect(csv).toContain('"metodo_pago","tarjeta_credito",2,300000');
    expect(csv).toContain('"total","",2,300000,0,45000,255000');
    // BACKEND-3 G8: los ajustes van aparte, con sus columnas.
    expect(csv).toContain('"grupo","clave","cantidad","monto_centavos"\r\n"ajuste","cargo",1,5000\r\n"ajuste","abono",0,0');
    expect(await reports().csv(admin, 'calificaciones', {})).toContain('"2026-11",2,4.5');
    expect(await reports().csv(admin, 'empresas', {})).toContain('"certificada",1');
  });
});

describe('catálogo general', () => {
  let categories: Map<string, CategoryRecord>;
  let inUse: Set<string>;
  let audits: AuditEvent[];

  function catalog() {
    return createCatalogAdminService({
      catalog: {
        listCategories: async () => [...categories.values()],
        getCategory: async (id) => { const c = categories.get(id); return c ? { ...c } : null; },
        createCategory: async (input) => {
          if ([...categories.values()].some((c) => c.name === input.name)) throw new Conflict('Ya existe una categoría con ese nombre', 'category_name_taken');
          const id = `c-${categories.size + 1}`;
          categories.set(id, { categoryId: id, name: input.name, description: input.description ?? null, referencePriceCents: input.referencePriceCents ?? null, referenceDurationMinutes: input.referenceDurationMinutes ?? null, code: input.code ?? 'c', active: input.active ?? true, order: input.order ?? 0, createdAt: new Date() });
          return id;
        },
        updateCategory: async (id, changes) => {
          const c = categories.get(id);
          if (!c) return false;
          if (changes.name !== undefined) c.name = changes.name;
          if (changes.active !== undefined) c.active = changes.active;
          return true;
        },
        deleteCategory: async (id) => {
          if (!categories.has(id)) return 'not_found';
          if (inUse.has(id)) return 'in_use';
          categories.delete(id);
          return 'deleted';
        },
        listAddons: async () => [],
        getAddon: async () => null,
        createAddon: async () => 'a-1',
        updateAddon: async () => false,
        deleteAddon: async () => 'not_found',
      },
      audit: async (e) => { audits.push(e); },
      unitOfWork: { run: (work) => work({ type: 'transaction' } as never) },
    });
  }

  beforeEach(() => {
    categories = new Map();
    inUse = new Set();
    audits = [];
  });

  it('PR-65-004 · crear, editar y borrar una categoría deja la bitácora; una en uso no se borra (409) y un nombre repetido es 409 [CP6.5, S15]', async () => {
    const created = await catalog().createCategory(admin, { name: 'Profunda', code: 'profunda', referenceDurationMinutes: 240 });
    expect(created).toMatchObject({ name: 'Profunda', referenceDurationMinutes: 240 });
    await expect(catalog().createCategory(admin, { name: 'Profunda', code: 'otra' })).rejects.toMatchObject({ httpStatus: 409, code: 'category_name_taken' });
    expect((await catalog().updateCategory(admin, created.categoryId, { name: 'Muy profunda' })).name).toBe('Muy profunda');
    inUse.add(created.categoryId);
    await expect(catalog().deleteCategory(admin, created.categoryId)).rejects.toMatchObject({ httpStatus: 409, code: 'in_use' });
    inUse.clear();
    await catalog().deleteCategory(admin, created.categoryId);
    await expect(catalog().deleteCategory(admin, created.categoryId)).rejects.toMatchObject({ httpStatus: 404 });
    expect(audits.map((a) => a.action)).toEqual(['crear_categoria', 'editar_categoria', 'eliminar_categoria']);
  });

  it('PR-132-007 · PB-04 · activar y desactivar una categoría tiene su propia acción en la bitácora, con el valor anterior y el nuevo [DEC-17, DB-013]', async () => {
    const created = await catalog().createCategory(admin, { name: 'Mudanza', code: 'mudanza' });
    audits.length = 0;
    await catalog().updateCategory(admin, created.categoryId, { active: false });
    await catalog().updateCategory(admin, created.categoryId, { active: true });
    expect(audits.map((a) => a.action)).toEqual(['desactivar_categoria', 'activar_categoria']);
    expect(JSON.parse(audits[0]!.previousValue!)).toEqual({ activa: true });
    expect(JSON.parse(audits[0]!.newValue!)).toEqual({ activa: false });
  });
});
