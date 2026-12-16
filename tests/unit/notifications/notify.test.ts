import { beforeEach, describe, expect, it } from 'vitest';
import { createNotificationService } from '../../../src/application/notifications/notification-service.js';
import { createNotify } from '../../../src/application/notifications/notify.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import type { DeliveryStatus, PushMessage } from '../../../src/domain/notifications/ports.js';
import type { NotificationRecord, Recipient } from '../../../src/domain/notifications/repositories/notifications.js';
import type { NotificationEvent, NotificationKind } from '../../../src/domain/notifications/repositories/preferences.js';
import { nullLogger } from '../../../src/shared/log.js';

/** `notificar` y las notificaciones propias (CP7.1) con dobles en memoria. */
interface Row { id: string; recipient: Recipient; event: NotificationKind; message: string; state: string | null; read: boolean }

let rows: Row[];
let pushes: PushMessage[];
let pushAnswer: DeliveryStatus | 'lanza';
let prefs: Map<string, Partial<Record<NotificationEvent, boolean>>>;

const BOOKING = { code: 'PP-ABC123', householdId: 'h-1', staffId: 's-1', managerIds: ['m-1', 'm-2'] };

function notify() {
  return createNotify({
    notifications: {
      insert: async (n) => { const id = `n-${rows.length + 1}`; rows.push({ id, ...n, state: null, read: false }); return id; },
      setDeliveryState: async (id, state) => { rows.find((r) => r.id === id)!.state = state; },
      listFor: async () => ({ items: [], total: 0, unread: 0 }),
      markRead: async () => false,
      markAllRead: async () => 0,
    },
    recipients: {
      booking: async (id) => (id === 'r-1' ? BOOKING : null),
      adminsByLevels: async (levels) => levels.flatMap((l) => (l === 'operaciones' ? ['a-ops'] : l === 'soporte' ? ['a-sop'] : [])),
      ticket: async (id) => (id === 't-1' ? { code: 'TK-AAAAAA', type: 'otro', householdId: 'h-1', managerId: null, bookingManagerIds: ['m-1'] } : null),
      review: async () => ({ bookingCode: BOOKING.code, managerIds: ['m-1'] }),
      incident: async () => ({ bookingCode: BOOKING.code, managerIds: ['m-1'] }),
    },
    preferences: { stored: async (id) => prefs.get(id) ?? {} },
    push: { send: async (m) => { if (pushAnswer === 'lanza') throw new Error('caído'); pushes.push(m); return pushAnswer; } },
    logger: nullLogger,
  });
}

const who = () => rows.map((r) => `${r.recipient.type}:${r.recipient.id}`).sort();

beforeEach(() => {
  rows = [];
  pushes = [];
  pushAnswer = 'enviado';
  prefs = new Map();
});

