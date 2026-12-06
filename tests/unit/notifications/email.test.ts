import { beforeEach, describe, expect, it } from 'vitest';
import { createEmailNotifier } from '../../../src/application/notifications/email-notifier.js';
import { escapeHtml, formatPesos, renderEmail } from '../../../src/application/notifications/email-templates.js';
import type { DeliveryStatus, EmailMessage, EmailService } from '../../../src/domain/notifications/ports.js';
import type { EmailContact, EmailContacts } from '../../../src/domain/notifications/repositories/email-contacts.js';
import type { NotificationEvent } from '../../../src/domain/notifications/repositories/preferences.js';
import { BrevoEmailService } from '../../../src/infrastructure/adapters/brevo-email-service.js';
import { CappedEmailService } from '../../../src/infrastructure/adapters/capped-email-service.js';
import type { Logger } from '../../../src/shared/log.js';
import { nullLogger } from '../../../src/shared/log.js';

/** CO-7 (OC-1): correo con Brevo, con dobles en memoria (sin red ni base). */
let sent: EmailMessage[];
let answer: DeliveryStatus | 'lanza';
let muted: Partial<Record<NotificationEvent, boolean>>;
let refundCents: number;

const people: Record<string, EmailContact> = {
  'usuario:h-1': { email: 'ana@ejemplo.do', firstName: 'Ana' },
  'responsable:m-1': { email: 'maria@empresa.do', firstName: 'María' },
  'personal:s-1': { email: 'luis@empresa.do', firstName: 'Luis' },
  'usuario:h-anonimo': { email: 'anonimo-123', firstName: '' },
};
const contacts: EmailContacts = {
  contactOf: async (r) => people[`${r.type}:${r.id}`] ?? null,
  managersOf: async (companyId) => (companyId === 'e-1' ? [people['responsable:m-1']!, { email: 'jose@empresa.do', firstName: 'José' }] : []),
  refundedCents: async () => refundCents,
};

function notifier(email: EmailService = { send: async (m) => { if (answer === 'lanza') throw new Error('caído'); sent.push(m); return answer; } }, logger: Logger = nullLogger) {
  return createEmailNotifier({
    email, contacts, logger,
    recipients: {
      booking: async (id) => (id === 'r-1' ? { code: 'PP-ABC123', householdId: 'h-1', staffId: 's-1', managerIds: ['m-1'] } : id === 'r-anon' ? { code: 'PP-ANON01', householdId: 'h-anonimo', staffId: null, managerIds: [] } : null),
      ticket: async (id) => (id === 't-1' ? { code: 'TK-AAAAAA', type: 'otro', householdId: 'h-1', managerId: null, bookingManagerIds: [] }
        : id === 't-2' ? { code: 'TK-BBBBBB', type: 'otro', householdId: null, managerId: 'm-1', bookingManagerIds: [] } : null),
    },
    preferences: { stored: async () => muted },
  });
}

const event = (eventType: string, aggregate: string, aggregateId: string) => ({ eventType, aggregate, aggregateId, payload: {} });

beforeEach(() => {
  sent = [];
  answer = 'enviado';
  muted = {};
  refundCents = 0;
});

