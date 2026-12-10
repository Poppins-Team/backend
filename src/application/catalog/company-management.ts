import { randomUUID } from 'node:crypto';
import type { CompanyAdmin, CompanyProfileAdmin } from '../../domain/catalog/repositories/company-admin.js';
import type { FileInspector } from '../../domain/common/file-inspector.js';
import type { FileStorage } from '../../domain/common/file-storage.js';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import { Conflict, ValidationError, NotFound } from '../../shared/errors.js';
import {
  COMPANY_DOCUMENT_TYPES, type CompanyDocumentType, type CompanyVerificationHistory, type OpenCompanyVerification, type VerificationDocument,
} from '../administration/contract.js';
import type { EnqueueEvent } from '../audit/contract.js';
import type { CompanyManagementService, CompanyProfileView, ResolveSector, ZoneInput } from './contract.js';

export interface CompanyManagementDeps {
  companies: CompanyAdmin;
  verificationHistory: CompanyVerificationHistory;
  openVerification: OpenCompanyVerification;
  storage: Pick<FileStorage, 'upload' | 'delete' | 'signedUrl'>;
  fileInspector: FileInspector;
  enqueue: EnqueueEvent;
  unitOfWork: UnitOfWork;
  newId?: () => string;
  /** BACKEND-3 G2 (D-4): el sector del catálogo de un `idSector`. */
  resolveSector?: ResolveSector;
}

const LOGO_BUCKET = 'perfiles' as const;
const DOCUMENTS_BUCKET = 'documentos-verificacion' as const;

/**
 * Perfil, cobertura, servicios, precios y verificación de la empresa (CP4.1). Los archivos se inspeccionan por su
 * contenido real (D-10), se suben con nombre aleatorio y, si la base falla, se borran (compensación).
 */
