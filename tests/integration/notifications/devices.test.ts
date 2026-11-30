import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { createDevicePush } from '../../../src/application/notifications/device-push.js';
import { createContainer, type Container } from '../../../src/composition/container.js';
import type { DevicePushMessage, PushTransport, PushTransportResult } from '../../../src/domain/notifications/ports.js';
import { DevicesPg } from '../../../src/infrastructure/repositories/notifications/devices.pg.js';
import { nullLogger } from '../../../src/shared/log.js';
import type { TestAccount } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/** CO-6 (OC-1): dispositivos para push contra Supabase real (requiere M-007 aplicada). */
let run: TestRunContext;
let container: Container;
let app: Express;
let devices: DevicesPg;

beforeAll(async () => {
  run = await startTestRun();
  container = createContainer(run.config);
  app = createApp({ cases: container.cases, http: container.http, logger: nullLogger });
  devices = new DevicesPg(run.pool);
}, 60_000);

afterAll(async () => {
  // Los dispositivos se borran con la cuenta (on delete cascade); aquí se limpian por si la prueba falló antes.
  await run.pool.query('delete from interno.dispositivo where token like $1', [`${prefix()}%`]);
  await container?.close();
  await run.finish();
}, 180_000);

const prefix = () => `PRB-${run?.runId ?? 'x'}-`;
let counter = 0;
const token = () => `${prefix()}token-${++counter}-${'x'.repeat(40)}`;
const auth = async (a: TestAccount) => ({ Authorization: `Bearer ${(await run.factory.session(a)).accessToken}` });
const rows = async (authId: string) => (await run.pool.query<{ token: string; plataforma: string; fecha_ultimo_uso: Date }>(
  'select token, plataforma, fecha_ultimo_uso from interno.dispositivo where id_auth = $1 order by fecha_creacion', [authId])).rows;

class FakeTransport implements PushTransport {
  sent: { token: string; message: DevicePushMessage }[] = [];
  answers = new Map<string, PushTransportResult>();
  async send(t: string, message: DevicePushMessage) {
    this.sent.push({ token: t, message });
    return this.answers.get(t) ?? 'sent';
  }
}

