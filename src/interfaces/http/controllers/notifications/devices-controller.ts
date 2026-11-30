import type { Request, RequestHandler } from 'express';
import type { DevicePlatform, DeviceService } from '../../../../application/notifications/contract.js';
import { getActor } from '../../request-context.js';
import { deviceTokenParamSchema, registerDeviceSchema } from '../../schemas/notifications/devices.schema.js';
import { parseBody } from '../../validation.js';

/** `POST /dispositivos`: registra o refresca el token del dispositivo (idempotente). */
export function registerDeviceController(svc: DeviceService): RequestHandler {
  return async (req, res) => {
    const body = parseBody(registerDeviceSchema, req);
    await svc.register(getActor(res), { token: body.token, platform: body.plataforma as DevicePlatform });
    res.status(204).end();
  };
}

/** `DELETE /dispositivos/{token}`: borra el token propio (idempotente). */
export function removeDeviceController(svc: DeviceService): RequestHandler {
  return async (req, res) => {
    const { token } = parseBody(deviceTokenParamSchema, { body: { token: req.params.token } } as Request);
    await svc.remove(getActor(res), token);
    res.status(204).end();
  };
}
