import type { NotificationKind } from './preferences.js';

/** A quién va una notificación: exactamente una de las cuatro FK de `notificacion` (CHECK del ER). */
export type RecipientType = 'usuario' | 'responsable' | 'personal' | 'administrador';

export interface Recipient {
  type: RecipientType;
  id: string;
}

export interface NotificationRecord {
  notificationId: string;
  event: NotificationKind;
  message: string;
  read: boolean;
  deliveryState: string | null;
  createdAt: Date;
}

/** Notificaciones persistidas (módulo notifications, mandato **LE**, CP7.1). Toda lectura y escritura lleva su destinatario (RS-07). */
export interface Notifications {
  insert(n: { recipient: Recipient; event: NotificationKind; message: string }): Promise<string>;
  setDeliveryState(notificationId: string, state: string): Promise<void>;
  /**
   * Las del destinatario, las no leídas primero y después las más recientes. `read` filtra la página y `total`;
   * `unread` cuenta siempre todas las no leídas de la cuenta, sin importar el filtro.
   */
  listFor(recipient: Recipient, page: { limit: number; offset: number; read?: boolean }): Promise<{ items: NotificationRecord[]; total: number; unread: number }>;
  /** False si no existe o es de otro destinatario. */
  markRead(recipient: Recipient, notificationId: string): Promise<boolean>;
  markAllRead(recipient: Recipient): Promise<number>;
}

/** Datos para resolver los destinatarios de un evento (§7.3). Nunca la dirección ni montos (RS-17). */
export interface BookingParties {
  code: string;
  householdId: string;
  staffId: string | null;
  /** Responsables activos de la empresa de la reserva. */
  managerIds: string[];
}

/**
 * BACKEND-3 G7: a quién va un aviso manual del administrador: una cuenta (hogar, responsable o personal), los
 * responsables activos de una empresa, o todas las cuentas activas de un rol.
 */
export type NoticeTarget =
  | { type: 'usuario' | 'responsable' | 'personal' | 'empresa'; id: string }
  | { type: 'rol'; role: 'hogar' | 'responsable' | 'personal' };

/** Lecturas para resolver destinatarios (módulo notifications, mandato **L**). */
export interface NotificationRecipients {
  booking(bookingId: string): Promise<BookingParties | null>;
  /** Administradores con credencial de esos niveles. */
  adminsByLevels(levels: readonly string[]): Promise<string[]>;
  ticket(ticketId: string): Promise<{ code: string; type: string; householdId: string | null; managerId: string | null; bookingManagerIds: string[] } | null>;
  review(reviewId: string): Promise<{ bookingCode: string; managerIds: string[] } | null>;
  incident(incidentId: string): Promise<{ bookingCode: string; managerIds: string[] } | null>;
}

/** BACKEND-3 G7: destinatarios de los avisos manuales (módulo notifications, mandato **L**). */
export interface NoticeRecipients {
  /** False si la cuenta o la empresa no existe (un rol siempre existe). */
  noticeTargetExists(target: NoticeTarget): Promise<boolean>;
  /**
   * BACKEND-3 G7: los destinatarios del aviso. Una cuenta indicada recibe el aviso aunque esté suspendida; una empresa,
   * sus responsables activos; un rol, sus cuentas activas con credencial.
   */
  noticeRecipients(target: NoticeTarget): Promise<Recipient[]>;
}
