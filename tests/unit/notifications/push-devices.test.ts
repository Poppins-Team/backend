import { generateKeyPairSync } from 'node:crypto';
import { decodeJwt } from 'jose';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDevicePush } from '../../../src/application/notifications/device-push.js';
import { createDeviceService } from '../../../src/application/notifications/devices.js';
import { createNotify } from '../../../src/application/notifications/notify.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import type { DevicePushMessage, PushRecipient, PushTransport, PushTransportResult } from '../../../src/domain/notifications/ports.js';
import type { DevicePlatform, Devices } from '../../../src/domain/notifications/repositories/devices.js';
import type { NotificationEvent } from '../../../src/domain/notifications/repositories/preferences.js';
import { FcmPushTransport } from '../../../src/infrastructure/adapters/fcm-push-transport.js';
import type { Logger } from '../../../src/shared/log.js';
import { nullLogger } from '../../../src/shared/log.js';

/** CO-6 (OC-1): avisos push con dispositivos y FCM, con dobles en memoria (sin red ni base). */

/** Dispositivos en memoria: token → cuenta, y a qué cuenta pertenece cada destinatario. */
class MemoryDevices implements Devices {
  rows = new Map<string, { authId: string; platform: DevicePlatform; touched: number }>();
  accounts = new Map<string, string>();
  touches: string[][] = [];
  async register(authId: string, token: string, platform: DevicePlatform) {
    this.rows.set(token, { authId, platform, touched: (this.rows.get(token)?.touched ?? 0) + 1 });
  }
  async remove(authId: string, token: string) {
    if (this.rows.get(token)?.authId !== authId) return false;
    return this.rows.delete(token);
  }
  async removeInvalid(token: string) { this.rows.delete(token); }
  async removeAllOf(authId: string) {
    let n = 0;
    for (const [t, r] of this.rows) if (r.authId === authId) { this.rows.delete(t); n++; }
    return n;
  }
  async tokensOf(recipient: PushRecipient) {
    const auth = this.accounts.get(`${recipient.type}:${recipient.id}`);
    return [...this.rows].filter(([, r]) => r.authId === auth).map(([t]) => t);
  }
  async touch(tokens: readonly string[]) { this.touches.push([...tokens]); }
}

class FakeTransport implements PushTransport {
  sent: { token: string; message: DevicePushMessage }[] = [];
  answers = new Map<string, PushTransportResult>();
  async send(token: string, message: DevicePushMessage) {
    this.sent.push({ token, message });
    return this.answers.get(token) ?? 'sent';
  }
}

const message = { recipient: { type: 'usuario' as const, id: 'h-1' }, title: 'Reserva confirmada', body: 'Tu reserva PP-ABC123 está confirmada.', data: { tipo: 'reserva_confirmada' } };

let devices: MemoryDevices;
let transport: FakeTransport;

beforeEach(() => {
  devices = new MemoryDevices();
  transport = new FakeTransport();
  devices.accounts.set('usuario:h-1', 'auth-h1');
  devices.accounts.set('responsable:m-1', 'auth-m1');
});

