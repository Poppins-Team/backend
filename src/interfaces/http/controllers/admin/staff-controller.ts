import type { RequestHandler } from 'express';
import type { AdminCompaniesService, TeamService } from '../../../../application/company_operations/contract.js';
import { resourceId } from '../../params.js';
import { getActor, getAdminReason } from '../../request-context.js';
import { newStaffAdminSchema } from '../../schemas/admin/staff.schema.js';
import { parseBody } from '../../validation.js';
import type { CompanyScope } from '../company/company-scope.js';
import { toStaffDetail } from '../company/team-controller.js';
import { adminCompanyScope } from './companies-controller.js';

/**
 * BACKEND-3 G5: a nombre de la empresa del personal de `:id` (la de su zona; 404 `staff_not_found` si no existe). En
 * una escritura va el motivo que validó y quitó el middleware; en una lectura, vacío.
 */
export function adminStaffScope(svc: Pick<AdminCompaniesService, 'staffOnBehalf'>): CompanyScope {
  return {
    param: 'id',
    onBehalf: (req, res) => svc.staffOnBehalf(resourceId(req), req.method === 'GET' ? '' : getAdminReason(res)),
  };
}

/** El alta (JSON, sin contraseña ni documentos); lo demás reutiliza los controladores del equipo con el alcance. */
export function adminStaffController(svc: AdminCompaniesService, team: TeamService) {
  const company = adminCompanyScope(svc);

  const create: RequestHandler = async (req, res) => {
    const b = parseBody(newStaffAdminSchema, req);
    const onBehalf = await company.onBehalf(req, res);
    const staff = await team.createStaff(getActor(res), {
      firstNames: b.nombres, lastNames: b.apellidos, email: b.correo, policyVersion: b.versionPolitica,
      zoneId: b.idZona, categoryIds: b.categorias, schedule: b.horarios.map((h) => ({ day: h.dia, start: h.horaInicio, end: h.horaFin })),
    }, [], onBehalf);
    res.status(201).json({ ...toStaffDetail(staff), correoEnviado: staff.passwordSetupSent === true });
  };

  return { create };
}
