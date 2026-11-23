/** Valores de `estado_envio` (§7.3). */
export type EstadoEnvio = 'enviado' | 'silenciado' | 'sin_canal' | 'error';

export interface DestinatarioPush {
  tipo: 'usuario' | 'responsable' | 'personal' | 'administrador';
  id: string;
}

/** El texto de un push nunca lleva la dirección completa ni montos (RS-17). */
export interface MensajePush {
  destinatario: DestinatarioPush;
  titulo: string;
  cuerpo: string;
  datos?: Record<string, string>;
}

export interface MensajeCorreo {
  para: string;
  asunto: string;
  texto: string;
}

/**
 * Puertos `ServicioPush` y `ServicioCorreo` (§5.4, D-14). Nunca bloquean la operación de negocio: no lanzan;
 * devuelven el estado del envío.
 */
export interface ServicioPush {
  enviar(mensaje: MensajePush): Promise<EstadoEnvio>;
}

export interface ServicioCorreo {
  enviar(mensaje: MensajeCorreo): Promise<EstadoEnvio>;
}
