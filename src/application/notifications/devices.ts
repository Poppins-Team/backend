import type { ActorContext } from '../../domain/identity/actor.js';
import type { Devices, DevicePlatform } from '../../domain/notifications/repositories/devices.js';
import type { DeviceService } from './contract.js';

export interface DeviceServiceDeps {
  devices: Devices;
}

/**
 * Dispositivos propios (CO-6): cualquier rol con sesión registra y borra solo los suyos. Un token ya registrado por
 * otra cuenta pasa a la cuenta actual (el teléfono cambió de dueño).
 */
export function createDeviceService(deps: DeviceServiceDeps): DeviceService {
  return {
    async register(actor: ActorContext, input: { token: string; platform: DevicePlatform }) {
      await deps.devices.register(actor.authId, input.token, input.platform);
    },
    async remove(actor: ActorContext, token: string) {
      await deps.devices.remove(actor.authId, token);
    },
    async removeAllOf(authId: string) {
      await deps.devices.removeAllOf(authId);
    },
  };
}
