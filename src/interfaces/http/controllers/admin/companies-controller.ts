import type { RequestHandler } from 'express';
import type { AdminCompaniesService, TeamService } from '../../../../application/company_operations/contract.js';
import type { CompanyManagementService } from '../../../../application/catalog/contract.js';
import { resourceId } from '../../params.js';
import { getActor, getAdminReason } from '../../request-context.js';
import { companyChangeSchema, inviteManagerAdminSchema, managerChangeSchema, newCompanySchema } from '../../schemas/admin/companies.schema.js';
import { parseBody } from '../../validation.js';
import type { CompanyScope } from '../company/company-scope.js';
import { toProfile } from '../company/company-controller.js';
import { toManager } from '../company/team-controller.js';
import { toDetail } from './accounts-controller.js';

/**
 * BACKEND-3 G4: a nombre de la empresa de `:id` (404 `company_not_found` si no existe). En una escritura va el motivo
 * que validó y quitó el middleware; en una lectura, vacío. `param` es el nombre del recurso hijo en la ruta.
 */
export function adminCompanyScope(svc: Pick<AdminCompaniesService, 'onBehalf'>, param = 'id'): CompanyScope {
  return {
    param,
    onBehalf: (req, res) => svc.onBehalf(resourceId(req), req.method === 'GET' ? '' : getAdminReason(res)),
  };
}

/** Lo propio del administrador; lo demás reutiliza los controladores de la empresa con `adminCompanyScope` (§3.1). */
export function adminCompaniesController(svc: AdminCompaniesService, management: CompanyManagementService, team: TeamService) {
  const scope = adminCompanyScope(svc);

  const create: RequestHandler = async (req, res) => {
    const b = parseBody(newCompanySchema, req);
    const r = await svc.create(getActor(res), {
      legalName: b.razonSocial, tradeName: b.nombreComercial, rnc: b.rnc, businessEmail: b.correoEmpresarial, phone: b.telefonoContacto,
      fiscalAddress: b.direccionFiscal, ...(b.descripcion ? { description: b.descripcion } : {}), sectorIds: b.idSectores,
      manager: {
        firstNames: b.responsable.nombres, lastNames: b.responsable.apellidos, email: b.responsable.correo,
        policyVersion: b.responsable.versionPolitica, ...(b.responsable.telefono ? { phone: b.responsable.telefono } : {}),
      },
    }, getAdminReason(res));
    res.status(201).json({ empresa: toProfile(r.profile), idResponsable: r.managerId, correoEnviado: r.passwordSetupSent });
  };

  /** Todo el perfil, también razón social, RNC, correo empresarial y dirección fiscal (G4.3). */
  const update: RequestHandler = async (req, res) => {
    const b = parseBody(companyChangeSchema, req);
    const onBehalf = await scope.onBehalf(req, res);
    res.json(toProfile(await management.updateProfile(getActor(res), {
      ...(b.razonSocial !== undefined ? { legalName: b.razonSocial } : {}),
      ...(b.rnc !== undefined ? { rnc: b.rnc } : {}),
      ...(b.correoEmpresarial !== undefined ? { businessEmail: b.correoEmpresarial.toLowerCase() } : {}),
      ...(b.direccionFiscal !== undefined ? { fiscalAddress: b.direccionFiscal } : {}),
      ...(b.nombreComercial !== undefined ? { tradeName: b.nombreComercial } : {}),
      ...(b.descripcion !== undefined ? { description: b.descripcion } : {}),
      ...(b.telefonoContacto !== undefined ? { phone: b.telefonoContacto } : {}),
      ...(b.banco !== undefined ? { bank: b.banco } : {}),
      ...(b.numeroCuenta !== undefined ? { accountNumber: b.numeroCuenta } : {}),
    }, onBehalf)));
  };

  /** Invitación sin contraseña (D-1): la persona la fija con el correo de recuperación. */
  const inviteManager: RequestHandler = async (req, res) => {
    const b = parseBody(inviteManagerAdminSchema, req);
    const onBehalf = await scope.onBehalf(req, res);
    const m = await team.inviteManager(getActor(res), {
      firstNames: b.nombres, lastNames: b.apellidos, email: b.correo, policyVersion: b.versionPolitica,
    }, onBehalf);
    res.status(201).json({ ...toManager(m), correoEnviado: m.passwordSetupSent === true });
  };

  const updateManager: RequestHandler = async (req, res) => {
    const id = resourceId(req);
    const b = parseBody(managerChangeSchema, req);
    res.json(toDetail(await svc.updateManager(getActor(res), id, {
      ...(b.nombres !== undefined ? { firstNames: b.nombres } : {}), ...(b.apellidos !== undefined ? { lastNames: b.apellidos } : {}),
      ...(b.telefono !== undefined ? { phone: b.telefono } : {}),
    }, getAdminReason(res))));
  };

  return { create, update, inviteManager, updateManager };
}
