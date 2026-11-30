import type { DeliveryStatus, PushMessage, PushService, PushTransport } from '../../domain/notifications/ports.js';
import type { Devices } from '../../domain/notifications/repositories/devices.js';
import type { Logger } from '../../shared/log.js';

export interface DevicePushDeps {
  devices: Devices;
  transport: PushTransport;
  logger: Logger;
}

/**
 * `PushService` sobre los dispositivos registrados (CO-6, DC-8, DC-13): envía el aviso a todos los dispositivos del
 * destinatario y devuelve el estado de envío para `estado_envio`:
 *   · `enviado`   al menos un dispositivo lo recibió;
 *   · `sin_canal` el destinatario no tiene dispositivos (o todos eran inválidos y se borraron);
 *   · `error`     había dispositivos y todos fallaron por otra causa.
 * Un token que Firebase declara inválido se borra. Nunca lanza: un fallo de aviso no bloquea la operación de negocio.
 */
export function createDevicePush(deps: DevicePushDeps): PushService {
  return {
    async send(message: PushMessage): Promise<DeliveryStatus> {
      try {
        const tokens = await deps.devices.tokensOf(message.recipient);
        if (tokens.length === 0) return 'sin_canal';
        const payload = { title: message.title, body: message.body, ...(message.data ? { data: message.data } : {}) };
        const results = await Promise.all(tokens.map(async (token) => ({ token, result: await deps.transport.send(token, payload) })));
        const sent = results.filter((r) => r.result === 'sent').map((r) => r.token);
        const invalid = results.filter((r) => r.result === 'invalid_token').map((r) => r.token);
        for (const token of invalid) await deps.devices.removeInvalid(token);
        if (sent.length > 0) {
          await deps.devices.touch(sent);
          return 'enviado';
        }
        return results.some((r) => r.result === 'failed') ? 'error' : 'sin_canal';
      } catch (err) {
        deps.logger.warn({ err, channel: 'push' }, 'push dispatch failed');
        return 'error';
      }
    },
  };
}