describe('correos del backend', () => {
  it('PR-107-001 · cada evento de DC-12 genera un correo al destinatario correcto, con el código y sin dirección ni datos de tarjeta [CO-7, DC-12, RS-17]', async () => {
    const send = notifier();
    refundCents = 123_450;
    await send(event('reserva_confirmada', 'reserva', 'r-1'));
    await send(event('reserva_cancelada', 'reserva', 'r-1'));
    await send(event('ticket_respondido', 'ticket', 't-1'));
    await send(event('ticket_respondido', 'ticket', 't-2'));
    await send(event('empresa_certificada', 'empresa', 'e-1'));
    await send(event('empresa_rechazada', 'empresa', 'e-1'));
    await send(event('personal_aprobado', 'personal', 's-1'));
    await send(event('personal_rechazado', 'personal', 's-1'));

    expect(sent.map((m) => m.for)).toEqual([
      'ana@ejemplo.do', 'ana@ejemplo.do', 'ana@ejemplo.do', 'maria@empresa.do',
      'maria@empresa.do', 'jose@empresa.do', 'maria@empresa.do', 'jose@empresa.do', 'luis@empresa.do', 'luis@empresa.do',
    ]);
    expect(sent[0]).toMatchObject({ subject: 'Tu reserva PP-ABC123 está confirmada', forName: 'Ana' });
    expect(sent[1]!.text).toContain('RD$ 1,234.50');
    expect(sent[2]!.subject).toContain('TK-AAAAAA');
    expect(sent[4]!.subject).toBe('Tu empresa fue certificada en Poppins');
    for (const m of sent) {
      expect(m.html).toContain('<div');
      expect(m.text.startsWith('Hola ')).toBe(true);
      expect(`${m.subject} ${m.text} ${m.html}`).not.toMatch(/tarjeta|calle|sector|token|contraseña/i);
    }
  });

  it('PR-107-002 · los demás eventos no mandan correo; el hogar que silenció el tipo tampoco lo recibe; una cuenta sin correo válido se omite [CO-7, DC-12]', async () => {
    const send = notifier();
    for (const type of ['pago_procesado', 'personal_asignado', 'servicio_completado', 'resena_recibida', 'verificacion_pendiente', 'reembolso_procesado', 'ticket_abierto']) {
      await send(event(type, 'reserva', 'r-1'));
    }
    expect(sent).toEqual([]);

    muted = { reserva_confirmada: false };
    await send(event('reserva_confirmada', 'reserva', 'r-1'));
    await send(event('reserva_cancelada', 'reserva', 'r-1')); // otro tipo: sigue activo
    expect(sent.map((m) => m.subject)).toEqual(['Tu reserva PP-ABC123 fue cancelada']);

    sent = [];
    await send(event('reserva_confirmada', 'reserva', 'r-anon'));
    await send(event('reserva_confirmada', 'reserva', 'r-inexistente'));
    expect(sent).toEqual([]);
  });

  it('PR-107-003 · un correo que falla o lanza no interrumpe el evento ni los demás destinatarios [CO-7]', async () => {
    answer = 'error';
    await expect(notifier()(event('empresa_certificada', 'empresa', 'e-1'))).resolves.toBeUndefined();
    expect(sent).toHaveLength(2); // intentó con los dos responsables
    answer = 'lanza';
    await expect(notifier()(event('personal_aprobado', 'personal', 's-1'))).resolves.toBeUndefined();
  });

  it('PR-107-004 · la cancelación sin reembolso lo dice; los montos y el HTML se escapan; el texto no lleva marcas HTML [CO-7]', () => {
    expect(renderEmail({ kind: 'reserva_cancelada', name: 'Ana', code: 'PP-1', refundCents: 0 }).text).toContain('no tiene reembolso');
    expect(formatPesos(5)).toBe('RD$ 0.05');
    expect(formatPesos(100_000_000)).toBe('RD$ 1,000,000.00');
    const content = renderEmail({ kind: 'reserva_confirmada', name: '<script>alert(1)</script>', code: 'PP-1' });
    expect(content.html).not.toContain('<script>');
    expect(content.html).toContain('&lt;script&gt;');
    expect(escapeHtml(`a&b"c'`)).toBe('a&amp;b&quot;c&#39;');
  });
});

describe('tope diario de correos', () => {
  it('PR-107-005 · al llegar al tope el envío devuelve sin_canal, deja una alerta una sola vez y no llama al proveedor; al día siguiente vuelve a enviar [CO-7, Q2]', async () => {
    let now = new Date('2026-11-30T10:00:00Z');
    const clock = { now: () => now };
    const calls: EmailMessage[] = [];
    const alerts: unknown[] = [];
    const logger = { ...nullLogger, error: (...args: unknown[]) => { alerts.push(args); } } as unknown as Logger;
    const capped = new CappedEmailService({ send: async (m) => { calls.push(m); return 'enviado'; } }, 2, clock, logger);
    const message = { for: 'ana@ejemplo.do', subject: 's', text: 't' };

    expect(await capped.send(message)).toBe('enviado');
    expect(await capped.send(message)).toBe('enviado');
    expect(await capped.send(message)).toBe('sin_canal');
    expect(await capped.send(message)).toBe('sin_canal');
    expect(calls).toHaveLength(2);
    expect(alerts).toHaveLength(1);
    expect(JSON.stringify(alerts)).toContain('email_daily_cap');

    now = new Date('2026-12-01T00:00:01Z');
    expect(await capped.send(message)).toBe('enviado');
    expect(calls).toHaveLength(3);
  });
});

