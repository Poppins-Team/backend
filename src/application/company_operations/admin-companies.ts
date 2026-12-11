import { randomUUID } from 'node:crypto';
import { NotFound } from '../../shared/errors.js';
import type { RecordAudit } from '../audit/contract.js';
import type { CompanyExists, CompanyManagementService, RegisterPendingCompany, ResolveSector } from '../catalog/contract.js';
import type { AccountService, AdminAccountsService, ProfileService, StaffCompany } from '../identity/contract.js';
import type { AdminCompaniesService } from './contract.js';

export interface AdminCompaniesDeps {
  accounts: Pick<AccountService, 'create'>;
  registerPendingCompany: RegisterPendingCompany;
  resolveSector: ResolveSector;
  companyExists: CompanyExists;
  /** BACKEND-3 G5. */
  staffCompany: StaffCompany;
  management: Pick<CompanyManagementService, 'getProfile'>;
  profile: Pick<ProfileService, 'updateOnBehalf'>;
  adminAccounts: Pick<AdminAccountsService, 'get'>;
  audit: RecordAudit;
  newId?: () => string;
}

/**
 * BACKEND-3 G4: empresas y responsables desde /admin. Ninguna regla se escribe dos veces (§3.1): el alta usa el
 * servicio de cuentas (credencial sin contraseña, perfil, consentimiento y bitácora) y crea la empresa `pendiente`
 * con sus zonas en la misma transacción, antes del perfil; si algo falla no queda ni empresa ni credencial. La
 * empresa queda pendiente de verificación como en el registro público: los tres documentos se suben después con
 * `POST /admin/empresas/{id}/verificacion/documentos`, que abre la verificación y avisa a operaciones.
 */
export function createAdminCompaniesService(deps: AdminCompaniesDeps): AdminCompaniesService {
  const newId = deps.newId ?? randomUUID;

  async function onBehalf(companyId: string, reason = '') {
    if (!(await deps.companyExists(companyId))) throw new NotFound('Empresa no encontrada', 'company_not_found');
    return { companyId, reason };
  }

  return {
    onBehalf,

    async staffOnBehalf(staffId, reason = '') {
      const companyId = await deps.staffCompany(staffId);
      if (!companyId) throw new NotFound('Personal no encontrado', 'staff_not_found');
      return { companyId, reason };
    },

    async create(actor, input, reason) {
      // D-4: un sector inexistente o inactivo es 404 antes de crear nada.
      const zones = await Promise.all([...new Set(input.sectorIds)].map(async (id) => {
        const s = await deps.resolveSector(id);
        return { zone: s.name, province: s.province, sectorId: s.sectorId };
      }));
      const companyId = newId();
      const company = {
        companyId, legalName: input.legalName.trim(), tradeName: input.tradeName.trim(), rnc: input.rnc,
        businessEmail: input.businessEmail.trim().toLowerCase(), phone: input.phone.trim(), fiscalAddress: input.fiscalAddress.trim(),
        ...(input.description ? { description: input.description.trim() } : {}), zones,
      };
      const created = await deps.accounts.create(actor, {
        role: 'responsable', companyId, email: input.manager.email, firstNames: input.manager.firstNames, lastNames: input.manager.lastNames,
        policyVersion: input.manager.policyVersion, ...(input.manager.phone ? { phone: input.manager.phone } : {}), reason,
        beforeProfile: async (tx) => {
          await deps.registerPendingCompany(company, tx);
          await deps.audit({
            actor, action: 'crear_empresa', entity: 'empresa', entityId: companyId, reason,
            newValue: JSON.stringify({
              razonSocial: company.legalName, rnc: company.rnc, nombreComercial: company.tradeName, correoEmpresarial: company.businessEmail,
              telefonoContacto: company.phone, direccionFiscal: company.fiscalAddress, idSectores: zones.map((z) => z.sectorId),
            }),
          }, tx);
        },
      });
      return {
        profile: await deps.management.getProfile(actor, { companyId, reason }),
        managerId: created.profileId,
        passwordSetupSent: created.passwordSetupSent === true,
      };
    },

    async updateManager(actor, managerId, changes, reason) {
      await deps.profile.updateOnBehalf(actor, 'responsable', { profileId: managerId, reason }, changes);
      return deps.adminAccounts.get(actor, 'responsable', managerId);
    },
  };
}