describe('push con dispositivos', () => {
  it('PR-106-001 · un evento con dos dispositivos produce dos envíos y el estado es enviado; sin dispositivos queda sin_canal [CO-6, DC-8]', async () => {
    await devices.register('auth-h1', 'tok-A', 'android');
    await devices.register('auth-h1', 'tok-B', 'android');
    await devices.register('auth-m1', 'tok-M', 'android');
    const push = createDevicePush({ devices, transport, logger: nullLogger });

    expect(await push.send(message)).toBe('enviado');
    expect(transport.sent.map((s) => s.token).sort()).toEqual(['tok-A', 'tok-B']);
    expect(devices.touches).toEqual([['tok-A', 'tok-B']]);

    transport.sent = [];
    expect(await push.send({ ...message, recipient: { type: 'personal', id: 'sin-dispositivos' } })).toBe('sin_canal');
    expect(transport.sent).toEqual([]);
  });

  it('PR-106-002 · un token que FCM declara inválido se borra; si había otro válido el estado es enviado; si todos fallan por otra causa es error; si todos eran inválidos es sin_canal [CO-6]', async () => {
    await devices.register('auth-h1', 'tok-bueno', 'android');
    await devices.register('auth-h1', 'tok-muerto', 'android');
    transport.answers.set('tok-muerto', 'invalid_token');
    const push = createDevicePush({ devices, transport, logger: nullLogger });

    expect(await push.send(message)).toBe('enviado');
    expect([...devices.rows.keys()]).toEqual(['tok-bueno']);

    transport.answers.set('tok-bueno', 'failed');
    expect(await push.send(message)).toBe('error');
    expect([...devices.rows.keys()]).toEqual(['tok-bueno']); // un fallo de red no borra el dispositivo

    transport.answers.set('tok-bueno', 'invalid_token');
    expect(await push.send(message)).toBe('sin_canal');
    expect(devices.rows.size).toBe(0);
  });

  it('PR-106-003 · el aviso de un evento de reserva lleva tipo e idReserva, nunca montos ni la dirección; un aviso silenciado no se envía y queda silenciado [CO-6, DC-13, RS-17]', async () => {
    await devices.register('auth-h1', 'tok-A', 'android');
    await devices.register('auth-h1', 'tok-B', 'android');
    await devices.register('auth-m1', 'tok-M', 'android');
    const states: { id: string; recipient: string; state: string | null }[] = [];
    let muted = false;
    const notify = createNotify({
      notifications: {
        insert: async (n) => { const id = `n-${states.length + 1}`; states.push({ id, recipient: `${n.recipient.type}:${n.recipient.id}`, state: null }); return id; },
        setDeliveryState: async (id, state) => { states.find((s) => s.id === id)!.state = state; },
        listFor: async () => ({ items: [], total: 0, unread: 0 }),
        markRead: async () => false,
        markAllRead: async () => 0,
      },
      recipients: {
        booking: async () => ({ code: 'PP-ABC123', householdId: 'h-1', staffId: null, managerIds: ['m-1'] }),
        adminsByLevels: async () => [], ticket: async () => null, review: async () => null, incident: async () => null,
      },
      preferences: { stored: async () => (muted ? ({ reserva_confirmada: false } as Partial<Record<NotificationEvent, boolean>>) : {}) },
      push: createDevicePush({ devices, transport, logger: nullLogger }),
      logger: nullLogger,
    });
    const event = { eventType: 'reserva_confirmada', aggregate: 'reserva', aggregateId: 'r-1',
      payload: { totalCents: 123_456, calle: 'Calle Secreta 12', ciudad: 'Santo Domingo' } };

    await notify(event);
    expect(transport.sent.map((s) => s.token).sort()).toEqual(['tok-A', 'tok-B', 'tok-M']);
    for (const { message: m } of transport.sent) {
      expect(m.data).toMatchObject({ tipo: 'reserva_confirmada', idReserva: 'r-1' });
      expect(JSON.stringify(m)).not.toMatch(/123456|123\.456|Calle Secreta|Santo Domingo/);
    }
    expect(states.every((s) => s.state === 'enviado')).toBe(true);

    transport.sent = [];
    states.length = 0;
    muted = true;
    await notify(event);
    expect(transport.sent.map((s) => s.token)).toEqual(['tok-M']); // el hogar silenció el tipo; el responsable recibe igual
    expect(states.find((s) => s.recipient === 'usuario:h-1')?.state).toBe('silenciado');
  });

  it('PR-106-004 · registrar es idempotente, un token de otra cuenta pasa a la actual y borrar solo borra los propios [CO-6, DC-8]', async () => {
    const svc = createDeviceService({ devices });
    const actor = (authId: string) => ({ authId } as ActorContext);

    await svc.register(actor('auth-h1'), { token: 'tok-A', platform: 'android' });
    await svc.register(actor('auth-h1'), { token: 'tok-A', platform: 'android' });
    expect(devices.rows.get('tok-A')).toMatchObject({ authId: 'auth-h1', touched: 2 });

    await svc.register(actor('auth-m1'), { token: 'tok-A', platform: 'android' });
    expect(devices.rows.get('tok-A')?.authId).toBe('auth-m1');

    await svc.remove(actor('auth-h1'), 'tok-A'); // ya no es suyo: no hace nada
    expect(devices.rows.has('tok-A')).toBe(true);
    await svc.remove(actor('auth-m1'), 'tok-A');
    expect(devices.rows.has('tok-A')).toBe(false);

    await svc.register(actor('auth-h1'), { token: 'tok-B', platform: 'android' });
    await svc.register(actor('auth-h1'), { token: 'tok-C', platform: 'android' });
    await svc.removeAllOf('auth-h1');
    expect(devices.rows.size).toBe(0);
  });
});

