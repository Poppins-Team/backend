import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { FieldCipher } from '../../../src/infrastructure/db/field-cipher.js';
import { DOCUMENT_PATH_CONTEXT } from '../../../src/infrastructure/repositories/administration/company-verifications.pg.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestCompany } from '../../support/factories.js';
import { minimalPdf, pngImage } from '../../support/files.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** Empresa: perfil, cobertura, servicios y verificación de punta a punta (CP4.1, "Completo cuando"). */
let run: TestRunContext;
let container: Container;
let app: Express;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
}, 60_000);

afterAll(async () => {
  // Lo que crea la API y la fábrica no conoce: zonas, verificaciones (sus documentos se borran en cascada), eventos y archivos.
  const companies = run.registry.rows('public.empresa');
  const ids = async (sql: string) => (await run.pool.query<{ id: string }>(sql, [companies])).rows.map((r) => r.id);
  for (const id of await ids('select id_zona_empresa as id from public.zona_empresa where id_empresa = any($1::uuid[])')) run.registry.addRow('public.zona_empresa', id);
  for (const id of await ids('select id_verificacion_empresa as id from public.verificacion_empresa where id_empresa = any($1::uuid[])')) run.registry.addRow('public.verificacion_empresa', id);
  for (const id of await ids('select id from interno.outbox where id_agregado = any($1::uuid[])')) run.registry.addRow('interno.outbox', id);
  const cipher = new FieldCipher(run.config.encryptionKey);
  const docs = await run.pool.query<{ archivo_url: string }>(
    `select d.archivo_url from public.documento_verificacion_empresa d join public.verificacion_empresa v using (id_verificacion_empresa)
      where v.id_empresa = any($1::uuid[])`, [companies]);
  for (const d of docs.rows) run.registry.addFile('documentos-verificacion', cipher.decrypt(d.archivo_url, DOCUMENT_PATH_CONTEXT));
  for (const r of (await run.pool.query<{ logo_url: string }>('select logo_url from public.empresa where id_empresa = any($1::uuid[]) and logo_url is not null', [companies])).rows) {
    run.registry.addFile('perfiles', r.logo_url);
  }
  await container?.close();
  await run.finish();
}, 180_000);

const auth = async (c: TestCompany) => ({ Authorization: `Bearer ${(await run.factory.session(c.manager)).accessToken}` });
const api = (path: string) => `/api/v1${path}`;