describe('notificar', () => {
  it('PR-71-001 · cada evento llega a los destinatarios de §7.3, una fila por destinatario [RF-09, §7.3]', async () => {
    const cases: [string, string, string, string[]][] = [
      ['reserva_confirmada', 'reserva', 'r-1', ['responsable:m-1', 'responsable:m-2', 'usuario:h-1']],
      ['pago_procesado', 'reserva', 'r-1', ['usuario:h-1']],
      ['personal_asignado', 'reserva', 'r-1', ['personal:s-1', 'usuario:h-1']],
      ['personal_en_camino', 'reserva', 'r-1', ['usuario:h-1']],
      ['servicio_completado', 'reserva', 'r-1', ['responsable:m-1', 'responsable:m-2', 'usuario:h-1']],
      ['resena_recibida', 'resena', 'rs-1', ['responsable:m-1']],
      ['ticket_respondido', 'ticket', 't-1', ['usuario:h-1']],
      ['incidencia_reportada', 'incidencia', 'i-1', ['administrador:a-ops', 'administrador:a-sop', 'responsable:m-1']],
      ['reserva_cancelada', 'reserva', 'r-1', ['personal:s-1', 'responsable:m-1', 'responsable:m-2', 'usuario:h-1']],
      ['reembolso_procesado', 'reserva', 'r-1', ['usuario:h-1']],
      ['ticket_abierto', 'ticket', 't-1', ['administrador:a-sop', 'responsable:m-1']],
      ['verificacion_pendiente', 'personal', 'p-1', ['administrador:a-ops']],
      // B4: reserva atrasada (responsables de la empresa y operaciones) y ticket por vencer (operaciones y soporte).
      ['reserva_requiere_revision', 'reserva', 'r-1', ['administrador:a-ops', 'responsable:m-1', 'responsable:m-2']],
      ['ticket_sla_por_vencer', 'ticket', 't-1', ['administrador:a-ops', 'administrador:a-sop']],
    ];
    for (const [eventType, aggregate, aggregateId, expected] of cases) {
      rows = [];
      const r = await notify()({ eventType, aggregate, aggregateId, payload: {} });
      expect(who(), eventType).toEqual(expected);
      expect(r.notified, eventType).toBe(expected.length);
      expect(rows.every((x) => x.event === eventType && x.state === 'enviado'), eventType).toBe(true);
    }
  });

  it('PR-134-010 · PB-14 · al reasignar, el personal anterior también recibe el aviso; sin personal anterior o si es el mismo, solo el nuevo y el hogar [DEC-03]', async () => {
    await notify()({ eventType: 'personal_asignado', aggregate: 'reserva', aggregateId: 'r-1', payload: { idPersonal: 's-1', idPersonalAnterior: 's-viejo', reasignacion: true } });
    expect(who()).toEqual(['personal:s-1', 'personal:s-viejo', 'usuario:h-1']);
    expect(rows.find((r) => r.recipient.id === 's-viejo')?.message).toContain(BOOKING.code);
    rows = [];
    await notify()({ eventType: 'personal_asignado', aggregate: 'reserva', aggregateId: 'r-1', payload: { idPersonal: 's-1', idPersonalAnterior: 's-1' } });
    expect(who()).toEqual(['personal:s-1', 'usuario:h-1']);
  });

  it('PR-134-011 · PB-17 · el aviso de revisión dice el motivo en palabras y nunca la dirección ni montos [DEC-06, RS-17]', async () => {
    await notify()({ eventType: 'reserva_requiere_revision', aggregate: 'reserva', aggregateId: 'r-1', payload: { motivo: 'sin_personal_24h' } });
    expect(rows[0]?.message).toBe('La reserva PP-ABC123 requiere revisión: sigue sin personal asignado a menos de 24 horas del servicio.');
    expect(pushes[0]?.data).toMatchObject({ tipo: 'reserva_requiere_revision', idReserva: 'r-1' });
  });

  it('PR-71-002 · con el tipo silenciado por el hogar la notificación existe con estado silenciado y sin push; los responsables reciben igual; los otros tipos siguen activos [RF-09, CP7.1]', async () => {
    prefs.set('h-1', { reserva_confirmada: false });
    await notify()({ eventType: 'reserva_confirmada', aggregate: 'reserva', aggregateId: 'r-1', payload: {} });
    expect(rows.find((r) => r.recipient.id === 'h-1')).toMatchObject({ state: 'silenciado' });
    expect(pushes.map((p) => p.recipient.id).sort()).toEqual(['m-1', 'm-2']);
    rows = [];
    pushes = [];
    await notify()({ eventType: 'pago_procesado', aggregate: 'reserva', aggregateId: 'r-1', payload: {} });
    expect(rows).toEqual([expect.objectContaining({ state: 'enviado' })]);
    expect(pushes).toHaveLength(1);
  });

  it('PR-71-003 · el push no lleva montos ni la dirección aunque el evento los traiga; un push que falla queda guardado con estado error [RS-17, CP7.1]', async () => {
    await notify()({ eventType: 'reembolso_procesado', aggregate: 'reserva', aggregateId: 'r-1', payload: { montoCentavos: 123_456, calle: 'Calle Falsa 123' } });
    await notify()({ eventType: 'personal_en_camino', aggregate: 'reserva', aggregateId: 'r-1', payload: { etaMinutos: 20 } });
    for (const p of pushes) {
      const text = `${p.title} ${p.body} ${JSON.stringify(p.data)}`;
      expect(text).not.toMatch(/123456|1234\.56|1\.234|RD\$|Calle Falsa/);
    }
    expect(pushes[1]!.body).toContain('20 minutos');
    pushAnswer = 'lanza';
    rows = [];
    await notify()({ eventType: 'pago_procesado', aggregate: 'reserva', aggregateId: 'r-1', payload: {} });
    expect(rows).toEqual([expect.objectContaining({ state: 'error' })]);
  });

  it('PR-71-004 · un evento sin destinatarios en §7.3 o de una reserva que ya no existe no notifica a nadie [CP7.1]', async () => {
    expect(await notify()({ eventType: 'recepcion_confirmada', aggregate: 'reserva', aggregateId: 'r-1', payload: {} })).toEqual({ notified: 0 });
    expect(await notify()({ eventType: 'reembolso_requerido', aggregate: 'reserva', aggregateId: 'r-1', payload: {} })).toEqual({ notified: 0 });
    expect(await notify()({ eventType: 'reserva_confirmada', aggregate: 'reserva', aggregateId: 'r-x', payload: {} })).toEqual({ notified: 0 });
    expect(rows).toEqual([]);
  });
});

describe('notificaciones propias', () => {
  it('PR-71-005 · cada rol lee y marca solo las suyas (la FK de su rol); una ajena es 404 [RS-07, S3]', async () => {
    const calls: Recipient[] = [];
    const svc = createNotificationService({
      notifications: {
        insert: async () => 'x', setDeliveryState: async () => undefined,
        listFor: async (r) => { calls.push(r); return { items: [] as NotificationRecord[], total: 0, unread: 0 }; },
        markRead: async (r, id) => { calls.push(r); return r.id === 'p-1' && id === 'n-1'; },
        markAllRead: async (r) => { calls.push(r); return 3; },
      },
    });
    const actor = (role: ActorContext['role']): ActorContext => ({ authId: 'a', role, profileId: 'p-1', aal: 'aal1', accountStatus: 'active' });
    await svc.list(actor('hogar'), {});
    await svc.list(actor('responsable'), {});
    await svc.markRead(actor('personal'), 'n-1');
    expect(await svc.markAllRead(actor('administrador'))).toEqual({ updated: 3 });
    expect(calls.map((c) => c.type)).toEqual(['usuario', 'responsable', 'personal', 'administrador']);
    await expect(svc.markRead(actor('hogar'), 'n-ajena')).rejects.toMatchObject({ httpStatus: 404, code: 'notification_not_found' });
  });
});
