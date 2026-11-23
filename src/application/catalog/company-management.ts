import { randomUUID } from 'node:crypto';
import type { CompanyAdmin, CompanyProfileAdmin } from '../../domain/catalog/repositories/company-admin.js';
import type { FileInspector } from '../../domain/common/file-inspector.js';
import type { AlmacenArchivos } from '../../domain/common/file-storage.js';
import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import { Conflicto, ErrorValidacion, NoEncontrado } from '../../shared/errors.js';
import {
  COMPANY_DOCUMENT_TYPES, type CompanyDocumentType, type CompanyVerificationHistory, type OpenCompanyVerification, type VerificationDocument,
} from '../administration/contract.js';
import type { EnqueueEvent } from '../audit/contract.js';
import type { CompanyManagementService, CompanyProfileView } from './contract.js';

export interface CompanyManagementDeps {
  companies: CompanyAdmin;
  verificationHistory: CompanyVerificationHistory;
  openVerification: OpenCompanyVerification;
  storage: Pick<AlmacenArchivos, 'subir' | 'eliminar' | 'urlFirmada'>;
  fileInspector: FileInspector;
  enqueue: EnqueueEvent;
  unitOfWork: UnidadDeTrabajo;
  newId?: () => string;
}

const LOGO_BUCKET = 'perfiles' as const;
const DOCUMENTS_BUCKET = 'documentos-verificacion' as const;

/**
 * Perfil, cobertura, servicios, precios y verificación de la empresa (CP4.1). Los archivos se inspeccionan por su
 * contenido real (D-10), se suben con nombre aleatorio y, si la base falla, se borran (compensación).
 */
