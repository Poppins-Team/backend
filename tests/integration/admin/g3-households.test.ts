import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** BACKEND-3 G3 contra la base local: alta de hogar sin contraseña (PB-36) y sus datos desde el administrador (PB-37). */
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
const bearer = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const supabase = (key: 'anon' | 'service') => createClient(run.config.supabase.url, key === 'anon' ? run.config.supabase.anonKey : run.config.supabase.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

interface AuditRow { accion: string; entidad_afectada: string; valor_anterior: string | null; valor_nuevo: string | null; motivo: string | null }
async function auditBy(adminId: string): Promise<AuditRow[]> {
  return (await run.pool.query<AuditRow>(
    `select accion, entidad_afectada, valor_anterior, valor_nuevo, motivo from public.bitacora_auditoria
      where id_administrador = $1 order by fecha_creacion, accion`, [adminId])).rows;
}

describe('BACKEND-3 · G3 hogares', () => {
  it('PR-143-001 · PB-36 · alta de hogar por el administrador: cuenta sin contraseña, correo para fijarla (mismo camino que la recuperación), creado_por_administrador, consentimiento y bitácora con motivo; editar nombres, teléfono y correo [D-1, DEC-12, BACKEND-3 §3.4]', async () => {
    const operationsAdmin = await run.factory.admin('operaciones');
    const operations = await bearer(operationsAdmin);
    // El servicio guarda el correo en minúsculas; el id de la corrida lleva mayúsculas.
    const email = `hogar.${randomUUID().slice(0, 8)}.${run.runId}@pruebas.poppins.invalid`.toLowerCase();
    const body = { nombres: 'Ana', apellidos: `[PRUEBA ${run.runId}] Pérez`, correo: email, telefono: '809-555-0101', versionPolitica: `prueba-${run.runId}` };

    expect((await request(app).post(api('/admin/cuentas/hogar')).set(await bearer(await run.factory.admin('soporte'))).send({ ...body, motivo: 'No debe poder' })).status).toBe(403);
    expect((await request(app).post(api('/admin/cuentas/hogar')).set(operations).send(body)).status).toBe(400);
    expect((await request(app).post(api('/admin/cuentas/hogar')).set(operations).send({ ...body, contrasena: 'Ejemplo2026', motivo: 'Alta pedida por teléfono' })).status, 'el administrador no escribe contraseñas').toBe(400);

    const created = await request(app).post(api('/admin/cuentas/hogar')).set(operations).send({ ...body, motivo: 'Alta pedida por teléfono' });
    expect(created.status).toBe(201);
    const householdId: string = created.body.id;
    const { id_auth: authId, creado_por_administrador: createdBy } = (await run.pool.query<{ id_auth: string; creado_por_administrador: string }>(
      'select id_auth, creado_por_administrador from public.usuario where id_usuario = $1', [householdId])).rows[0]!;
    run.registry.addRow('public.usuario', householdId);
    run.registry.addAuthUser(authId);
    expect(created.body).toMatchObject({ rol: 'hogar', correo: email, telefono: '809-555-0101', estado: 'activa', correoEnviado: true });
    expect(createdBy).toBe(operationsAdmin.profileId);

    const consent = (await run.pool.query<{ canal: string; version_politica: string }>('select canal, version_politica from interno.consentimiento where id_auth = $1', [authId])).rows;
    expect(consent).toEqual([{ canal: 'alta_por_administrador', version_politica: `prueba-${run.runId}` }]);

    // Sin contraseña no se puede entrar; el enlace de recuperación (el mismo del correo) le deja fijarla y entrar con su rol.
    expect((await supabase('anon').auth.signInWithPassword({ email, password: 'Cualquiera2026' })).error).not.toBeNull();
    const link = await supabase('service').auth.admin.generateLink({ type: 'recovery', email });
    expect(link.error).toBeNull();
    const page = supabase('anon');
    const chosen = `Fijada-${randomBytes(9).toString('base64url')}-9z`;
    expect((await page.auth.verifyOtp({ token_hash: link.data.properties!.hashed_token, type: 'recovery' })).error).toBeNull();
    expect((await page.auth.updateUser({ password: chosen })).error).toBeNull();
    const signedIn = await supabase('anon').auth.signInWithPassword({ email, password: chosen });
    expect(signedIn.error).toBeNull();
    expect(signedIn.data.user?.app_metadata.rol).toBe('hogar');

    // El mismo correo otra vez: no revela que existe (RS-01).
    const again = await request(app).post(api('/admin/cuentas/hogar')).set(operations).send({ ...body, motivo: 'Alta repetida por error' });
    expect(again.status).toBe(409);
    expect(again.body.error.codigo).toBe('account_not_created');

    const newEmail = `nuevo.${email}`;
    const changed = await request(app).patch(api(`/admin/cuentas/hogar/${householdId}`)).set(operations)
      .send({ nombres: 'Ana María', telefono: '809-555-0199', correo: newEmail, motivo: 'El cliente actualizó sus datos' });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ nombres: 'Ana María', telefono: '809-555-0199', correo: newEmail });
    expect((await supabase('anon').auth.signInWithPassword({ email: newEmail, password: chosen })).error).toBeNull();
    expect((await request(app).patch(api(`/admin/cuentas/hogar/${randomUUID()}`)).set(operations).send({ nombres: 'Nadie', motivo: 'Hogar inexistente' })).status).toBe(404);

    expect(await auditBy(operationsAdmin.profileId)).toEqual([
      {
        accion: 'crear_cuenta', entidad_afectada: 'usuario', valor_anterior: null, motivo: 'Alta pedida por teléfono',
        valor_nuevo: JSON.stringify({ nombres: 'Ana', apellidos: body.apellidos, correo: email }),
      },
      { accion: 'editar_credenciales', entidad_afectada: 'usuario', valor_anterior: JSON.stringify({ correo: email }), valor_nuevo: JSON.stringify({ correo: newEmail }), motivo: 'El cliente actualizó sus datos' },
      {
        accion: 'editar_perfil', entidad_afectada: 'usuario', motivo: 'El cliente actualizó sus datos',
        valor_anterior: JSON.stringify({ nombres: 'Ana', telefono: '809-555-0101' }), valor_nuevo: JSON.stringify({ nombres: 'Ana María', telefono: '809-555-0199' }),
      },
    ]);
  }, 120_000);

  it('PR-143-002 · PB-37 (integración) · direcciones, teléfonos y métodos de pago del hogar desde el administrador: mismas reglas que el hogar, bitácora con valores y motivo, lo de otro hogar es 404 y la tarjeta sale enmascarada [DEC-12, BACKEND-3 G3.3 a G3.6]', async () => {
    const operationsAdmin = await run.factory.admin('operaciones');
    const operations = await bearer(operationsAdmin);
    const household = await run.factory.household();
    const other = await run.factory.household();
    const base = api(`/admin/cuentas/hogar/${household.profileId}`);

    const added = await request(app).post(`${base}/direcciones`).set(operations).send({ calle: 'Calle 9 #4', sector: 'Naco', ciudad: 'Santo Domingo', motivo: 'Dirección dictada por el cliente' });
    expect(added.status).toBe(201);
    run.registry.addRow('public.direccion', added.body.idDireccion);
    expect(added.body).toMatchObject({ calle: 'Calle 9 #4', sector: 'Naco', principal: false, idSector: null });
    // La dirección de otro hogar no se toca por la ruta de este: 404, igual que una inexistente.
    expect((await request(app).patch(`${base}/direcciones/${other.addressId}`).set(operations).send({ alias: 'Ajena', motivo: 'Intento sobre otro hogar' })).status).toBe(404);
    const primary = await request(app).patch(`${base}/direcciones/${added.body.idDireccion}`).set(operations).send({ principal: true, motivo: 'El cliente vive aquí ahora' });
    expect(primary.body.principal).toBe(true);

    const phone = await request(app).post(`${base}/telefonos`).set(operations).send({ numero: '809-555-0177', tipo: 'casa', motivo: 'Teléfono de la casa' });
    expect(phone.status).toBe(201);
    run.registry.addRow('public.telefono_usuario', phone.body.idTelefono);
    expect((await request(app).delete(`${base}/telefonos/${phone.body.idTelefono}`).set(operations).send({ motivo: 'Número equivocado' })).status).toBe(204);

    // Método guardado por el propio hogar (con el simulador de la pasarela); el administrador lo ve enmascarado y lo borra.
    const { token } = (await request(app).get(api('/pasarela-simulada/tokenizar')).query({ ultimos: '4242' })).body as { token: string };
    const saved = await request(app).post(api('/hogar/metodos-pago')).set(await bearer(household)).send({ tipo: 'tarjeta_credito', token, ultimosDigitos: '4242', marca: 'visa', vencimiento: '12/29' });
    expect(saved.status).toBe(201);
    run.registry.addRow('public.metodo_pago', saved.body.idMetodoPago);
    const methods = await request(app).get(`${base}/metodos-pago`).set(await bearer(await run.factory.admin('soporte')));
    expect(methods.status).toBe(200);
    expect(methods.body.elementos).toEqual([{ idMetodoPago: saved.body.idMetodoPago, tipo: 'tarjeta_credito', marca: 'visa', ultimosDigitos: '4242', vencimiento: '12/29', predeterminado: true }]);
    expect((await request(app).delete(`${base}/metodos-pago/${saved.body.idMetodoPago}`).set(operations).send({ motivo: 'Tarjeta reportada como perdida' })).status).toBe(204);
    expect((await request(app).get(`${base}/metodos-pago`).set(operations)).body.elementos).toEqual([]);

    // G3.6: el detalle de la cuenta trae sus direcciones y teléfonos.
    const detail = await request(app).get(api(`/admin/cuentas/hogar/${household.profileId}`)).set(operations);
    expect(detail.body.direcciones.map((d: { idDireccion: string }) => d.idDireccion)).toEqual([added.body.idDireccion, household.addressId]);
    expect(detail.body.telefonos).toEqual([]);

    const audit = (await auditBy(operationsAdmin.profileId)).map((a) => [a.accion, a.entidad_afectada, a.motivo]);
    expect(audit).toEqual([
      ['crear_direccion', 'direccion', 'Dirección dictada por el cliente'],
      ['editar_direccion', 'direccion', 'El cliente vive aquí ahora'],
      ['crear_telefono', 'telefono_usuario', 'Teléfono de la casa'],
      ['eliminar_telefono', 'telefono_usuario', 'Número equivocado'],
      ['eliminar_metodo_pago', 'metodo_pago', 'Tarjeta reportada como perdida'],
    ]);
    const methodAudit = (await auditBy(operationsAdmin.profileId)).find((a) => a.accion === 'eliminar_metodo_pago')!;
    expect(methodAudit.valor_anterior).toBe(JSON.stringify({ tipo: 'tarjeta_credito', marca: 'visa', predeterminado: true }));
    const editAudit = (await auditBy(operationsAdmin.profileId)).find((a) => a.accion === 'editar_direccion')!;
    expect(JSON.parse(editAudit.valor_anterior!)).toMatchObject({ principal: false });
    expect(JSON.parse(editAudit.valor_nuevo!)).toMatchObject({ principal: true });
  }, 120_000);
});
