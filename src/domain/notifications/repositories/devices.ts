import type { PushRecipient } from '../ports.js';

export type DevicePlatform = 'android' | 'ios';
export const DEVICE_PLATFORMS: readonly DevicePlatform[] = ['android', 'ios'];

/** Máximo de dispositivos por cuenta: al registrar uno más se borran los menos usados. */
export const MAX_DEVICES_PER_ACCOUNT = 10;

/**
 * Dispositivos para avisos push (módulo notifications, mandato **LE**, tabla técnica `interno.dispositivo`, DC-8).
 * Un token pertenece a una sola cuenta a la vez.
 */
export interface Devices {
  /** Registra el token para la cuenta; si ya existe (de esta u otra cuenta) lo reasigna y actualiza su último uso. */
  register(authId: string, token: string, platform: DevicePlatform): Promise<void>;
  /** Borra el token solo si es de esta cuenta. Devuelve si existía. */
  remove(authId: string, token: string): Promise<boolean>;
  /** Borra un token que el servicio de avisos declaró inválido. */
  removeInvalid(token: string): Promise<void>;
  /** Borra todos los dispositivos de la cuenta (`POST /yo/cerrar-sesiones`). */
  removeAllOf(authId: string): Promise<number>;
  /** Tokens de la cuenta del destinatario (vacío si no tiene cuenta o dispositivos). */
  tokensOf(recipient: PushRecipient): Promise<string[]>;
  /** Marca como usados los tokens a los que se envió un aviso. */
  touch(tokens: readonly string[]): Promise<void>;
}