describe('dispositivos para push', () => {
  it('PR-106-014 · cualquier rol registra su dispositivo; repetir el token solo actualiza su último uso; un token de otra cuenta pasa a la actual; sin sesión es 401; el cuerpo es estricto [CO-6, DC-8, S1, S2]', async () => {
    const household = await run.factory.household();
    const company = await run.factory.certifiedCompany();
    const staff = await run.factory.verifiedStaff(company);
    const admin = await run.factory.admin('operaciones');
    const t1 = token();

    for (const account of [household, company.manager, staff]) {
      const res = await request(app).post('/api/v1/dispositivos').set(await auth(account)).send({ token: token(), plataforma: 'android' });
      expect(res.status).toBe(204);
    }
    expect((await rows(household.authId))).toHaveLength(1);
    expect(admin.level).toBe('operaciones'); // los administradores usan aal2 en /admin; /dispositivos no lo exige

    const h = await auth(household);
    expect((await request(app).post('/api/v1/dispositivos').set(h).send({ token: t1, plataforma: 'android' })).status).toBe(204);
    const before = (await rows(household.authId)).find((r) => r.token === t1)!;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await request(app).post('/api/v1/dispositivos').set(h).send({ token: t1, plataforma: 'android' })).status).toBe(204);
    const after = (await rows(household.authId)).filter((r) => r.token === t1);
    expect(after).toHaveLength(1);
    expect(after[0]!.fecha_ultimo_uso.getTime()).toBeGreaterThan(before.fecha_ultimo_uso.getTime());

    // El teléfono cambió de dueño: el token pasa a la cuenta que lo registra ahora.
    expect((await request(app).post('/api/v1/dispositivos').set(await auth(staff)).send({ token: t1, plataforma: 'android' })).status).toBe(204);
    expect((await rows(household.authId)).map((r) => r.token)).not.toContain(t1);
    expect((await rows(staff.authId)).map((r) => r.token)).toContain(t1);

    expect((await request(app).post('/api/v1/dispositivos').send({ token: token(), plataforma: 'android' })).status).toBe(401);
    expect((await request(app).post('/api/v1/dispositivos').set(h).send({ token: token(), plataforma: 'windows' })).status).toBe(400);
    expect((await request(app).post('/api/v1/dispositivos').set(h).send({ token: '', plataforma: 'android' })).status).toBe(400);
    expect((await request(app).post('/api/v1/dispositivos').set(h).send({ token: token(), plataforma: 'android', extra: 1 })).status).toBe(400);
  }, 180_000);

  it('PR-106-015 · borrar solo borra los tokens propios (es idempotente y lo ajeno no se toca); una cuenta guarda como máximo 10 dispositivos [CO-6, DC-8, S3]', async () => {
    const mine = await run.factory.household();
    const other = await run.factory.household();
    const m = await auth(mine);
    const tMine = token();
    const tOther = token();
    await request(app).post('/api/v1/dispositivos').set(m).send({ token: tMine, plataforma: 'android' });
    await request(app).post('/api/v1/dispositivos').set(await auth(other)).send({ token: tOther, plataforma: 'android' });

    expect((await request(app).delete(`/api/v1/dispositivos/${encodeURIComponent(tOther)}`).set(m)).status).toBe(204); // ajeno: no hace nada
    expect((await rows(other.authId)).map((r) => r.token)).toEqual([tOther]);
    expect((await request(app).delete(`/api/v1/dispositivos/${encodeURIComponent(tMine)}`).set(m)).status).toBe(204);
    expect(await rows(mine.authId)).toEqual([]);
    expect((await request(app).delete(`/api/v1/dispositivos/${encodeURIComponent(tMine)}`).set(m)).status).toBe(204); // repetir: igual
    expect((await request(app).delete(`/api/v1/dispositivos/${encodeURIComponent(tMine)}`)).status).toBe(401);

    const tokens = Array.from({ length: 12 }, () => token());
    for (const t of tokens) {
      await request(app).post('/api/v1/dispositivos').set(m).send({ token: t, plataforma: 'android' });
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const kept = (await rows(mine.authId)).map((r) => r.token);
    expect(kept).toHaveLength(10);
    expect(kept).toEqual(expect.arrayContaining(tokens.slice(2))); // se quedan los 10 más recientes
  }, 180_000);

  it('PR-106-016 · cerrar sesiones borra los dispositivos de la cuenta y no los de otras [CO-6, RS-03]', async () => {
    const mine = await run.factory.household();
    const other = await run.factory.household();
    const m = await auth(mine);
    await request(app).post('/api/v1/dispositivos').set(m).send({ token: token(), plataforma: 'android' });
    await request(app).post('/api/v1/dispositivos').set(m).send({ token: token(), plataforma: 'android' });
    await request(app).post('/api/v1/dispositivos').set(await auth(other)).send({ token: token(), plataforma: 'android' });
    expect(await rows(mine.authId)).toHaveLength(2);

    const res = await request(app).post('/api/v1/yo/cerrar-sesiones').set(m).send({ alcance: 'otras' });
    expect(res.status).toBe(204);
    expect(await rows(mine.authId)).toEqual([]);
    expect(await rows(other.authId)).toHaveLength(1);
  }, 180_000);

  it('PR-106-017 · el envío usa los dispositivos reales de cada tipo de destinatario (hogar, responsable, personal y administrador); un token inválido se borra y un destinatario sin dispositivos queda sin_canal [CO-6, DC-8]', async () => {
    const household = await run.factory.household();
    const company = await run.factory.certifiedCompany();
    const staff = await run.factory.verifiedStaff(company);
    const admin = await run.factory.admin('soporte');
    const transport = new FakeTransport();
    const push = createDevicePush({ devices, transport, logger: nullLogger });
    const tokens = { hogar: [token(), token()], responsable: [token()], personal: [token()], admin: [token()] };
    const register = async (authId: string, list: string[]) => { for (const t of list) await devices.register(authId, t, 'android'); };
    await register(household.authId, tokens.hogar);
    await register(company.manager.authId, tokens.responsable);
    await register(staff.authId, tokens.personal);
    await register(admin.authId, tokens.admin);

    const message = { title: 'Reserva confirmada', body: 'Tu reserva PP-1 está confirmada.', data: { tipo: 'reserva_confirmada', idReserva: 'r-1' } };
    expect(await push.send({ recipient: { type: 'usuario', id: household.profileId }, ...message })).toBe('enviado');
    expect(transport.sent.map((s) => s.token).sort()).toEqual([...tokens.hogar].sort());
    for (const [type, id, list] of [
      ['responsable', company.manager.profileId, tokens.responsable], ['personal', staff.profileId, tokens.personal], ['administrador', admin.profileId, tokens.admin],
    ] as const) {
      transport.sent = [];
      expect(await push.send({ recipient: { type, id }, ...message })).toBe('enviado');
      expect(transport.sent.map((s) => s.token)).toEqual(list);
    }

    transport.answers.set(tokens.hogar[0]!, 'invalid_token');
    expect(await push.send({ recipient: { type: 'usuario', id: household.profileId }, ...message })).toBe('enviado');
    expect((await rows(household.authId)).map((r) => r.token)).toEqual([tokens.hogar[1]]);

    const nobody = await run.factory.household();
    expect(await push.send({ recipient: { type: 'usuario', id: nobody.profileId }, ...message })).toBe('sin_canal');
  }, 180_000);
});
