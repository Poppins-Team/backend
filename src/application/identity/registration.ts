import { randomUUID } from 'node:crypto';
import type { FileStorage } from '../../domain/common/file-storage.js';
import type { FileInspector } from '../../domain/common/file-inspector.js';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import { passwordMeetsPolicy } from '../../domain/identity/account-policy.js';
import type { AuthAdmin } from '../../domain/identity/ports.js';
import type { Accounts } from '../../domain/identity/repositories/accounts.js';
import { Conflict, ValidationError, isAppError, Unauthenticated, Forbidden } from '../../shared/errors.js';
import { COMPANY_DOCUMENT_TYPES, type OpenCompanyVerification, type VerificationDocument } from '../administration/contract.js';
import type { EnqueueEvent } from '../audit/contract.js';
import type { RegisterPendingCompany, ResolveSector } from '../catalog/contract.js';
import type { RegistrationService } from './contract.js';

/**
 * Registro (CP2.4). Mismo patrón que el servicio de cuentas: Auth primero con `app_metadata`, archivos después, base
 * al final en una sola transacción (perfil + consentimiento, y para la empresa también su alta, la verificación y
 * el evento de la outbox), y compensación de Auth y de los archivos si algo falla.
 */
export interface RegistrationDeps {
  auth: AuthAdmin;
  accounts: Accounts;
  unitOfWork: UnitOfWork;
  storage: Pick<FileStorage, 'upload' | 'delete'>;
  fileInspector: FileInspector;
  registerPendingCompany: RegisterPendingCompany;
  openCompanyVerification: OpenCompanyVerification;
  enqueueEvent: EnqueueEvent;
  confirmEmailOnCreate: boolean;
  newId?: () => string;
  /** BACKEND-3 G2 (D-4): el sector del catálogo de un `idSector` en las zonas. */
  resolveSector?: ResolveSector;
}

const DOCUMENTS_BUCKET = 'documentos-verificacion' as const;
const notRegistered = () => new Conflict('No se pudo completar el registro con esos datos', 'registration_not_completed');
const weakPassword = () => new ValidationError('La contraseña debe tener al menos 8 caracteres, con letras y números', undefined, 'weak_password');

function isEmailConflict(e: unknown): boolean {
  return isAppError(e) && e.httpStatus === 409 && (e.code === 'email_in_use' || e.code === 'duplicate');
}

