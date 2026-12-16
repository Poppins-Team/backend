import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createAssertDeletable } from '../../../src/application/administration/deletion-guard.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { DeletionHistoryPg } from '../../../src/infrastructure/repositories/administration/deletion-history.pg.js';
import { nullLogger } from '../../../src/shared/log.js';
import { BUSINESS_TIME_ZONE } from '../../../src/shared/time-zone.js';
import type { TestAdmin } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** BACKEND-3 G8 contra la base local: ajustes de dinero y su paso por la liquidación (PB-49). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  await container?.close();
  await run.finish();
}, 180_000);

const api = (path: string) => `/api/v1${path}`;
const bearer = async (a: TestAdmin) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });

interface AdjustmentRow { estado_liquidacion: string; fecha_liquidacion: Date | null; anulado: boolean; motivo: string; id_administrador: string; monto: string }
const adjustmentRow = async (id: string) => (await run.pool.query<AdjustmentRow>(
  'select estado_liquidacion, fecha_liquidacion, anulado, motivo, id_administrador, monto from public.ajuste_financiero where id_ajuste = $1', [id])).rows[0]!;
const auditOf = async (id: string) => (await run.pool.query<{ accion: string; motivo: string | null; valor_anterior: string | null; valor_nuevo: string | null }>(
  `select accion, motivo, valor_anterior, valor_nuevo from public.bitacora_auditoria
    where entidad_afectada = 'ajuste_financiero' and id_entidad_afectada = $1 order by fecha_creacion`, [id])).rows;
const netOf = async (paymentId: string) =>
  Math.round(Number((await run.pool.query<{ monto_neto: string }>('select monto_neto from public.pago where id_pago = $1', [paymentId])).rows[0]!.monto_neto) * 100);

