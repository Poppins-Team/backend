import type { RequestHandler } from 'express';
import type { OwnProfileView, ProfileService } from '../../../../application/identity/contract.js';
import { getActor } from '../../request-context.js';
import {
  esquemaCambioPerfilAdministrador, esquemaCambioPerfilConTelefono, esquemaConsentimiento, esquemaSolicitudSupresion,
} from '../../schemas/identity/me.schema.js';
import { parseBody } from '../../validation.js';
import { requestMeta } from './registration-controller.js';

/** Respuesta de `GET /yo` y `PATCH /yo`. */
export function toMeResponse(v: OwnProfileView) {
  return {
    rol: v.role, idPerfil: v.profileId, nombres: v.firstNames, apellidos: v.lastNames, correo: v.email, telefono: v.phone,
    estadoCuenta: v.accountStatus,
    ...(v.company ? { empresa: { idEmpresa: v.company.companyId, nombreComercial: v.company.tradeName, estado: v.company.status } } : {}),
    ...(v.verificationStatus ? { estadoVerificacion: v.verificationStatus } : {}),
    ...(v.level ? { nivel: v.level } : {}),
  };
}

export function getMeController(profile: ProfileService): RequestHandler {
  return async (_req, res) => {
    res.json(toMeResponse(await profile.getOwn(getActor(res))));
  };
}

export function updateMeController(profile: ProfileService): RequestHandler {
  return async (req, res) => {
    const actor = getActor(res);
    // Lista blanca por rol: el administrador no tiene teléfono en su perfil.
    const b: { nombres?: string; apellidos?: string; telefono?: string | null } = actor.role === 'administrador'
      ? parseBody(esquemaCambioPerfilAdministrador, req)
      : parseBody(esquemaCambioPerfilConTelefono, req);
    const changes = {
      ...(b.nombres !== undefined ? { firstNames: b.nombres } : {}),
      ...(b.apellidos !== undefined ? { lastNames: b.apellidos } : {}),
      ...(b.telefono !== undefined ? { phone: b.telefono } : {}),
    };
    res.json(toMeResponse(await profile.updateOwn(actor, changes)));
  };
}

export function acceptPolicyController(profile: ProfileService): RequestHandler {
  return async (req, res) => {
    const b = parseBody(esquemaConsentimiento, req);
    await profile.acceptPolicy(getActor(res), b.versionPolitica, requestMeta(req));
    res.status(204).end();
  };
}

export function requestErasureController(profile: ProfileService): RequestHandler {
  return async (req, res) => {
    const b = parseBody(esquemaSolicitudSupresion, req);
    const { ticketCode } = await profile.requestErasure(getActor(res), b.motivo);
    res.status(201).json({ codigoTicket: ticketCode });
  };
}
