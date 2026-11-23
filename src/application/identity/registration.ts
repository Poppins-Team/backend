import { randomUUID } from 'node:crypto';
import type { AlmacenArchivos } from '../../domain/common/file-storage.js';
import type { FileInspector } from '../../domain/common/file-inspector.js';
import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import { passwordMeetsPolicy } from '../../domain/identity/account-policy.js';
import type { AdministradorAuth } from '../../domain/identity/ports.js';
import type { Accounts } from '../../domain/identity/repositories/accounts.js';
import { Conflicto, ErrorValidacion, esErrorAplicacion, NoAutenticado, Prohibido } from '../../shared/errors.js';
import { COMPANY_DOCUMENT_TYPES, type OpenCompanyVerification, type VerificationDocument } from '../administration/contract.js';
import type { EnqueueEvent } from '../audit/contract.js';
import type { RegisterPendingCompany } from '../catalog/contract.js';
import type { RegistrationService } from './contract.js';

/**
 * Registro (CP2.4). Mismo patrón que el servicio de cuentas: Auth primero con `app_metadata`, archivos después, base
 * al final en una sola transacción (perfil + consentimiento, y para la empresa también su alta, la verificación y
 * el evento de la outbox), y compensación de Auth y de los archivos si algo falla.
 */
export interface RegistrationDeps {
  auth: AdministradorAuth;
  accounts: Accounts;
  unitOfWork: UnidadDeTrabajo;
  storage: Pick<AlmacenArchivos, 'subir' | 'eliminar'>;
  fileInspector: FileInspector;
  registerPendingCompany: RegisterPendingCompany;
  openCompanyVerification: OpenCompanyVerification;
  enqueueEvent: EnqueueEvent;
  confirmEmailOnCreate: boolean;
  newId?: () => string;
}

const DOCUMENTS_BUCKET = 'documentos-verificacion' as const;
const notRegistered = () => new Conflicto('No se pudo completar el registro con esos datos', 'registro_no_completado');
const weakPassword = () => new ErrorValidacion('La contraseña debe tener al menos 8 caracteres, con letras y números', undefined, 'contrasena_debil');

function isEmailConflict(e: unknown): boolean {
  return esErrorAplicacion(e) && e.estadoHttp === 409 && (e.codigo === 'correo_en_uso' || e.codigo === 'duplicado');
}

export function createRegistrationService(deps: RegistrationDeps): RegistrationService {
  const newId = deps.newId ?? randomUUID;

  async function createCredential(email: string, password: string, role: 'hogar' | 'responsable', profileId: string): Promise<string> {
    try {
      const { idAuth } = await deps.auth.crear({
        correo: email, contrasena: password, correoConfirmado: deps.confirmEmailOnCreate, appMetadata: { rol: role, id_perfil: profileId },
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
        await deps.unitOfWork.ejecutar(async (tx) => {
          await deps.accounts.insertProfile({
            role: 'hogar', profileId, authId, email, firstNames: input.firstNames.trim(), lastNames: input.lastNames.trim(),
            ...(input.phone ? { phone: input.phone.trim() } : {}),
          }, tx);
          await deps.accounts.recordConsent({ authId, role: 'hogar', policyVersion: input.policyVersion, channel: 'app', ip: meta.ip }, tx);
        });
      } catch (e) {
        await deps.auth.eliminar(authId);
        throw isEmailConflict(e) ? notRegistered() : e;
      }
      return { profileId };
    },

    async completeGoogleHousehold(authId, input, meta) {
      const credential = await deps.auth.obtener(authId);
      if (!credential) throw new NoAutenticado();
      if (credential.appMetadata.rol || credential.appMetadata.id_perfil) {
        throw new Conflicto('El registro de esta cuenta ya está completo', 'registro_ya_completo');
      }
      // D-33: esta vía es solo para quien entró con Google; las demás cuentas nacen con su rol.
      if (!credential.proveedores.includes('google')) {
        throw new Prohibido('Esta vía es solo para cuentas de Google', 'proveedor_no_permitido');
      }
      const profileId = newId();
      const previous = { ...credential.appMetadata };
      await deps.auth.actualizar(authId, { appMetadata: { ...previous, rol: 'hogar', id_perfil: profileId } });
      try {
        await deps.unitOfWork.ejecutar(async (tx) => {
          await deps.accounts.insertProfile({
            role: 'hogar', profileId, authId, email: credential.correo.toLowerCase(),
            firstNames: input.firstNames.trim(), lastNames: input.lastNames.trim(),
            ...(input.phone ? { phone: input.phone.trim() } : {}),
          }, tx);
          await deps.accounts.recordConsent({ authId, role: 'hogar', policyVersion: input.policyVersion, channel: 'app', ip: meta.ip }, tx);
        });
      } catch (e) {
        await deps.auth.actualizar(authId, { appMetadata: previous });
        throw isEmailConflict(e) ? notRegistered() : e;
      }
      return { profileId };
    },

    async registerCompany(input, documents, meta) {
      if (!passwordMeetsPolicy(input.manager.password)) throw weakPassword();
      // Los tres documentos de la empresa, uno de cada tipo (CP2.4).
      const types = documents.map((d) => d.type).sort();
      if (types.join() !== [...COMPANY_DOCUMENT_TYPES].sort().join()) {
        throw new ErrorValidacion('Adjunte un documento de cada tipo: rnc, poliza y representante_legal', undefined, 'documentos_incompletos');
      }
      // Tipo real y sin metadatos, antes de crear nada (RS-16).
      const inspected = await Promise.all(documents.map(async (d) => ({ type: d.type, file: await deps.fileInspector.inspectDocument(d.content) })));

      const companyId = newId();
      const managerId = newId();
      const email = input.manager.email.trim().toLowerCase();
      const authId = await createCredential(email, input.manager.password, 'responsable', managerId);

      const uploaded: string[] = [];
      const compensate = async () => {
        if (uploaded.length > 0) await deps.storage.eliminar(DOCUMENTS_BUCKET, uploaded).catch(() => undefined);
        await deps.auth.eliminar(authId);
      };

      try {
        const verificationDocs: VerificationDocument[] = [];
        for (const { type, file } of inspected) {
          // Nombre aleatorio: la ruta no revela nada y no se puede adivinar (D-10).
          const storagePath = `empresas/${companyId}/${newId()}.${file.extension}`;
          await deps.storage.subir(DOCUMENTS_BUCKET, storagePath, file.content, file.mime);
          uploaded.push(storagePath);
          verificationDocs.push({ type, storagePath });
        }
        await deps.unitOfWork.ejecutar(async (tx) => {
          await deps.registerPendingCompany({
            companyId,
            legalName: input.company.legalName.trim(),
            tradeName: input.company.tradeName.trim(),
            rnc: input.company.rnc,
            businessEmail: input.company.businessEmail.trim().toLowerCase(),
            phone: input.company.phone.trim(),
            fiscalAddress: input.company.fiscalAddress.trim(),
            ...(input.company.description ? { description: input.company.description.trim() } : {}),
            zones: input.zones.map((z) => ({ zone: z.zone.trim(), province: z.province.trim() })),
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
