import type { PushRecipient, DeliveryStatus, PushService } from '../../domain/notifications/ports.js';
import type { NoticeRecipients, NoticeTarget, NotificationRecipients, Notifications, Recipient } from '../../domain/notifications/repositories/notifications.js';
import type { NotificationEvent, NotificationKind, NotificationPreferences } from '../../domain/notifications/repositories/preferences.js';
import type { Logger } from '../../shared/log.js';
import type { DomainEvent, Notify } from './contract.js';

export interface NotifyDeps {
  notifications: Notifications;
  recipients: NotificationRecipients;
  /** BACKEND-3 G7: sin él, un `aviso_administrador` no notifica a nadie. */
  notices?: Pick<NoticeRecipients, 'noticeRecipients'>;
  preferences: Pick<NotificationPreferences, 'stored'>;
  push: PushService;
  logger: Logger;
}

/** Un mensaje para un destinatario: título y texto, sin dirección ni montos (RS-17). */
interface Message {
  to: Recipient;
  title: string;
  body: string;
  /** Texto de la bandeja si no es `body` (la tabla no tiene columna de título). */
  inbox?: string;
}

/** BACKEND-3 G7: el destino de un aviso manual, tal como lo guarda la outbox; null si el payload no es válido. */
function noticeTarget(p: Record<string, unknown>): NoticeTarget | null {
  const id = typeof p.idDestino === 'string' ? p.idDestino : null;
  switch (p.destino) {
    case 'usuario': case 'responsable': case 'personal': case 'empresa':
      return id ? { type: p.destino, id } : null;
    case 'rol':
      return p.rol === 'hogar' || p.rol === 'responsable' || p.rol === 'personal' ? { type: 'rol', role: p.rol } : null;
    default:
      return null;
  }
}

/** Eventos cuyo agregado es una reserva: su aviso lleva `idReserva` para que la app abra la pantalla correcta (DC-13). */
const BOOKING_EVENTS: ReadonlySet<string> = new Set([
  'reserva_confirmada', 'pago_procesado', 'personal_asignado', 'personal_en_camino', 'servicio_iniciado',
  'servicio_completado', 'reserva_cancelada', 'reembolso_procesado', 'reserva_requiere_revision', 'reserva_reprogramada',
]);

/** Motivos de la marca de revisión (M-016), en palabras para el aviso. */
const REVIEW_REASON_TEXT: Readonly<Record<string, string>> = {
  sin_personal_24h: 'sigue sin personal asignado a menos de 24 horas del servicio',
  sin_recepcion_12h: 'el personal no ha confirmado la recepción a menos de 12 horas del servicio',
  sin_salida_30min: 'nadie salió hacia el servicio pasada la hora acordada',
  excede_duracion: 'el servicio se pasó de la duración estimada',
  personal_forzado: 'el personal asignado fue suspendido o eliminado por un administrador',
};

const household = (id: string): Recipient => ({ type: 'usuario', id });
const managers = (ids: readonly string[]): Recipient[] => ids.map((id) => ({ type: 'responsable', id }));
const admins = (ids: readonly string[]): Recipient[] => ids.map((id) => ({ type: 'administrador', id }));
const PUSH_TYPE: Readonly<Record<Recipient['type'], PushRecipient['type']>> = {
  usuario: 'usuario', responsable: 'responsable', personal: 'personal', administrador: 'administrador',
};

/**
 * `notificar(evento)` (CP7.1). Los destinatarios salen de §7.3; los textos son genéricos (código de reserva o de
 * ticket, nunca la dirección ni montos). El hogar puede silenciar un tipo: la fila se guarda igual con
 * `estado_envio = silenciado` (los demás roles siempre reciben el push).
 */