/** Un servidor falso de OAuth y de FCM sobre `fetch`. */
function fakeGoogle(options: { fcm?: (token: string) => { status: number; body?: unknown } } = {}) {
  const calls = { oauth: 0, fcm: [] as { url: string; auth: string; body: { message: Record<string, unknown> } }[], assertions: [] as string[] };
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url === 'https://oauth.test/token') {
      calls.oauth += 1;
      calls.assertions.push(new URLSearchParams(String(init?.body)).get('assertion') ?? '');
      return new Response(JSON.stringify({ access_token: `access-${calls.oauth}`, expires_in: 3600 }), { status: 200 });
    }
    const headers = init?.headers as Record<string, string>;
    const body = JSON.parse(String(init?.body)) as { message: { token: string } & Record<string, unknown> };
    calls.fcm.push({ url, auth: headers.Authorization!, body });
    const answer = options.fcm?.(body.message.token) ?? { status: 200 };
    return new Response(JSON.stringify(answer.body ?? { name: 'projects/p/messages/1' }), { status: answer.status });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function logCapture() {
  const lines: string[] = [];
  const logger = { ...nullLogger, warn: (...args: unknown[]) => { lines.push(JSON.stringify(args)); }, info: () => undefined, error: (...args: unknown[]) => { lines.push(JSON.stringify(args)); } } as unknown as Logger;
  return { logger, lines };
}

