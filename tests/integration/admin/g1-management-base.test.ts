import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAssertDeletable } from '../../../src/application/administration/deletion-guard.js';
import { DeletionHistoryPg } from '../../../src/infrastructure/repositories/administration/deletion-history.pg.js';
import { AuditLogQueriesPg } from '../../../src/infrastructure/repositories/audit/audit-log-queries.pg.js';
import { AuditLogPg } from '../../../src/infrastructure/repositories/audit/audit-log.pg.js';
import { Conflict } from '../../../src/shared/errors.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** BACKEND-3 G1 contra la base local: M-021, el motivo en la bitácora y la regla de borrado (§3.6). */
let run: TestRunContext;

beforeAll(async () => {
  run = await startTestRun();
}, 60_000);

afterAll(async () => {
  await run.finish();
}, 180_000);

describe('BACKEND-3 · G1 base común de la gestión', () => {
  it('PR-141-001 · PB-31 · la bitácora guarda el motivo junto al valor anterior y el nuevo, y GET /admin/bitacora lo devuelve; un motivo de menos de 5 caracteres no entra (M-021) [BACKEND-3 §3.4]', async () => {
    const admin = await run.factory.admin('operaciones');
    const entityId = crypto.randomUUID();
    await new AuditLogPg(run.pool).insert({
      adminId: admin.profileId, action: 'editar_sector', entity: 'sector', entityId,
      previousValue: JSON.stringify({ nombre: 'Naco ' }), newValue: JSON.stringify({ nombre: 'Naco' }), reason: 'Quitar el espacio sobrante',
    });
    const page = await new AuditLogQueriesPg(run.pool).list({ entity: 'sector', entityId }, { limit: 10, offset: 0 });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      action: 'editar_sector', previousValue: '{"nombre":"Naco "}', newValue: '{"nombre":"Naco"}', reason: 'Quitar el espacio sobrante',
    });

    await expect(run.pool.query(
      `insert into public.bitacora_auditoria (id_administrador, accion, entidad_afectada, motivo) values ($1, 'x', 'sector', 'abc')`, [admin.profileId],
    )).rejects.toThrow(/ck_bitacora_motivo/);
  });

  it('PR-141-002 · PB-31 · M-021: creado_por_administrador existe, nulo y con referencia al administrador, en las siete tablas [BACKEND-3 G1.1]', async () => {
    const r = await run.pool.query<{ table_name: string; is_nullable: string }>(
      `select c.table_name, c.is_nullable from information_schema.columns c
        where c.table_schema = 'public' and c.column_name = 'creado_por_administrador' order by 1`);
    expect(r.rows).toEqual(['empresa', 'incidencia', 'personal', 'reserva', 'responsable_empresa', 'ticket_soporte', 'usuario']
      .map((table_name) => ({ table_name, is_nullable: 'YES' })));
    const fk = await run.pool.query<{ n: number }>(
      `select count(*)::int as n from pg_constraint
        where contype = 'f' and confrelid = 'public.administrador'::regclass
          and conkey = array[(select attnum from pg_attribute where attrelid = conrelid and attname = 'creado_por_administrador')]::smallint[]`);
    expect(fk.rows[0]?.n).toBe(7);
  });

  it('PR-141-003 · PB-32 · regla de borrado: una empresa sin cupos, reservas ni verificaciones se puede borrar; con cupo → 409 has_history (suspender); con reserva, también la reserva en las dependencias [BACKEND-3 §3.6]', async () => {
    const assertDeletable = createAssertDeletable({ history: new DeletionHistoryPg(run.pool) });
    const company = await run.factory.certifiedCompany();
    await expect(assertDeletable('empresa', company.companyId)).resolves.toBeUndefined();

    await run.factory.slot(company);
    const withSlot = await assertDeletable('empresa', company.companyId).catch((e: unknown) => e);
    expect(withSlot).toBeInstanceOf(Conflict);
    expect(withSlot).toMatchObject({ httpStatus: 409, code: 'has_history', details: { dependencias: ['cupo'], alternativa: 'suspender' } });

    const booking = await run.factory.booking('completada');
    const withBooking = await assertDeletable('empresa', booking.companyId).catch((e: unknown) => e);
    expect(withBooking).toMatchObject({ code: 'has_history', details: { dependencias: ['reserva', 'cupo'], alternativa: 'suspender' } });
  });
});