export function createNotify(deps: NotifyDeps): Notify {
  async function messagesFor(e: DomainEvent): Promise<{ event: NotificationKind; messages: Message[] } | null> {
    const id = e.aggregateId;
    switch (e.eventType) {
      case 'reserva_confirmada': {
        const b = await deps.recipients.booking(id);
        if (!b) return null;
        return { event: e.eventType, messages: [
          { to: household(b.householdId), title: 'Reserva confirmada', body: `Tu reserva ${b.code} está confirmada.` },
          ...managers(b.managerIds).map((to) => ({ to, title: 'Nueva reserva confirmada', body: `La reserva ${b.code} está confirmada: asigna personal.` })),
        ] };
      }
      case 'pago_procesado': {
        const b = await deps.recipients.booking(id);
        return b ? { event: e.eventType, messages: [{ to: household(b.householdId), title: 'Pago aprobado', body: `Recibimos el pago de tu reserva ${b.code}.` }] } : null;
      }
      case 'personal_asignado': {
        const b = await deps.recipients.booking(id);
        if (!b) return null;
        // DEC-03: al reasignar se avisa también a quien dejó de tener la reserva.
        const previous = typeof e.payload.idPersonalAnterior === 'string' ? e.payload.idPersonalAnterior : null;
        return { event: e.eventType, messages: [
          ...(b.staffId ? [{ to: { type: 'personal' as const, id: b.staffId }, title: 'Nueva asignación', body: `Te asignaron la reserva ${b.code}. Confirma la recepción.` }] : []),
          ...(previous && previous !== b.staffId ? [{ to: { type: 'personal' as const, id: previous }, title: 'Reserva reasignada', body: `La reserva ${b.code} pasó a otra persona del equipo.` }] : []),
          { to: household(b.householdId), title: 'Personal asignado', body: `Ya hay personal asignado a tu reserva ${b.code}.` },
        ] };
      }
      case 'personal_en_camino': {
        const b = await deps.recipients.booking(id);
        if (!b) return null;
        const eta = typeof e.payload.etaMinutos === 'number' ? ` Llega en unos ${e.payload.etaMinutos} minutos.` : '';
        return { event: e.eventType, messages: [{ to: household(b.householdId), title: 'Personal en camino', body: `El personal va en camino a tu reserva ${b.code}.${eta}` }] };
      }
      case 'servicio_iniciado':
      case 'servicio_completado': {
        const b = await deps.recipients.booking(id);
        if (!b) return null;
        const started = e.eventType === 'servicio_iniciado';
        const title = started ? 'Servicio iniciado' : 'Servicio completado';
        const text = started ? `Empezó el servicio de la reserva ${b.code}.` : `Terminó el servicio de la reserva ${b.code}.`;
        return { event: e.eventType, messages: [household(b.householdId), ...managers(b.managerIds)].map((to) => ({ to, title, body: text })) };
      }
      case 'resena_recibida': {
        const r = await deps.recipients.review(id);
        return r ? { event: e.eventType, messages: managers(r.managerIds).map((to) => ({ to, title: 'Nueva reseña', body: `Recibiste una reseña de la reserva ${r.bookingCode}.` })) } : null;
      }
      case 'ticket_respondido': {
        const t = await deps.recipients.ticket(id);
        if (!t) return null;
        const opener: Recipient | null = t.householdId ? household(t.householdId) : t.managerId ? { type: 'responsable', id: t.managerId } : null;
        return opener ? { event: e.eventType, messages: [{ to: opener, title: 'Ticket respondido', body: `Soporte respondió tu ticket ${t.code}.` }] } : null;
      }
      case 'incidencia_reportada': {
        const i = await deps.recipients.incident(id);
        if (!i) return null;
        const body = `El personal reportó una incidencia en la reserva ${i.bookingCode}.`;
        const ops = await deps.recipients.adminsByLevels(['operaciones', 'soporte']);
        return { event: e.eventType, messages: [...managers(i.managerIds), ...admins(ops)].map((to) => ({ to, title: 'Incidencia reportada', body })) };
      }
      case 'reserva_cancelada': {
        const b = await deps.recipients.booking(id);
        if (!b) return null;
        const body = `La reserva ${b.code} fue cancelada.`;
        const staff: Recipient[] = b.staffId ? [{ type: 'personal', id: b.staffId }] : [];
        return { event: e.eventType, messages: [household(b.householdId), ...managers(b.managerIds), ...staff].map((to) => ({ to, title: 'Reserva cancelada', body })) };
      }
      case 'reserva_reprogramada': {
        // BACKEND-3 G6 (D-3): se avisa al hogar, a la empresa y al personal. El enum `tipo_evento_notificacion` no tiene
        // un tipo propio (agregarlo exige una migración): el aviso se guarda como `reserva_confirmada` (Consultas para Randy).
        const b = await deps.recipients.booking(id);
        if (!b) return null;
        const previous = typeof e.payload.idPersonalAnterior === 'string' ? e.payload.idPersonalAnterior : null;
        const title = 'Reserva reprogramada';
        return { event: 'reserva_confirmada', messages: [
          { to: household(b.householdId), title, body: `Tu reserva ${b.code} cambió de fecha y hora. Revisa el nuevo horario en la app.` },
          ...managers(b.managerIds).map((to) => ({
            to, title, body: previous ? `La reserva ${b.code} se reprogramó y quedó sin personal: asigna de nuevo.` : `La reserva ${b.code} cambió de fecha y hora.`,
          })),
          ...(b.staffId ? [{ to: { type: 'personal' as const, id: b.staffId }, title, body: `La reserva ${b.code} cambió de fecha y hora.` }] : []),
          ...(previous && previous !== b.staffId ? [{ to: { type: 'personal' as const, id: previous }, title, body: `La reserva ${b.code} se reprogramó y ya no está asignada a ti.` }] : []),
        ] };
      }
      case 'reembolso_procesado': {
        const b = await deps.recipients.booking(id);
        return b ? { event: e.eventType, messages: [{ to: household(b.householdId), title: 'Reembolso procesado', body: `Procesamos un reembolso de tu reserva ${b.code}.` }] } : null;
      }
      case 'ticket_abierto': {
        const t = await deps.recipients.ticket(id);
        if (!t) return null;
        // Una solicitud de categoría nueva es del catálogo: también la ve operaciones (DEC-17).
        const support = await deps.recipients.adminsByLevels(t.type === 'solicitud_categoria' ? ['soporte', 'operaciones'] : ['soporte']);
        // Los responsables solo si el ticket es de una de sus reservas (y no lo abrió uno de ellos mismos).
        const owners = t.bookingManagerIds.filter((m) => m !== t.managerId);
        return { event: e.eventType, messages: [...admins(support), ...managers(owners)].map((to) => ({ to, title: 'Ticket abierto', body: `Se abrió el ticket ${t.code}.` })) };
      }
      case 'reserva_requiere_revision': {
        // DEC-06: avisa al responsable de la empresa y a operaciones; no cambia el estado de la reserva.
        const b = await deps.recipients.booking(id);
        if (!b) return null;
        const reason = typeof e.payload.motivo === 'string' ? REVIEW_REASON_TEXT[e.payload.motivo] : undefined;
        const body = `La reserva ${b.code} requiere revisión${reason ? `: ${reason}` : ''}.`;
        const ops = await deps.recipients.adminsByLevels(['operaciones']);
        return { event: e.eventType, messages: [...managers(b.managerIds), ...admins(ops)].map((to) => ({ to, title: 'Reserva por revisar', body })) };
      }
      case 'ticket_sla_por_vencer': {
        // DEC-07: un solo aviso por ticket, a operaciones y soporte.
        const t = await deps.recipients.ticket(id);
        if (!t) return null;
        const staff = await deps.recipients.adminsByLevels(['operaciones', 'soporte']);
        return { event: e.eventType, messages: admins(staff).map((to) => ({ to, title: 'Ticket por vencer', body: `El ticket ${t.code} vence en menos de 4 horas.` })) };
      }
      case 'verificacion_pendiente': {
        const ops = await deps.recipients.adminsByLevels(['operaciones']);
        const what = e.aggregate === 'personal' ? 'un personal' : 'una empresa';
        return { event: e.eventType, messages: admins(ops).map((to) => ({ to, title: 'Verificación pendiente', body: `Hay documentos de ${what} pendientes de verificación.` })) };
      }
      case 'aviso_administrador': {
        // BACKEND-3 G7: el título y el mensaje los escribió el administrador; la bandeja guarda los dos juntos.
        const target = noticeTarget(e.payload);
        const title = typeof e.payload.titulo === 'string' ? e.payload.titulo : null;
        const body = typeof e.payload.mensaje === 'string' ? e.payload.mensaje : null;
        if (!target || !title || !body || !deps.notices) return null;
        const to = await deps.notices.noticeRecipients(target);
        return { event: 'aviso_administrador', messages: to.map((r) => ({ to: r, title, body, inbox: `${title}: ${body}` })) };
      }
      default:
        // recepcion_confirmada, reembolso_requerido…: no son notificaciones de §7.3.
        return null;
    }
  }

  return async (e) => {
    const plan = await messagesFor(e);
    if (!plan || plan.messages.length === 0) return { notified: 0 };
    // Preferencias del hogar: una lectura por hogar destinatario (sin fila = activo).
    const muted = new Set<string>();
    for (const m of plan.messages) {
      if (m.to.type === 'usuario' && (await deps.preferences.stored(m.to.id))[plan.event as NotificationEvent] === false) muted.add(m.to.id);
    }
    for (const m of plan.messages) {
      const id = await deps.notifications.insert({ recipient: m.to, event: plan.event, message: m.inbox ?? m.body });
      let state: DeliveryStatus;
      if (m.to.type === 'usuario' && muted.has(m.to.id)) state = 'silenciado';
      else {
        try {
          state = await deps.push.send({ recipient: { type: PUSH_TYPE[m.to.type], id: m.to.id }, title: m.title, body: m.body, data: { tipo: plan.event, idNotificacion: id, ...(BOOKING_EVENTS.has(e.eventType) ? { idReserva: e.aggregateId } : {}) } });
        } catch (err) {
          // El puerto no debería lanzar; si lo hace, la notificación queda guardada con el error (nunca bloquea).
          deps.logger.warn({ err, eventType: plan.event }, 'push failed');
          state = 'error';
        }
      }
      await deps.notifications.setDeliveryState(id, state);
    }
    return { notified: plan.messages.length };
  };
}
