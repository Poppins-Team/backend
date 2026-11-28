/** Valores de `estado_envio` (§7.3). */
export type DeliveryStatus = 'enviado' | 'silenciado' | 'sin_canal' | 'error';

export interface PushRecipient {
  type: 'usuario' | 'responsable' | 'personal' | 'administrador';
  id: string;
}

/** El texto de un push nunca lleva la dirección completa ni montos (RS-17). */
export interface PushMessage {
  recipient: PushRecipient;
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface EmailMessage {
  for: string;
  subject: string;
  text: string;
}

/**
 * Puertos `PushService` y `EmailService` (§5.4, D-14). Nunca bloquean la operación de negocio: no lanzan;
 * devuelven el estado del envío.
 */
export interface PushService {
  send(message: PushMessage): Promise<DeliveryStatus>;
}

export interface EmailService {
  send(message: EmailMessage): Promise<DeliveryStatus>;
}