describe('transporte de Firebase Cloud Messaging', () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const make = (fetchImpl: typeof fetch, extra: { now?: () => number; logger?: Logger } = {}) => new FcmPushTransport({
    projectId: 'poppins-test', clientEmail: 'cuenta@poppins-test.iam.gserviceaccount.com', privateKey,
    logger: extra.logger ?? nullLogger, fetchImpl, tokenUrl: 'https://oauth.test/token', sendBaseUrl: 'https://fcm.test', ...(extra.now ? { now: extra.now } : {}),
  });

  it('PR-106-005 · firma el JWT de la cuenta de servicio, lo cambia por un token de acceso, lo guarda en memoria y manda el aviso con título, texto y datos [CO-6, DC-13]', async () => {
    const google = fakeGoogle();
    const fcm = make(google.fetchImpl);

    expect(await fcm.send('token-del-dispositivo-1', { title: 'Hola', body: 'Texto', data: { tipo: 'pago_procesado', idReserva: 'r-1' } })).toBe('sent');
    expect(await fcm.send('token-del-dispositivo-2', { title: 'Hola', body: 'Texto' })).toBe('sent');

    expect(google.calls.oauth).toBe(1); // el segundo envío reutiliza el token de acceso
    const claims = decodeJwt(google.calls.assertions[0]!);
    expect(claims).toMatchObject({ iss: 'cuenta@poppins-test.iam.gserviceaccount.com', aud: 'https://oauth.test/token', scope: 'https://www.googleapis.com/auth/firebase.messaging' });
    expect(google.calls.fcm[0]).toMatchObject({
      url: 'https://fcm.test/v1/projects/poppins-test/messages:send',
      auth: 'Bearer access-1',
      body: { message: { token: 'token-del-dispositivo-1', notification: { title: 'Hola', body: 'Texto' }, data: { tipo: 'pago_procesado', idReserva: 'r-1' } } },
    });
  });

  it('PR-106-006 · el token de acceso se renueva al vencer; un envío concurrente no pide dos tokens [CO-6]', async () => {
    const google = fakeGoogle();
    let now = 1_000_000_000_000;
    const fcm = make(google.fetchImpl, { now: () => now });
    await Promise.all([fcm.send('t-1-xxxxxxxx', { title: 'a', body: 'b' }), fcm.send('t-2-xxxxxxxx', { title: 'a', body: 'b' })]);
    expect(google.calls.oauth).toBe(1);
    now += 3_600_000; // pasó una hora
    await fcm.send('t-3-xxxxxxxx', { title: 'a', body: 'b' });
    expect(google.calls.oauth).toBe(2);
    expect(google.calls.fcm.at(-1)?.auth).toBe('Bearer access-2');
  });

  it('PR-106-007 · UNREGISTERED y un token mal formado son invalid_token; un 404 sin ese código, un 500 o una red caída son failed y no borran nada [CO-6]', async () => {
    const google = fakeGoogle({
      fcm: (token) => {
        if (token === 'muerto-xxxxxxxx') return { status: 404, body: { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } } };
        if (token === 'malo-xxxxxxxxxx') return { status: 400, body: { error: { status: 'INVALID_ARGUMENT', message: 'The registration token is not a valid FCM registration token' } } };
        if (token === 'proyecto-xxxxxxx') return { status: 404, body: { error: { status: 'NOT_FOUND', message: 'Requested entity was not found.' } } };
        if (token === 'caido-xxxxxxxxxx') return { status: 503, body: { error: { status: 'UNAVAILABLE' } } };
        return { status: 200 };
      },
    });
    const fcm = make(google.fetchImpl);
    const send = (t: string) => fcm.send(t, { title: 'a', body: 'b' });
    expect(await send('muerto-xxxxxxxx')).toBe('invalid_token');
    expect(await send('malo-xxxxxxxxxx')).toBe('invalid_token');
    expect(await send('proyecto-xxxxxxx')).toBe('failed');
    expect(await send('caido-xxxxxxxxxx')).toBe('failed');
    expect(await make((async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch).send('red-xxxxxxxxxxxx', { title: 'a', body: 'b' })).toBe('failed');
  });

  it('PR-106-008 · si el servicio no responde en el tiempo máximo el envío devuelve failed sin lanzar [CO-6]', async () => {
    const hang = ((_input: unknown, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('timeout', 'TimeoutError')));
    })) as unknown as typeof fetch;
    const fcm = new FcmPushTransport({ projectId: 'p', clientEmail: 'c@x.iam', privateKey, logger: nullLogger, fetchImpl: hang, timeoutMs: 50, tokenUrl: 'https://oauth.test/token' });
    const started = Date.now();
    expect(await fcm.send('lento-xxxxxxxxxx', { title: 'a', body: 'b' })).toBe('failed');
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('PR-106-009 · el log no contiene la llave privada, el token de acceso ni el token completo del dispositivo [CO-6, S16]', async () => {
    const google = fakeGoogle({ fcm: () => ({ status: 500, body: { error: { status: 'INTERNAL', message: 'CANARIO-cuerpo' } } }) });
    const { logger, lines } = logCapture();
    const fcm = make(google.fetchImpl, { logger });
    await fcm.send('abcd1234-CANARIO-token-completo', { title: 'a', body: 'b' });
    const broken = new FcmPushTransport({ projectId: 'p', clientEmail: 'c@x.iam', privateKey: 'no es una llave CANARIO-llave', logger, fetchImpl: google.fetchImpl });
    expect(await broken.send('otro-token-xxxxxxxxxx', { title: 'a', body: 'b' })).toBe('failed');
    const log = lines.join('\n');
    expect(log).not.toMatch(/CANARIO|access-1|BEGIN PRIVATE KEY/);
    expect(log).toContain('abcd1234'); // solo los primeros 8 caracteres del token
  });
});
