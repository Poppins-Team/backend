import type { RequestHandler } from 'express';
import { capabilitiesOf, type OwnProfileView, type ProfileService } from '../../../../application/identity/contract.js';
import { getActor } from '../../request-context.js';
import {
  adminProfileChangeSchema, profileChangeSchemaWithPhone, consentSchema, erasureRequestSchema,
} from '../../schemas/identity/me.schema.js';
import { parseBody } from '../../validation.js';
import { requestMeta } from './registration-controller.js';

/** DC-11: `GET /yo` muestra los valores del ER (el dominio los usa en inglés; se traducen solo aquí). */
const COMPANY_STATE = { pending: 'pendiente', certified: 'certificada', suspended: 'suspendida' } as const;
/** El estado de la cuenta usa el valor del ER de cada tabla: `activa` o `suspendida`; el responsable, `invitado`, `activo` o `suspendido`. */
const ACCOUNT_STATE = { active: 'activa', suspended: 'suspendida', invited: 'invitado' } as const;
const MANAGER_STATE = { active: 'activo', suspended: 'suspendido', invited: 'invitado' } as const;
const VERIFICATION_STATE = { pending: 'pendiente', verified: 'aprobada', rejected: 'rechazada' } as const;

/** Respuesta de `GET /yo` y `PATCH /yo`. */
export function toMeResponse(v: OwnProfileView) {
  return {
    rol: v.role, idPerfil: v.profileId, nombres: v.firstNames, apellidos: v.lastNames, correo: v.email, telefono: v.phone,
    fechaCreacion: v.createdAt.toISOString(),
    estadoCuenta: (v.role === 'responsable' ? MANAGER_STATE : ACCOUNT_STATE)[v.accountStatus],
    ...(v.company ? { empresa: { idEmpresa: v.company.companyId, nombreComercial: v.company.tradeName, estado: COMPANY_STATE[v.company.status] } } : {}),
    ...(v.verificationStatus ? { estadoVerificacion: VERIFICATION_STATE[v.verificationStatus] } : {}),
    ...(v.availability ? { estadoDisponibilidad: v.availability } : {}),
    ...(v.verificationNotes ? { observacionesVerificacion: v.verificationNotes } : {}),
    ...(v.policy ? { versionPoliticaVigente: v.policy.current, ...(v.policy.accepted ? { versionPoliticaAceptada: v.policy.accepted } : {}) } : {}),
    ...(v.level ? { nivel: v.level, capacidades: capabilitiesOf(v.level) } : {}),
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
      ? parseBody(adminProfileChangeSchema, req)
      : parseBody(profileChangeSchemaWithPhone, req);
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
    const b = parseBody(consentSchema, req);
    await profile.acceptPolicy(getActor(res), b.versionPolitica, requestMeta(req));
    res.status(204).end();
  };
}

export function requestErasureController(profile: ProfileService): RequestHandler {
  return async (req, res) => {
    const b = parseBody(erasureRequestSchema, req);
    const { ticketCode } = await profile.requestErasure(getActor(res), b.motivo);
    res.status(201).json({ codigoTicket: ticketCode });
  };
}
