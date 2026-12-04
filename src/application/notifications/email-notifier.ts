import type { DeliveryStatus, EmailService } from '../../domain/notifications/ports.js';
import type { EmailContact, EmailContacts } from '../../domain/notifications/repositories/email-contacts.js';
import type { NotificationRecipients, Recipient } from '../../domain/notifications/repositories/notifications.js';
import type { NotificationEvent, NotificationPreferences } from '../../domain/notifications/repositories/preferences.js';
import type { Logger } from '../../shared/log.js';
import type { DomainEvent } from './contract.js';
import { renderEmail, type EmailTemplate } from './email-templates.js';

export interface EmailNotifierDeps {
  email: EmailService;
  contacts: EmailContacts;
  recipients: Pick<NotificationRecipients, 'booking' | 'ticket'>;
  preferences: Pick<NotificationPreferences, 'stored'>;
  logger: Logger;
}

/** Un correo por enviar: a quién va y su plantilla. */
interface Mail {
  to: EmailContact;
  template: EmailTemplate;
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Correos del backend (CO-7, DC-12): reserva confirmada, reserva cancelada con su reembolso, ticket respondido,
 * empresa certificada o rechazada y verificación del personal aprobada o rechazada. Sin publicidad. Los correos de
 * cuenta (confirmación y recuperación) los envía Supabase Auth.
 *
 * El hogar que silenció un tipo de aviso tampoco recibe su correo (mismas preferencias del §7.3). Nunca lanza: el
 * correo no bloquea ni revierte la operación de negocio. No se reintenta por la outbox porque repetir el evento
 * duplicaría las notificaciones; el reintento corto vive en el adaptador.
 */
export function createEmailNotifier(deps: EmailNotifierDeps): (event: DomainEvent) => Promise<void> {
  const contactOf = (recipient: Recipient) => deps.contacts.contactOf(recipient);

  /** Si el hogar silenció este tipo de aviso, no se le escribe. */
  async function muted(householdId: string, event: NotificationEvent): Promise<boolean> {
    return (await deps.preferences.stored(householdId))[event] === false;
  }

  async function mailsFor(e: DomainEvent): Promise<Mail[]> {
    const id = e.aggregateId;
    switch (e.eventType) {
      case 'reserva_confirmada': {
        const b = await deps.recipients.booking(id);
        if (!b || (await muted(b.householdId, e.eventType))) return [];
        const to = await contactOf({ type: 'usuario', id: b.householdId });
        return to ? [{ to, template: { kind: 'reserva_confirmada', name: to.firstName, code: b.code } }] : [];
      }
      case 'reserva_cancelada': {
        const b = await deps.recipients.booking(id);
        if (!b || (await muted(b.householdId, e.eventType))) return [];
        const to = await contactOf({ type: 'usuario', id: b.householdId });
        if (!to) return [];
        return [{ to, template: { kind: 'reserva_cancelada', name: to.firstName, code: b.code, refundCents: await deps.contacts.refundedCents(id) } }];
      }
      case 'ticket_respondido': {
        const t = await deps.recipients.ticket(id);
        if (!t) return [];
        if (t.householdId) {
          if (await muted(t.householdId, e.eventType)) return [];
          const to = await contactOf({ type: 'usuario', id: t.householdId });
          return to ? [{ to, template: { kind: 'ticket_respondido', name: to.firstName, code: t.code } }] : [];
        }
        const to = t.managerId ? await contactOf({ type: 'responsable', id: t.managerId }) : null;
        return to ? [{ to, template: { kind: 'ticket_respondido', name: to.firstName, code: t.code } }] : [];
      }
      case 'empresa_certificada':
      case 'empresa_rechazada': {
        const kind = e.eventType;
        return (await deps.contacts.managersOf(id)).map((to) => ({ to, template: { kind, name: to.firstName } }));
      }
      case 'personal_aprobado':
      case 'personal_rechazado': {
        const kind = e.eventType;
        const to = await contactOf({ type: 'personal', id });
        return to ? [{ to, template: { kind, name: to.firstName } }] : [];
      }
      default:
        return [];
    }
  }

  return async (e) => {
    try {
      for (const mail of await mailsFor(e)) {
        if (!EMAIL_SHAPE.test(mail.to.email)) continue; // cuenta anonimizada o correo inválido
        const content = renderEmail(mail.template);
        let state: DeliveryStatus;
        try {
          state = await deps.email.send({ for: mail.to.email, ...(mail.to.firstName ? { forName: mail.to.firstName } : {}), ...content });
        } catch (err) {
          deps.logger.warn({ err, eventType: e.eventType }, 'email failed');
          state = 'error';
        }
        if (state !== 'enviado') deps.logger.info({ channel: 'email', eventType: e.eventType, state }, 'email not sent');
      }
    } catch (err) {
      deps.logger.warn({ err, eventType: e.eventType }, 'email planning failed');
    }
  };
}
