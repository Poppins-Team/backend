import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { FieldCipher } from '../../../src/infrastructure/db/field-cipher.js';
import { LAST_DIGITS_CONTEXT, TOKEN_CONTEXT } from '../../../src/infrastructure/repositories/payments/payment-methods.pg.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestHousehold } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** CO-3 (OC-1): destacadas e historial de pagos del hogar contra Supabase real. */
let run: TestRunContext;
let container: Container;
let app: Express;
let cipher: FieldCipher;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
  cipher = new FieldCipher(run.config.encryptionKey);
}, 60_000);

afterAll(async () => {
  await container?.close();
  await run.finish();
}, 180_000);

const auth = async (h: TestHousehold) => ({ Authorization: `Bearer ${(await run.factory.session(h)).accessToken}` });

describe('destacadas e historial de pagos del hogar', () => {
  it('PR-103-002 · destacadas: una empresa certificada con servicios aparece con su precio desde; una suspendida o sin servicios no; nunca más de 6 [DC-15, §7.2]', async () => {
    const category = await run.factory.category();
    const featured = await run.factory.certifiedCompany();
    await run.factory.offerService(featured, category, 180_000);
    await run.factory.offerService(featured, await run.factory.category(), 120_000);
    const suspended = await run.factory.certifiedCompany();
    await run.factory.offerService(suspended, category, 90_000);
    await run.factory.setCompanyStatus(suspended, 'suspendida');
    const withoutServices = await run.factory.certifiedCompany();
    // Calificación máxima para que las de esta prueba encabecen la lista.
    await run.pool.query('update public.empresa set calificacion_promedio = 5, total_resenas = 100000 where id_empresa = any($1::uuid[])',
      [[featured.companyId, suspended.companyId, withoutServices.companyId]]);

    const household = await run.factory.household();
    const res = await request(app).get('/api/v1/hogar/empresas/destacadas').set(await auth(household));
    expect(res.status).toBe(200);
    const ids = res.body.elementos.map((e: { idEmpresa: string }) => e.idEmpresa);
    expect(ids.length).toBeLessThanOrEqual(6);
    expect(ids).toContain(featured.companyId);
    expect(ids).not.toContain(suspended.companyId);
    expect(ids).not.toContain(withoutServices.companyId);
    expect(res.body.elementos.find((e: { idEmpresa: string }) => e.idEmpresa === featured.companyId))
      .toMatchObject({ precioDesdeCentavos: 120_000, calificacion: 5, totalResenas: 100000 });
    // Las de mayor calificación y reseñas van primero.
    const ratings = res.body.elementos.map((e: { calificacion: number; totalResenas: number }) => [e.calificacion, e.totalResenas]);
    expect(ratings).toEqual([...ratings].sort((a, b) => b[0] - a[0] || b[1] - a[1]));
    expect((await request(app).get('/api/v1/hogar/empresas/destacadas')).status).toBe(401);
  }, 180_000);

  it('PR-103-003 · historial: el hogar ve solo sus pagos, paginados y sin el token de la pasarela; con el método guardado muestra los últimos 4 dígitos; otro hogar no ve nada [CO-3, RS-07, RS-15, S3, P6]', async () => {
    const mine = await run.factory.household();
    const other = await run.factory.household();
    const first = await run.factory.booking('confirmada', { household: mine, priceCents: 100_000 });
    const second = await run.factory.booking('completada', { household: mine, priceCents: 200_000 });
    await run.factory.booking('confirmada', { household: other, priceCents: 300_000 });

    const methodId = (await run.pool.query<{ id: string }>(
      `insert into public.metodo_pago (id_usuario, metodo_pago_tipo, ultimos_digitos, vencimiento, token_pasarela, es_predeterminado, marca)
       values ($1, 'tarjeta_credito', $2, '12/30', $3, true, 'visa') returning id_metodo_pago as id`,
      [mine.profileId, cipher.encrypt('4242', LAST_DIGITS_CONTEXT), cipher.encrypt('tok_CANARIO-secreto', TOKEN_CONTEXT)])).rows[0]!.id;
    run.registry.addRow('public.metodo_pago', methodId);
    await run.pool.query('update public.pago set id_metodo_pago = $1 where id_pago = $2', [methodId, first.paymentId]);

    const h = await auth(mine);
    const res = await request(app).get('/api/v1/hogar/pagos').set(h);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
    const rows: { idPago: string; ultimosDigitos: string | null; montoCobradoCentavos: number; estado: string; codigoReserva: string }[] = res.body.elementos;
    expect(rows.map((r) => r.idPago).sort()).toEqual([first.paymentId, second.paymentId].sort());
    expect(rows.find((r) => r.idPago === first.paymentId)).toMatchObject({
      ultimosDigitos: '4242', marca: 'visa', montoCobradoCentavos: 100_000, estado: 'aprobado', codigoReserva: first.code, metodoPago: 'tarjeta_credito',
    });
    expect(rows.find((r) => r.idPago === second.paymentId)).toMatchObject({ ultimosDigitos: null, marca: null, montoCobradoCentavos: 200_000 });
    expect(JSON.stringify(res.body)).not.toMatch(/token|CANARIO|pasarela/i);

    const page = await request(app).get('/api/v1/hogar/pagos').query({ limite: 1, pagina: 2 }).set(h);
    expect(page.body).toMatchObject({ total: 2, pagina: 2, limite: 1 });
    expect(page.body.elementos).toHaveLength(1);
    expect((await request(app).get('/api/v1/hogar/pagos').query({ limite: 51 }).set(h)).status).toBe(400);

    const theirs = await request(app).get('/api/v1/hogar/pagos').set(await auth(other));
    expect(theirs.body.total).toBe(1);
    expect(theirs.body.elementos.map((r: { idPago: string }) => r.idPago)).not.toContain(first.paymentId);
    const empty = await request(app).get('/api/v1/hogar/pagos').set(await auth(await run.factory.household()));
    expect(empty.body).toMatchObject({ elementos: [], total: 0 });
  }, 180_000);
});
