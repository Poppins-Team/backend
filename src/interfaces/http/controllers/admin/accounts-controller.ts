import type { Request, RequestHandler } from 'express';
import type { AccountRef, AdminAccountDetail, AdminAccountSummary, AdminAccountsService } from '../../../../application/identity/contract.js';

type Rol = AccountRef['role'];
import { NoEncontrado } from '../../../../shared/errors.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import {
  esquemaConsultaCuentas, esquemaCredencialesCuenta, esquemaNivelAdministrador, esquemaNuevoAdministrador,
} from '../../schemas/admin/accounts.schema.js';
import { esquemaSinDatos } from '../../schemas/admin/certification.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

const ROLES: readonly string[] = ['hogar', 'responsable', 'personal', 'administrador'];

/** `:rol` de la ruta; uno desconocido es una cuenta que no existe (404, RS-07). */
function roleParam(req: Request): Rol {
  const role = req.params.rol;
  if (typeof role !== 'string' || !ROLES.includes(role)) throw new NoEncontrado('Cuenta no encontrada', 'cuenta_no_encontrada');
  return role as Rol;
}

const toSummary = (a: AdminAccountSummary) => ({
  rol: a.role, id: a.profileId, nombres: a.firstNames, apellidos: a.lastNames, correo: a.email, estado: a.state, nivel: a.level,
  idEmpresa: a.companyId, empresa: a.companyName, fechaCreacion: a.createdAt.toISOString(),
});

const toDetail = (a: AdminAccountDetail) => ({
  ...toSummary(a),
  telefono: a.phone, totalReservas: a.bookingCount,
  tickets: a.tickets.map((t) => ({
    idTicket: t.ticketId, codigo: t.code, tipo: t.type, prioridad: t.priority, estado: t.state, idReserva: t.bookingId, fechaCreacion: t.createdAt.toISOString(),
  })),
  incidencias: a.incidents.map((i) => ({ idIncidencia: i.incidentId, idReserva: i.bookingId, tipo: i.type, estado: i.state, fechaCreacion: i.createdAt.toISOString() })),
});

type Handler = (svc: AdminAccountsService) => RequestHandler;

export const listAccountsController: Handler = (svc) => async (req, res) => {
  const q = parseQuery(esquemaConsultaCuentas, req);
  const p = await svc.list(getActor(res), {
    ...(q.rol ? { role: q.rol } : {}), ...(q.estado ? { state: q.estado } : {}), ...(q.q ? { q: q.q } : {}),
    ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
  });
  res.json({ elementos: p.items.map(toSummary), pagina: p.page, limite: p.limit, total: p.total });
};

export const getAccountController: Handler = (svc) => async (req, res) => {
  const role = roleParam(req);
  res.json(toDetail(await svc.get(getActor(res), role, resourceId(req))));
};

export const suspendAccountController: Handler = (svc) => async (req, res) => {
  const role = roleParam(req);
  const id = resourceId(req);
  parseBody(esquemaSinDatos, req);
  res.json(toDetail(await svc.suspend(getActor(res), role, id)));
};

export const reactivateAccountController: Handler = (svc) => async (req, res) => {
  const role = roleParam(req);
  const id = resourceId(req);
  parseBody(esquemaSinDatos, req);
  res.json(toDetail(await svc.reactivate(getActor(res), role, id)));
};

export const accountCredentialsController: Handler = (svc) => async (req, res) => {
  const role = roleParam(req);
  const id = resourceId(req);
  const b = parseBody(esquemaCredencialesCuenta, req);
  await svc.editCredentials(getActor(res), role, id, { ...(b.correo ? { email: b.correo } : {}), ...(b.contrasena ? { password: b.contrasena } : {}) });
  res.status(204).end();
};

export const removeAccountController: Handler = (svc) => async (req, res) => {
  const role = roleParam(req);
  const { outcome } = await svc.remove(getActor(res), role, resourceId(req));
  res.json({ resultado: outcome === 'deleted' ? 'eliminado' : 'anonimizado' });
};

export const createAdminController: Handler = (svc) => async (req, res) => {
  const b = parseBody(esquemaNuevoAdministrador, req);
  res.status(201).json(toDetail(await svc.createAdmin(getActor(res), {
    firstNames: b.nombres, lastNames: b.apellidos, email: b.correo, password: b.contrasena, level: b.nivel, policyVersion: b.versionPolitica,
  })));
};

export const changeAdminLevelController: Handler = (svc) => async (req, res) => {
  const id = resourceId(req);
  const b = parseBody(esquemaNivelAdministrador, req);
  res.json(toDetail(await svc.changeAdminLevel(getActor(res), id, b.nivel)));
};
