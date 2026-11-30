import { z } from 'zod';
import { DEVICE_PLATFORMS } from '../../../../application/notifications/contract.js';

/** Registro de un dispositivo para push (CO-6, DC-8). El piloto es solo Android; `ios` queda aceptado para después. */
export const registerDeviceSchema = z
  .strictObject({
    token: z.string().trim().min(1).max(4096).describe('Token nativo de FCM del dispositivo'),
    plataforma: z.enum(DEVICE_PLATFORMS as [string, ...string[]]),
  })
  .meta({ id: 'RegistrarDispositivo' });

/** Token en la ruta de `DELETE /dispositivos/{token}`. */
export const deviceTokenParamSchema = z.strictObject({ token: z.string().trim().min(1).max(4096) });