export function createCompanyManagementService(deps: CompanyManagementDeps): CompanyManagementService {
  const newId = deps.newId ?? randomUUID;
  const notFound = (what: string, code: string) => new NotFound(`${what} no encontrado`, code);

  /**
   * D-4: con `sectorId`, la zona y la provincia son las del catálogo; si cambia el texto sin `sectorId`, la zona deja de
   * apuntar al catálogo.
   */
  async function zoneFields(input: ZoneInput): Promise<{ zone?: string; province?: string; sectorId?: string | null }> {
    if (input.sectorId !== undefined) {
      if (!deps.resolveSector) throw new Error('resolveSector no configurado');
      const s = await deps.resolveSector(input.sectorId);
      return { zone: s.name, province: s.province, sectorId: s.sectorId };
    }
    return { ...input, ...(input.zone !== undefined || input.province !== undefined ? { sectorId: null } : {}) };
  }

  /** La empresa del responsable. Sin empresa en el contexto (no debería pasar tras autorizar) es 404. */
  function companyOf(actor: ActorContext): string {
    if (!actor.companyId) throw notFound('Recurso', 'not_found');
    return actor.companyId;
  }

  async function view(p: CompanyProfileAdmin | null): Promise<CompanyProfileView> {
    if (!p) throw notFound('Empresa', 'company_not_found');
    const { logoPath, ...rest } = p;
    return { ...rest, logoUrl: logoPath ? await deps.storage.signedUrl(LOGO_BUCKET, logoPath) : null };
  }

  async function verificationView(companyId: string) {
    const profile = await deps.companies.profile(companyId);
    if (!profile) throw notFound('Empresa', 'company_not_found');
    return { status: profile.status, history: await deps.verificationHistory(companyId) };
  }

  return {
    async getProfile(actor) {
      return view(await deps.companies.profile(companyOf(actor)));
    },

    async updateProfile(actor, changes) {
      const companyId = companyOf(actor);
      await deps.unitOfWork.run((tx) => deps.companies.updateProfile(companyId, changes, tx));
      return view(await deps.companies.profile(companyId));
    },

    async setLogo(actor, content) {
      const companyId = companyOf(actor);
      const file = await deps.fileInspector.inspectDocument(content);
      if (file.mime === 'application/pdf') throw new ValidationError('El logo debe ser una imagen JPG o PNG', undefined, 'logo_not_image');
      const path = `empresas/${companyId}/logo-${newId()}.${file.extension}`;
      await deps.storage.upload(LOGO_BUCKET, path, file.content, file.mime);
      let previous: string | null;
      try {
        ({ previous } = await deps.unitOfWork.run((tx) => deps.companies.setLogo(companyId, path, tx)));
      } catch (e) {
        await deps.storage.delete(LOGO_BUCKET, [path]).catch(() => undefined);
        throw e;
      }
      // El logo anterior ya no se usa; si no se puede borrar, queda huérfano pero inaccesible (bucket privado).
      if (previous && previous !== path) await deps.storage.delete(LOGO_BUCKET, [previous]).catch(() => undefined);
      return view(await deps.companies.profile(companyId));
    },

    listZones: (actor) => deps.companies.zones(companyOf(actor)),

    async addZone(actor, input) {
      const companyId = companyOf(actor);
      const zone = await zoneFields(input);
      if (zone.zone === undefined || zone.province === undefined) {
        throw new ValidationError('Indique la zona y la provincia, o idSector', { campos: [{ campo: 'zona', problema: 'Obligatorio' }] }, 'validation_error');
      }
      const complete = { zone: zone.zone, province: zone.province, sectorId: zone.sectorId ?? null };
      return deps.unitOfWork.run((tx) => deps.companies.addZone(companyId, complete, tx));
    },

    async updateZone(actor, zoneId, input) {
      const companyId = companyOf(actor);
      const changes = await zoneFields(input);
      const zone = await deps.unitOfWork.run((tx) => deps.companies.updateZone(companyId, zoneId, changes, tx));
      if (!zone) throw notFound('Zona', 'zone_not_found');
      return zone;
    },

    async deleteZone(actor, zoneId) {
      const companyId = companyOf(actor);
      const result = await deps.unitOfWork.run((tx) => deps.companies.deleteZone(companyId, zoneId, tx));
      if (result === 'not_found') throw notFound('Zona', 'zone_not_found');
      if (result === 'has_staff') throw new Conflict('La zona tiene personal asignado: muévalo a otra zona antes de borrarla', 'zone_has_staff');
    },

    listServices: (actor) => deps.companies.services(companyOf(actor)),

    async putService(actor, categoryId, s) {
      const companyId = companyOf(actor);
      const result = await deps.unitOfWork.run((tx) => deps.companies.upsertService(companyId, categoryId, s, tx));
      if (result === 'no_category') throw new NotFound('Categoría no encontrada', 'category_not_found');
      const saved = (await deps.companies.services(companyId)).find((x) => x.categoryId === categoryId);
      if (!saved) throw new NotFound('Categoría no encontrada', 'category_not_found');
      return saved;
    },

    async deleteService(actor, categoryId) {
      const companyId = companyOf(actor);
      if (!(await deps.unitOfWork.run((tx) => deps.companies.deleteService(companyId, categoryId, tx)))) {
        throw new NotFound('La empresa no ofrece esa categoría', 'service_not_found');
      }
    },

    listAddons: (actor) => deps.companies.addons(companyOf(actor)),

    async putAddon(actor, addonId, changes) {
      const companyId = companyOf(actor);
      const result = await deps.unitOfWork.run((tx) => deps.companies.upsertAddon(companyId, addonId, changes, tx));
      if (result === 'no_addon') throw new NotFound('Servicio adicional no encontrado', 'addon_not_found');
      const saved = (await deps.companies.addons(companyId)).find((x) => x.addonId === addonId);
      if (!saved) throw new NotFound('Servicio adicional no encontrado', 'addon_not_found');
      return saved;
    },

    async deleteAddon(actor, addonId) {
      const companyId = companyOf(actor);
      if (!(await deps.unitOfWork.run((tx) => deps.companies.deleteAddon(companyId, addonId, tx)))) {
        throw new NotFound('La empresa no ofrece ese servicio adicional', 'addon_not_found');
      }
    },

    verification: (actor) => verificationView(companyOf(actor)),

    async resubmitDocuments(actor, documents) {
      const companyId = companyOf(actor);
      const profile = await deps.companies.profile(companyId);
      if (!profile) throw notFound('Empresa', 'company_not_found');
      if (profile.status !== 'pendiente') {
        throw new Conflict('Solo una empresa pendiente de certificación reenvía documentos', 'company_not_pending');
      }
      const types = documents.map((d) => d.type).sort();
      if (types.join() !== [...COMPANY_DOCUMENT_TYPES].sort().join()) {
        throw new ValidationError('Adjunte un documento de cada tipo: rnc, poliza y representante_legal', undefined, 'incomplete_documents');
      }
      const inspected = await Promise.all(documents.map(async (d) => ({ type: d.type as CompanyDocumentType, file: await deps.fileInspector.inspectDocument(d.content) })));

      const uploaded: string[] = [];
      try {
        const docs: VerificationDocument[] = [];
        for (const { type, file } of inspected) {
          const storagePath = `empresas/${companyId}/${newId()}.${file.extension}`;
          await deps.storage.upload(DOCUMENTS_BUCKET, storagePath, file.content, file.mime);
          uploaded.push(storagePath);
          docs.push({ type, storagePath });
        }
        // Cada envío es una fila nueva de verificación (como D-31 para el personal) y avisa a operaciones.
        await deps.unitOfWork.run(async (tx) => {
          await deps.openVerification(companyId, docs, tx);
          await deps.enqueue({ eventType: 'verificacion_pendiente', aggregate: 'empresa', aggregateId: companyId }, tx);
        });
      } catch (e) {
        if (uploaded.length > 0) await deps.storage.delete(DOCUMENTS_BUCKET, uploaded).catch(() => undefined);
        throw e;
      }
      return verificationView(companyId);
    },
  };
}