describe('BACKEND-3 · G8 ajustes de dinero', () => {
  it('PR-148-001 · PB-49 · cargo y abono entran en la siguiente liquidación de la empresa; el anulado no; uno liquidado no se anula; la conciliación y el reporte los muestran aparte [BACKEND-3 G8]', async () => {
    const financeAccount = await run.factory.admin('finanzas');
    const finance = await bearer(financeAccount);
    const company = await run.factory.certifiedCompany();
    const first = await run.factory.booking('completada', { company });
    const second = await run.factory.booking('completada', { company });
    const foreign = await run.factory.booking('completada');

    const create = async (body: Record<string, unknown>) => {
      const res = await request(app).post(api('/admin/ajustes')).set(finance).send(body);
      if (res.status === 201) run.registry.addRow('public.ajuste_financiero', res.body.idAjuste);
      return res;
    };

    // Cargo ligado a una reserva de la empresa: nace por liquidar, con el motivo del administrador.
    const charge = await create({ idEmpresa: company.companyId, idReserva: first.bookingId, tipo: 'cargo', montoCentavos: 5_000, motivo: 'Daño reportado por el hogar' });
    expect(charge.status).toBe(201);
    expect(charge.body).toMatchObject({
      idEmpresa: company.companyId, idReserva: first.bookingId, codigoReserva: first.code, tipo: 'cargo', montoCentavos: 5_000,
      motivo: 'Daño reportado por el hogar', idAdministrador: financeAccount.profileId, estadoLiquidacion: 'por_liquidar', fechaLiquidacion: null, anulado: false,
    });
    expect(await auditOf(charge.body.idAjuste)).toEqual([expect.objectContaining({ accion: 'crear_ajuste', motivo: 'Daño reportado por el hogar', valor_anterior: null })]);
    expect(JSON.parse((await auditOf(charge.body.idAjuste))[0]!.valor_nuevo!)).toMatchObject({ tipo: 'cargo', montoCentavos: 5_000 });

    const credit = await create({ idEmpresa: company.companyId, tipo: 'abono', montoCentavos: 2_000, motivo: 'Bono por servicio extra' });
    expect(credit.status).toBe(201);
    expect(credit.body).toMatchObject({ idReserva: null, codigoReserva: null, tipo: 'abono' });

    // Uno anulado antes de liquidar no entra; anularlo dos veces es 409.
    const mistake = await create({ idEmpresa: company.companyId, tipo: 'abono', montoCentavos: 1_000, motivo: 'Creado por error' });
    const voided = await request(app).post(api(`/admin/ajustes/${mistake.body.idAjuste}/anular`)).set(finance).send({ motivo: 'Se creó por error' });
    expect(voided.status).toBe(200);
    expect(voided.body).toMatchObject({ anulado: true, estadoLiquidacion: 'por_liquidar' });
    expect((await auditOf(mistake.body.idAjuste)).map((a) => [a.accion, a.motivo])).toEqual([['crear_ajuste', 'Creado por error'], ['anular_ajuste', 'Se creó por error']]);
    const again = await request(app).post(api(`/admin/ajustes/${mistake.body.idAjuste}/anular`)).set(finance).send({ motivo: 'Otra vez' });
    expect([again.status, again.body.error.codigo]).toEqual([409, 'adjustment_voided']);

    // Validaciones: reserva de otra empresa, empresa o ajuste inexistentes, sin motivo.
    const mismatch = await create({ idEmpresa: company.companyId, idReserva: foreign.bookingId, tipo: 'cargo', montoCentavos: 100, motivo: 'Reserva equivocada' });
    expect([mismatch.status, mismatch.body.error.codigo]).toEqual([400, 'booking_company_mismatch']);
    const missing = '00000000-0000-4000-8000-000000000000';
    const noCompany = await create({ idEmpresa: missing, tipo: 'cargo', montoCentavos: 100, motivo: 'Empresa inexistente' });
    expect([noCompany.status, noCompany.body.error.codigo]).toEqual([404, 'company_not_found']);
    expect((await request(app).post(api(`/admin/ajustes/${missing}/anular`)).set(finance).send({ motivo: 'No existe' })).status).toBe(404);
    expect((await create({ idEmpresa: company.companyId, tipo: 'cargo', montoCentavos: 100 })).status).toBe(400);

    // La lista filtra por empresa: los tres, más recientes primero.
    const list = await request(app).get(api('/admin/ajustes')).set(finance).query({ idEmpresa: company.companyId });
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(3);
    expect(list.body.elementos.map((a: { idAjuste: string }) => a.idAjuste)).toEqual([mistake.body.idAjuste, credit.body.idAjuste, charge.body.idAjuste]);
    const pending = await request(app).get(api('/admin/ajustes')).set(finance).query({ idEmpresa: company.companyId, anulado: 'false', estadoLiquidacion: 'por_liquidar' });
    expect(pending.body.total).toBe(2);

    // La conciliación del día muestra los ajustes aparte.
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIME_ZONE }).format(new Date());
    const reconciliation = await request(app).get(api('/admin/pagos/conciliacion')).set(finance).query({ fecha: today });
    expect(reconciliation.status).toBe(200);
    const shown = (reconciliation.body.ajustes as { idAjuste: string }[]).map((a) => a.idAjuste);
    expect(shown).toEqual(expect.arrayContaining([charge.body.idAjuste, credit.body.idAjuste, mistake.body.idAjuste]));

    // El reporte de ingresos los trae aparte (el anulado no cuenta).
    const report = await request(app).get(api('/admin/reportes/ingresos')).set(finance).query({ desde: new Date(Date.now() - 3_600_000).toISOString() });
    expect(report.status).toBe(200);
    expect(report.body.ajustes.cargos.montoCentavos).toBeGreaterThanOrEqual(5_000);
    expect(report.body.ajustes.abonos.montoCentavos).toBeGreaterThanOrEqual(2_000);

    // La siguiente liquidación de la empresa incluye el cargo y el abono; el total es neto − cargos + abonos.
    const net = await netOf(first.paymentId!);
    const settled = await request(app).post(api('/admin/liquidaciones')).set(finance).send({ idsPago: [first.paymentId] });
    expect(settled.status).toBe(200);
    expect(settled.body.liquidados).toBe(1);
    expect((settled.body.ajustes as { idAjuste: string; estadoLiquidacion: string }[]).map((a) => [a.idAjuste, a.estadoLiquidacion]))
      .toEqual([[charge.body.idAjuste, 'liquidada'], [credit.body.idAjuste, 'liquidada']]);
    expect(settled.body.empresas).toEqual([{
      idEmpresa: company.companyId, pagos: 1, netoPagosCentavos: net, cargosCentavos: 5_000, abonosCentavos: 2_000, totalCentavos: net - 5_000 + 2_000,
    }]);
    for (const id of [charge.body.idAjuste, credit.body.idAjuste]) {
      const row = await adjustmentRow(id);
      expect(row.estado_liquidacion).toBe('liquidada');
      expect(row.fecha_liquidacion).not.toBeNull();
      expect((await auditOf(id)).map((a) => a.accion)).toEqual(['crear_ajuste', 'liquidar_ajuste']);
    }
    expect(await adjustmentRow(mistake.body.idAjuste)).toMatchObject({ estado_liquidacion: 'por_liquidar', anulado: true });

    // Uno liquidado no se anula (y la base lo impide también).
    const late = await request(app).post(api(`/admin/ajustes/${charge.body.idAjuste}/anular`)).set(finance).send({ motivo: 'Ya no aplica' });
    expect([late.status, late.body.error.codigo]).toEqual([409, 'adjustment_settled']);
    await expect(run.pool.query('update public.ajuste_financiero set anulado = true where id_ajuste = $1', [charge.body.idAjuste]))
      .rejects.toMatchObject({ code: '23514' });

    // La liquidación siguiente ya no los trae.
    const next = await request(app).post(api('/admin/liquidaciones')).set(finance).send({ idsPago: [second.paymentId] });
    expect(next.status).toBe(200);
    expect(next.body).toMatchObject({ liquidados: 1, ajustes: [] });
  }, 240_000);

  it('PR-148-002 · G9 · consulta 11: idsEmpresa liquida los ajustes de una empresa sin pagos; un total negativo se devuelve tal cual; sin idsPago ni idsEmpresa → 400; empresa inexistente → 404 [BACKEND-3 G9]', async () => {
    const finance = await bearer(await run.factory.admin('finanzas'));
    const company = await run.factory.certifiedCompany();
    const created = await request(app).post(api('/admin/ajustes')).set(finance)
      .send({ idEmpresa: company.companyId, tipo: 'cargo', montoCentavos: 3_000, motivo: 'Multa por cancelación tardía' });
    expect(created.status).toBe(201);
    run.registry.addRow('public.ajuste_financiero', created.body.idAjuste);

    const settled = await request(app).post(api('/admin/liquidaciones')).set(finance).send({ idsEmpresa: [company.companyId] });
    expect(settled.status).toBe(200);
    expect(settled.body.liquidados).toBe(0);
    expect(settled.body.ajustes.map((a: { idAjuste: string }) => a.idAjuste)).toEqual([created.body.idAjuste]);
    expect(settled.body.empresas).toEqual([{
      idEmpresa: company.companyId, pagos: 0, netoPagosCentavos: 0, cargosCentavos: 3_000, abonosCentavos: 0, totalCentavos: -3_000,
    }]);
    expect((await adjustmentRow(created.body.idAjuste)).estado_liquidacion).toBe('liquidada');

    expect((await request(app).post(api('/admin/liquidaciones')).set(finance).send({})).status).toBe(400);
    const missing = await request(app).post(api('/admin/liquidaciones')).set(finance).send({ idsEmpresa: ['00000000-0000-4000-8000-000000000000'] });
    expect([missing.status, missing.body.error.codigo]).toEqual([404, 'company_not_found']);
  }, 120_000);

  it('PR-148-003 · PB-49 · una empresa con ajustes no se borra: has_history con ajuste_financiero [BACKEND-3 §3.6, G8]', async () => {
    const company = await run.factory.certifiedCompany();
    const superadmin = await bearer(await run.factory.admin('superadmin'));
    const created = await request(app).post(api('/admin/ajustes')).set(superadmin)
      .send({ idEmpresa: company.companyId, tipo: 'abono', montoCentavos: 500, motivo: 'Abono de prueba' });
    expect(created.status).toBe(201);
    run.registry.addRow('public.ajuste_financiero', created.body.idAjuste);
    const assertDeletable = createAssertDeletable({ history: new DeletionHistoryPg(run.pool) });
    await expect(assertDeletable('empresa', company.companyId)).rejects
      .toMatchObject({ httpStatus: 409, code: 'has_history', details: { dependencias: ['ajuste_financiero'], alternativa: 'suspender' } });
  }, 120_000);
});
