import type { Transaction } from '../../common/unit-of-work.js';

/** Enum `tipo_evento_notificacion` (9 del ER + 4 de D-40). */
export const NOTIFICATION_EVENTS = [
  'reserva_confirmada', 'personal_asignado', 'personal_en_camino', 'servicio_iniciado', 'servicio_completado',
  'pago_procesado', 'resena_recibida', 'ticket_respondido', 'incidencia_reportada',
  'reserva_cancelada', 'reembolso_procesado', 'ticket_abierto', 'verificacion_pendiente',
] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

/** Avisos de operación (B4, M-016): van a responsables y administradores; el hogar no los configura. */
export const OPERATIONAL_EVENTS = ['reserva_requiere_revision', 'ticket_sla_por_vencer'] as const;
export const NOTIFICATION_KINDS = [...NOTIFICATION_EVENTS, ...OPERATIONAL_EVENTS] as const;
/** Todo lo que se guarda en `notificacion.tipo_evento_notificacion`. */
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Preferencias de notificación del hogar (módulo notifications, mandato **LE**). Sin fila = activo (§7.3). */
export interface NotificationPreferences {
  /** Solo las filas guardadas; los tipos sin fila están activos. */
  stored(userId: string): Promise<Partial<Record<NotificationEvent, boolean>>>;
  upsert(userId: string, changes: readonly { event: NotificationEvent; active: boolean }[], tx: Transaction): Promise<void>;
}