export function createCompanyManagementService(deps: CompanyManagementDeps): CompanyManagementService {
  const newId = deps.newId ?? randomUUID;
  const notFound = (what: string, code: string) => new NoEncontrado(`${what} no encontrado`, code);

  /** La empresa del responsable. Sin empresa en el contexto (no debería pasar tras autorizar) es 404. */
  function companyOf(actor: ActorContext): string {
    if (!actor.companyId) throw notFound('Recurso', 'no_encontrado');
    return actor.companyId;
  }

  async function view(p: CompanyProfileAdmin | null): Promise<CompanyProfileView> {
    if (!p) throw notFound('Empresa', 'empresa_no_encontrada');
    const { logoPath, ...rest } = p;
    return { ...rest, logoUrl: logoPath ? await deps.storage.urlFirmada(LOGO_BUCKET, logoPath) : null };
  }

  async function verificationView(companyId: string) {
    const profile = await deps.companies.profile(companyId);
    if (!profile) throw notFound('Empresa', 'empresa_no_encontrada');
    return { status: profile.status, history: await deps.verificationHistory(companyId) };
  }

  return {
    async getProfile(actor) {
      return view(await deps.companies.profile(companyOf(actor)));
    },

    async updateProfile(actor, changes) {
      const companyId = companyOf(actor);
      await deps.unitOfWork.ejecutar((tx) => deps.companies.updateProfile(companyId, changes, tx));
      return view(await deps.companies.profile(companyId));
    },

    async setLogo(actor, content) {
      const companyId = companyOf(actor);
      const file = await deps.fileInspector.inspectDocument(content);
      if (file.mime === 'application/pdf') throw new ErrorValidacion('El logo debe ser una imagen JPG o PNG', undefined, 'logo_no_imagen');
      const path = `empresas/${companyId}/logo-${newId()}.${file.extension}`;
      await deps.storage.subir(LOGO_BUCKET, path, file.content, file.mime);
      let previous: string | null;
      try {
        ({ previous } = await deps.unitOfWork.ejecutar((tx) => deps.companies.setLogo(companyId, path, tx)));
      } catch (e) {
        await deps.storage.eliminar(LOGO_BUCKET, [path]).catch(() => undefined);
        throw e;
      }
      // El logo anterior ya no se usa; si no se puede borrar, queda huérfano pero inaccesible (bucket privado).
      if (previous && previous !== path) await deps.storage.eliminar(LOGO_BUCKET, [previous]).catch(() => undefined);
      return view(await deps.companies.profile(companyId));
    },

    listZones: (actor) => deps.companies.zones(companyOf(actor)),

    async addZone(actor, zone) {
      const companyId = companyOf(actor);
      return deps.unitOfWork.ejecutar((tx) => deps.companies.addZone(companyId, zone, tx));
    },

    async updateZone(actor, zoneId, changes) {
      const companyId = companyOf(actor);
      const zone = await deps.unitOfWork.ejecutar((tx) => deps.companies.updateZone(companyId, zoneId, changes, tx));
      if (!zone) throw notFound('Zona', 'zona_no_encontrada');
      return zone;
    },

    async deleteZone(actor, zoneId) {
      const companyId = companyOf(actor);
      const result = await deps.unitOfWork.ejecutar((tx) => deps.companies.deleteZone(companyId, zoneId, tx));
      if (result === 'not_found') throw notFound('Zona', 'zona_no_encontrada');
      if (result === 'has_staff') throw new Conflicto('La zona tiene personal asignado: muévalo a otra zona antes de borrarla', 'zona_con_personal');
    },

    listServices: (actor) => deps.companies.services(companyOf(actor)),

    async putService(actor, categoryId, s) {
      const companyId = companyOf(actor);
      const result = await deps.unitOfWork.ejecutar((tx) => deps.companies.upsertService(companyId, categoryId, s, tx));
      if (result === 'no_category') throw new NoEncontrado('Categoría no encontrada', 'categoria_no_encontrada');
      const saved = (await deps.companies.services(companyId)).find((x) => x.categoryId === categoryId);
      if (!saved) throw new NoEncontrado('Categoría no encontrada', 'categoria_no_encontrada');
      return saved;
    },

    async deleteService(actor, categoryId) {
      const companyId = companyOf(actor);
      if (!(await deps.unitOfWork.ejecutar((tx) => deps.companies.deleteService(companyId, categoryId, tx)))) {
        throw new NoEncontrado('La empresa no ofrece esa categoría', 'servicio_no_encontrado');
      }
    },

    listAddons: (actor) => deps.companies.addons(companyOf(actor)),

    async putAddon(actor, addonId, priceCents) {
      const companyId = companyOf(actor);
      const result = await deps.unitOfWork.ejecutar((tx) => deps.companies.upsertAddon(companyId, addonId, priceCents, tx));
      if (result === 'no_addon') throw new NoEncontrado('Servicio adicional no encontrado', 'adicional_no_encontrado');
      const saved = (await deps.companies.addons(companyId)).find((x) => x.addonId === addonId);
      if (!saved) throw new NoEncontrado('Servicio adicional no encontrado', 'adicional_no_encontrado');
      return saved;
    },

    async deleteAddon(actor, addonId) {
      const companyId = companyOf(actor);
      if (!(await deps.unitOfWork.ejecutar((tx) => deps.companies.deleteAddon(companyId, addonId, tx)))) {
        throw new NoEncontrado('La empresa no ofrece ese servicio adicional', 'adicional_no_encontrado');
      }
    },

    verification: (actor) => verificationView(companyOf(actor)),

    async resubmitDocuments(actor, documents) {
      const companyId = companyOf(actor);
      const profile = await deps.companies.profile(companyId);
      if (!profile) throw notFound('Empresa', 'empresa_no_encontrada');
      if (profile.status !== 'pendiente') {
        throw new Conflicto('Solo una empresa pendiente de certificación reenvía documentos', 'empresa_no_pendiente');
      }
      const types = documents.map((d) => d.type).sort();
      if (types.join() !== [...COMPANY_DOCUMENT_TYPES].sort().join()) {
        throw new ErrorValidacion('Adjunte un documento de cada tipo: rnc, poliza y representante_legal', undefined, 'documentos_incompletos');
      }
      const inspected = await Promise.all(documents.map(async (d) => ({ type: d.type as CompanyDocumentType, file: await deps.fileInspector.inspectDocument(d.content) })));

      const uploaded: string[] = [];
      try {
        const docs: VerificationDocument[] = [];
        for (const { type, file } of inspected) {
          const storagePath = `empresas/${companyId}/${newId()}.${file.extension}`;
          await deps.storage.subir(DOCUMENTS_BUCKET, storagePath, file.content, file.mime);
          uploaded.push(storagePath);
          docs.push({ type, storagePath });
        }
        // Cada envío es una fila nueva de verificación (como D-31 para el personal) y avisa a operaciones.
        await deps.unitOfWork.ejecutar(async (tx) => {
          await deps.openVerification(companyId, docs, tx);
          await deps.enqueue({ eventType: 'verificacion_pendiente', aggregate: 'empresa', aggregateId: companyId }, tx);
        });
      } catch (e) {
        if (uploaded.length > 0) await deps.storage.eliminar(DOCUMENTS_BUCKET, uploaded).catch(() => undefined);
        throw e;
      }
      return verificationView(companyId);
    },
  };
}
