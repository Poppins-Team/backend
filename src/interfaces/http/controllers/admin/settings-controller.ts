import type { RequestHandler } from 'express';
import type { SettingsService, SettingsView } from '../../../../application/administration/contract.js';
import { getActor } from '../../request-context.js';
import { settingsChangeSchema } from '../../schemas/admin/settings.schema.js';
import { parseBody } from '../../validation.js';

const toResponse = (s: SettingsView) => ({
  comisionPorDefecto: s.defaultCommission, itbis: s.itbisRate, penalidadConfirmada: s.confirmedCancellationPenalty,
  penalidadEnCamino: s.enRouteCancellationPenalty, toleranciaPuntualidadMinutos: s.punctualityToleranceMinutes,
  slaHoras: s.slaHours, fechaActualizacion: s.updatedAt?.toISOString() ?? null,
});

/** `GET /admin/configuracion`: todos los niveles. */
export const getSettingsController = (svc: SettingsService): RequestHandler => async (_req, res) => {
  res.json(toResponse(await svc.view(getActor(res))));
};

/** `PATCH /admin/configuracion`: solo superadmin, sesión sensible. Aplica solo a operaciones nuevas. */
export const updateSettingsController = (svc: SettingsService): RequestHandler => async (req, res) => {
  const b = parseBody(settingsChangeSchema, req);
  res.json(toResponse(await svc.update(getActor(res), {
    ...(b.comisionPorDefecto !== undefined ? { defaultCommission: b.comisionPorDefecto } : {}),
    ...(b.itbis !== undefined ? { itbisRate: b.itbis } : {}),
    ...(b.penalidadConfirmada !== undefined ? { confirmedCancellationPenalty: b.penalidadConfirmada } : {}),
    ...(b.penalidadEnCamino !== undefined ? { enRouteCancellationPenalty: b.penalidadEnCamino } : {}),
    ...(b.toleranciaPuntualidadMinutos !== undefined ? { punctualityToleranceMinutes: b.toleranciaPuntualidadMinutos } : {}),
    ...(b.slaHoras ? { slaHours: b.slaHoras } : {}),
  })));
};