describe('empresa: perfil, cobertura, servicios y verificación contra Supabase real', () => {
  it('PR-41-010 · D-30: con la empresa pendiente el responsable lee su perfil y su verificación y reenvía documentos, pero no edita ni gestiona zonas (403 empresa_no_certificada); suspendida solo lee [D-30, S2]', async () => {
    const company = await run.factory.certifiedCompany();
    await run.factory.setCompanyStatus(company, 'pendiente');
    const h = await auth(company);
    expect((await request(app).get(api('/empresa/perfil')).set(h)).body).toMatchObject({ idEmpresa: company.companyId, estado: 'pendiente' });
    expect((await request(app).get(api('/empresa/verificacion')).set(h)).status).toBe(200);
    const patch = await request(app).patch(api('/empresa/perfil')).set(h).send({ nombreComercial: 'No debe cambiar' });
    expect(patch.status).toBe(403);
    expect(patch.body.error.codigo).toBe('company_not_certified');
    expect((await request(app).get(api('/empresa/zonas')).set(h)).status).toBe(403);

    const resubmit = await request(app).post(api('/empresa/verificacion/documentos')).set(h)
      .attach('rnc', minimalPdf(), 'rnc.pdf').attach('poliza', await pngImage(), 'poliza.png').attach('representante_legal', minimalPdf(), 'rep.pdf');
    expect(resubmit.status).toBe(201);
    expect(resubmit.body.historial[0]).toMatchObject({ estado: 'pendiente', documentos: ['poliza', 'representante_legal', 'rnc'] });
    expect(JSON.stringify(resubmit.body)).not.toContain('empresas/'); // nunca las rutas de los documentos (RS-15)
    const events = await run.pool.query("select count(*)::int as n from interno.outbox where id_agregado = $1 and tipo_evento = 'verificacion_pendiente'", [company.companyId]);
    expect(events.rows[0]).toEqual({ n: 1 });

    await run.factory.setCompanyStatus(company, 'suspendida');
    expect((await request(app).get(api('/empresa/perfil')).set(h)).status).toBe(200);
    const blocked = await request(app).post(api('/empresa/zonas')).set(h).send({ zona: 'Naco', provincia: 'Distrito Nacional' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.codigo).toBe('company_suspended');
  }, 120_000);

  it('PR-41-011 · PB-25 · perfil: se editan nombre comercial, teléfono, banco y cuenta; la razón social y el RNC no (400); una certificada no reenvía documentos (409) [RF-08, S5]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const res = await request(app).patch(api('/empresa/perfil')).set(h)
      .send({ nombreComercial: `[PRUEBA ${run.runId}] Nuevo nombre`, telefonoContacto: '809-555-0199', banco: 'Banco Prueba', numeroCuenta: '000-1234567' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ nombreComercial: `[PRUEBA ${run.runId}] Nuevo nombre`, telefonoContacto: '809-555-0199', banco: 'Banco Prueba', numeroCuentaEnmascarado: '•••• 4567' });
    expect(res.body).not.toHaveProperty('numeroCuenta');
    // PB-25 · DEC-11: en la base va cifrado, no en claro.
    const stored = (await run.pool.query<{ numero_cuenta: string }>('select numero_cuenta from public.empresa where id_empresa = $1', [company.companyId])).rows[0]!.numero_cuenta;
    expect(stored).toMatch(/^v1:/);
    expect(stored).not.toContain('1234567');
    expect((await request(app).patch(api('/empresa/perfil')).set(h).send({ razonSocial: 'Otra SRL' })).status).toBe(400);
    expect((await request(app).patch(api('/empresa/perfil')).set(h).send({ rnc: '999999999' })).status).toBe(400);
    const resubmit = await request(app).post(api('/empresa/verificacion/documentos')).set(h)
      .attach('rnc', minimalPdf(), 'rnc.pdf').attach('poliza', minimalPdf(), 'p.pdf').attach('representante_legal', minimalPdf(), 'r.pdf');
    expect(resubmit.status).toBe(409);
  }, 120_000);

  it('PR-41-012 · logo: un PNG queda en el bucket privado y se entrega con URL firmada; un PDF es 400 [RS-16, D-10]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const res = await request(app).put(api('/empresa/perfil/logo')).set(h).attach('logo', await pngImage(), 'logo.png');
    expect(res.status).toBe(200);
    expect(res.body.logoUrl).toMatch(/token=/);
    const stored = (await run.pool.query<{ logo_url: string }>('select logo_url from public.empresa where id_empresa = $1', [company.companyId])).rows[0]!.logo_url;
    expect(stored).toMatch(new RegExp(`^empresas/${company.companyId}/logo-`));
    expect(await run.adapters.storage.exists('perfiles', stored)).toBe(true);
    expect((await request(app).put(api('/empresa/perfil/logo')).set(h).attach('logo', minimalPdf(), 'logo.pdf')).status).toBe(400);
  }, 120_000);

  it('PR-41-013 · zonas: crear, editar y borrar; una zona con personal no se borra (409); el responsable de otra empresa recibe 404 [CP4.1, RS-07, S3]', async () => {
    const company = await run.factory.certifiedCompany();
    const other = await run.factory.certifiedCompany();
    const h = await auth(company);
    const created = await request(app).post(api('/empresa/zonas')).set(h).send({ zona: 'Naco', provincia: 'Distrito Nacional' });
    expect(created.status).toBe(201);
    const zoneId: string = created.body.idZona;
    expect((await request(app).patch(api(`/empresa/zonas/${zoneId}`)).set(h).send({ zona: 'Naco Norte' })).body).toMatchObject({ zona: 'Naco Norte', personal: 0 });

    const intruder = await auth(other);
    expect((await request(app).patch(api(`/empresa/zonas/${zoneId}`)).set(intruder).send({ zona: 'Robada' })).status).toBe(404);
    expect((await request(app).delete(api(`/empresa/zonas/${zoneId}`)).set(intruder)).status).toBe(404);

    // La zona de la fábrica tiene personal verificado.
    await run.factory.verifiedStaff(company);
    const withStaff = await request(app).delete(api(`/empresa/zonas/${company.zoneId}`)).set(h);
    expect(withStaff.status).toBe(409);
    expect(withStaff.body.error.codigo).toBe('zone_has_staff');

    expect((await request(app).delete(api(`/empresa/zonas/${zoneId}`)).set(h)).status).toBe(204);
    expect((await request(app).get(api('/empresa/zonas')).set(h)).body.map((z: { idZona: string }) => z.idZona)).not.toContain(zoneId);
  }, 120_000);

  it('PR-41-014 · servicios y precios: un cambio de precio no afecta a las reservas existentes (precio congelado); retirar un servicio o adicional que no se ofrece es 404 [RF-08, RN-07]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);
    const category = await run.factory.category();
    const addon = await run.factory.addon();
    const put = await request(app).put(api(`/empresa/servicios/${category}`)).set(h).send({ precioCentavos: 200_000, duracionMinutos: 180 });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ idCategoria: category, precioCentavos: 200_000, duracionMinutos: 180 });
    expect((await request(app).put(api(`/empresa/servicios-adicionales/${addon}`)).set(h).send({ precioCentavos: 40_000 })).body).toMatchObject({ precioCentavos: 40_000 });

    const booking = await run.factory.booking('confirmada', { company, priceCents: 150_000 });
    await request(app).put(api(`/empresa/servicios/${category}`)).set(h).send({ precioCentavos: 999_900, duracionMinutos: 180 });
    const frozen = (await run.pool.query<{ precio_total: string }>('select precio_total from public.reserva where id_reserva = $1', [booking.bookingId])).rows[0]!;
    expect(frozen.precio_total).toBe('1500.00');
    expect((await request(app).get(api('/empresa/servicios')).set(h)).body).toEqual(expect.arrayContaining([expect.objectContaining({ idCategoria: category, precioCentavos: 999_900 })]));

    expect((await request(app).delete(api(`/empresa/servicios/${category}`)).set(h)).status).toBe(204);
    expect((await request(app).delete(api(`/empresa/servicios/${category}`)).set(h)).status).toBe(404);
    expect((await request(app).delete(api(`/empresa/servicios-adicionales/${addon}`)).set(h)).status).toBe(204);
    expect((await request(app).put(api('/empresa/servicios/00000000-0000-4000-8000-000000000999')).set(h).send({ precioCentavos: 1, duracionMinutos: 60 })).status).toBe(404);
  }, 120_000);

  it('PR-121-043 · GET /empresa/servicios trae la referencia de la categoría (2500.00 pesos → 250000 centavos, 180 min) o null si no tiene [BE-005]', async () => {
    const company = await run.factory.certifiedCompany();
    const h = await auth(company);

    // Crear categorías: una con referencia y otra sin referencia
    const categoryWithRef = await run.factory.createCategoryWithRef(250000, 180); // 2500.00 pesos = 250000 centavos
    const categoryWithoutRef = await run.factory.createCategoryWithRef(null, null);

    // Ofrecer ambas categorías
    const putWith = await request(app).put(api(`/empresa/servicios/${categoryWithRef}`)).set(h).send({ precioCentavos: 200_000, duracionMinutos: 180 });
    const putWithout = await request(app).put(api(`/empresa/servicios/${categoryWithoutRef}`)).set(h).send({ precioCentavos: 150_000, duracionMinutos: 120 });
    expect([putWith.status, putWithout.status]).toEqual([200, 200]);

    // Listar servicios y verificar los campos de referencia
    const response = await request(app).get(api('/empresa/servicios')).set(h);
    expect(response.status).toBe(200);
    expect(response.body).toEqual(expect.arrayContaining([
      expect.objectContaining({
        idCategoria: categoryWithRef,
        precioReferencialCentavos: 250000,
        duracionReferencialMinutos: 180,
      }),
      expect.objectContaining({
        idCategoria: categoryWithoutRef,
        precioReferencialCentavos: null,
        duracionReferencialMinutos: null,
      }),
    ]));
  }, 120_000);
});
