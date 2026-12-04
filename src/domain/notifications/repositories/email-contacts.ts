import type { Recipient } from './notifications.js';

/** A quién se le escribe: correo y nombre de pila. */
export interface EmailContact {
  email: string;
  firstName: string;
}

/**
 * Datos de contacto para los correos del backend (módulo notifications, mandato **L**): lectura cruzada, sin la
 * dirección ni datos de pago (DC-12).
 */
export interface EmailContacts {
  /** Correo y nombre del perfil; null si no existe o la cuenta fue anonimizada. */
  contactOf(recipient: Recipient): Promise<EmailContact | null>;
  /** Responsables de la empresa que no están suspendidos, para avisar la certificación o el rechazo. */
  managersOf(companyId: string): Promise<EmailContact[]>;
  /** Monto reembolsado de la reserva en centavos (0 si no hay pago o no hubo reembolso). */
  refundedCents(bookingId: string): Promise<number>;
}