describe('adaptador de Brevo', () => {
  const make = (fetchImpl: typeof fetch, logger: Logger = nullLogger, timeoutMs?: number) => new BrevoEmailService({
    apiKey: 'xkeysib-CANARIO-llave', senderEmail: 'no-reply@poppinsrd.com', senderName: 'Poppins', logger, fetchImpl, baseUrl: 'https://brevo.test', retryDelayMs: 1,
    ...(timeoutMs ? { timeoutMs } : {}),
  });
  const message: EmailMessage = { for: 'ana@ejemplo.do', forName: 'Ana', subject: 'Asunto', text: 'Texto', html: '<p>Texto</p>' };

  it('PR-107-006 · manda por la API transaccional con la llave en el encabezado, el remitente configurado y el destinatario [CO-7, DC-12]', async () => {
    const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return new Response('{"messageId":"<1@x>"}', { status: 201 });
    }) as unknown as typeof fetch;
    expect(await make(fetchImpl).send(message)).toBe('enviado');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      url: 'https://brevo.test/v3/smtp/email',
      headers: { 'api-key': 'xkeysib-CANARIO-llave' },
      body: {
        sender: { name: 'Poppins', email: 'no-reply@poppinsrd.com' },
        to: [{ email: 'ana@ejemplo.do', name: 'Ana' }],
        subject: 'Asunto', textContent: 'Texto', htmlContent: '<p>Texto</p>',
      },
    });
    expect(calls[0]!.body).not.toHaveProperty('replyTo'); // sin dirección de soporte configurada no se manda

    const withReply: Record<string, unknown>[] = [];
    const capture = (async (_url: string, init: RequestInit) => {
      withReply.push(JSON.parse(String(init.body)));
      return new Response('{}', { status: 201 });
    }) as unknown as typeof fetch;
    const supportAddress = 'soporte@ejemplo.do';
    await new BrevoEmailService({ apiKey: 'k', senderEmail: 'no-reply@poppinsrd.com', senderName: 'Poppins', replyTo: supportAddress, logger: nullLogger, fetchImpl: capture, baseUrl: 'https://brevo.test' }).send(message);
    expect(withReply[0]).toMatchObject({ replyTo: { email: supportAddress } });
  });

  it('PR-107-007 · un 5xx, un 429 o una red caída se reintentan una vez; un 4xx no se reintenta; si sigue fallando devuelve error sin lanzar [CO-7]', async () => {
    const countingFetch = (statuses: (number | 'red')[]) => {
      let i = 0;
      const fn = (async () => {
        const s = statuses[i++]!;
        if (s === 'red') throw new TypeError('fetch failed');
        return new Response('{}', { status: s });
      }) as unknown as typeof fetch;
      return { fn, calls: () => i };
    };
    const recovers = countingFetch([503, 201]);
    expect(await make(recovers.fn).send(message)).toBe('enviado');
    expect(recovers.calls()).toBe(2);

    const limited = countingFetch([429, 201]);
    expect(await make(limited.fn).send(message)).toBe('enviado');

    const down = countingFetch(['red', 'red']);
    expect(await make(down.fn).send(message)).toBe('error');
    expect(down.calls()).toBe(2);

    const rejected = countingFetch([400, 201]);
    expect(await make(rejected.fn).send(message)).toBe('error');
    expect(rejected.calls()).toBe(1);
  });

  it('PR-107-008 · el tiempo máximo corta una llamada colgada; el log no contiene la llave ni el correo completo, solo el dominio [CO-7, S16]', async () => {
    const lines: string[] = [];
    const logger = { ...nullLogger, warn: (...args: unknown[]) => { lines.push(JSON.stringify(args)); } } as unknown as Logger;
    const hang = ((_url: unknown, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('timeout', 'TimeoutError')));
    })) as unknown as typeof fetch;
    const started = Date.now();
    expect(await make(hang, logger, 30).send(message)).toBe('error');
    expect(Date.now() - started).toBeLessThan(2000);
    const log = lines.join('\n');
    expect(log).toContain('ejemplo.do');
    expect(log).not.toMatch(/CANARIO|xkeysib|ana@ejemplo|Texto/);
  });
});
