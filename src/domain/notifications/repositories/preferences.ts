import type { Transaction } from '../../common/unit-of-work.js';

/** Enum `tipo_evento_notificacion` (9 del ER + 4 de D-40). */
export const NOTIFICATION_EVENTS = [
  'reserva_confirmada', 'personal_asignado', 'personal_en_camino', 'servicio_iniciado', 'servicio_completado',
  'pago_procesado', 'resena_recibida', 'ticket_respondido', 'incidencia_reportada',
  'reserva_cancelada', 'reembolso_procesado', 'ticket_abierto', 'verificacion_pendiente',
] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

/**
 * Avisos que el hogar no configura: los de operación (B4, M-016), que van a responsables y administradores, el aviso
 * manual del administrador (BACKEND-3 G7) y la reprogramación de una reserva (BACKEND-3 G8, M-023), que llegan siempre:
 * un cambio de fecha y hora no se puede silenciar.
 */
export const OPERATIONAL_EVENTS = ['reserva_requiere_revision', 'ticket_sla_por_vencer', 'aviso_administrador', 'reserva_reprogramada'] as const;
export const NOTIFICATION_KINDS = [...NOTIFICATION_EVENTS, ...OPERATIONAL_EVENTS] as const;
/** Todo lo que se guarda en `notificacion.tipo_evento_notificacion`. */
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Preferencias de notificación del hogar (módulo notifications, mandato **LE**). Sin fila = activo (§7.3). */
export interface NotificationPreferences {
  /** Solo las filas guardadas; los tipos sin fila están activos. */
  stored(userId: string): Promise<Partial<Record<NotificationEvent, boolean>>>;
  upsert(userId: string, changes: readonly { event: NotificationEvent; active: boolean }[], tx: Transaction): Promise<void>;
}