export function createRegistrationService(deps: RegistrationDeps): RegistrationService {
  const newId = deps.newId ?? randomUUID;

  async function createCredential(email: string, password: string, role: 'hogar' | 'responsable', profileId: string): Promise<string> {
    try {
      const { idAuth } = await deps.auth.create({
        email: email, password: password, confirmedEmail: deps.confirmEmailOnCreate, appMetadata: { rol: role, id_perfil: profileId },
      });
      return idAuth;
    } catch (e) {
      // RS-01: no se revela si el correo ya tiene cuenta.
      throw isEmailConflict(e) ? notRegistered() : e;
    }
  }

  return {
    async registerHousehold(input, meta) {
      if (!passwordMeetsPolicy(input.password)) throw weakPassword();
      const profileId = newId();
      const email = input.email.trim().toLowerCase();
      const authId = await createCredential(email, input.password, 'hogar', profileId);
      try {
        await deps.unitOfWork.run(async (tx) => {
          await deps.accounts.insertProfile({
            role: 'hogar', profileId, authId, email, firstNames: input.firstNames.trim(), lastNames: input.lastNames.trim(),
            ...(input.phone ? { phone: input.phone.trim() } : {}),
          }, tx);
          await deps.accounts.recordConsent({ authId, role: 'hogar', policyVersion: input.policyVersion, channel: 'app', ip: meta.ip }, tx);
        });
      } catch (e) {
        await deps.auth.delete(authId);
        throw isEmailConflict(e) ? notRegistered() : e;
      }
      return { profileId };
    },

    async completeGoogleHousehold(authId, input, meta) {
      const credential = await deps.auth.get(authId);
      if (!credential) throw new Unauthenticated();
      if (credential.appMetadata.rol || credential.appMetadata.id_perfil) {
        throw new Conflict('El registro de esta cuenta ya está completo', 'registration_already_complete');
      }
      // D-33: esta vía es solo para quien entró con Google; las demás cuentas nacen con su rol.
      if (!credential.providers.includes('google')) {
        throw new Forbidden('Esta vía es solo para cuentas de Google', 'provider_not_allowed');
      }
      const profileId = newId();
      const previous = { ...credential.appMetadata };
      await deps.auth.update(authId, { appMetadata: { ...previous, rol: 'hogar', id_perfil: profileId } });
      try {
        await deps.unitOfWork.run(async (tx) => {
          await deps.accounts.insertProfile({
            role: 'hogar', profileId, authId, email: credential.email.toLowerCase(),
            firstNames: input.firstNames.trim(), lastNames: input.lastNames.trim(),
            ...(input.phone ? { phone: input.phone.trim() } : {}),
          }, tx);
          await deps.accounts.recordConsent({ authId, role: 'hogar', policyVersion: input.policyVersion, channel: 'app', ip: meta.ip }, tx);
        });
      } catch (e) {
        await deps.auth.update(authId, { appMetadata: previous });
        throw isEmailConflict(e) ? notRegistered() : e;
      }
      return { profileId };
    },

    async registerCompany(input, documents, meta) {
      if (!passwordMeetsPolicy(input.manager.password)) throw weakPassword();
      // Los tres documentos de la empresa, uno de cada tipo (CP2.4).
      const types = documents.map((d) => d.type).sort();
      if (types.join() !== [...COMPANY_DOCUMENT_TYPES].sort().join()) {
        throw new ValidationError('Adjunte un documento de cada tipo: rnc, poliza y representante_legal', undefined, 'incomplete_documents');
      }
      // D-4: zonas por sector del catálogo o por texto; un sector inexistente o inactivo es 404 antes de crear nada.
      const zones = await Promise.all(input.zones.map(async (z) => {
        if (z.sectorId !== undefined) {
          if (!deps.resolveSector) throw new Error('resolveSector no configurado');
          const s = await deps.resolveSector(z.sectorId);
          return { zone: s.name, province: s.province, sectorId: s.sectorId };
        }
        if (z.zone === undefined || z.province === undefined) {
          throw new ValidationError('Indique la zona y la provincia, o idSector', { campos: [{ campo: 'zonas', problema: 'Obligatorio' }] }, 'validation_error');
        }
        return { zone: z.zone.trim(), province: z.province.trim(), sectorId: null };
      }));
      // Tipo real y sin metadatos, antes de crear nada (RS-16).
      const inspected = await Promise.all(documents.map(async (d) => ({ type: d.type, file: await deps.fileInspector.inspectDocument(d.content) })));

      const companyId = newId();
      const managerId = newId();
      const email = input.manager.email.trim().toLowerCase();
      const authId = await createCredential(email, input.manager.password, 'responsable', managerId);

      const uploaded: string[] = [];
      const compensate = async () => {
        if (uploaded.length > 0) await deps.storage.delete(DOCUMENTS_BUCKET, uploaded).catch(() => undefined);
        await deps.auth.delete(authId);
      };

      try {
        const verificationDocs: VerificationDocument[] = [];
        for (const { type, file } of inspected) {
          // Nombre aleatorio: la ruta no revela nada y no se puede adivinar (D-10).
          const storagePath = `empresas/${companyId}/${newId()}.${file.extension}`;
          await deps.storage.upload(DOCUMENTS_BUCKET, storagePath, file.content, file.mime);
          uploaded.push(storagePath);
          verificationDocs.push({ type, storagePath });
        }
        await deps.unitOfWork.run(async (tx) => {
          await deps.registerPendingCompany({
            companyId,
            legalName: input.company.legalName.trim(),
            tradeName: input.company.tradeName.trim(),
            rnc: input.company.rnc,
            businessEmail: input.company.businessEmail.trim().toLowerCase(),
            phone: input.company.phone.trim(),
            fiscalAddress: input.company.fiscalAddress.trim(),
            ...(input.company.description ? { description: input.company.description.trim() } : {}),
            zones,
          }, tx);
          await deps.accounts.insertProfile({
            role: 'responsable', profileId: managerId, authId, email, companyId,
            firstNames: input.manager.firstNames.trim(), lastNames: input.manager.lastNames.trim(),
            ...(input.manager.phone ? { phone: input.manager.phone.trim() } : {}),
          }, tx);
          await deps.openCompanyVerification(companyId, verificationDocs, tx);
          await deps.accounts.recordConsent({ authId, role: 'responsable', policyVersion: input.manager.policyVersion, channel: 'web', ip: meta.ip }, tx);
          await deps.enqueueEvent({ eventType: 'verificacion_pendiente', aggregate: 'empresa', aggregateId: companyId }, tx);
        });
      } catch (e) {
        await compensate();
        throw isEmailConflict(e) ? notRegistered() : e;
      }
      return { companyId, managerId };
    },
  };
}
