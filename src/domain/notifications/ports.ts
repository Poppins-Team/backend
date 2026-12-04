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
  /** Nombre de quien recibe (opcional). */
  forName?: string;
  subject: string;
  text: string;
  /** HTML simple; si falta, solo va el texto. */
  html?: string;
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

/** Un aviso hacia un solo dispositivo. `data` solo lleva textos cortos: nunca montos ni la dirección (RS-17). */
export interface DevicePushMessage {
  title: string;
  body: string;
  data?: Record<string, string>;
}

/**
 * Resultado de enviar a un token: `invalid_token` si el servicio responde que no existe o ya no es válido (se borra el
 * dispositivo); `failed` ante cualquier otro fallo (red, tiempo, credenciales).
 */
export type PushTransportResult = 'sent' | 'invalid_token' | 'failed';

/** Puerto de transporte hacia el servicio de avisos (Firebase Cloud Messaging). Nunca lanza. */
export interface PushTransport {
  send(token: string, message: DevicePushMessage): Promise<PushTransportResult>;
}
