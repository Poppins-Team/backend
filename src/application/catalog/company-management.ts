import { randomUUID } from 'node:crypto';
import { companyOwnerOf, type OnBehalfOfCompany } from '../../domain/administration/on-behalf.js';
import type {
  CompanyAdmin, CompanyAllProfileChanges, CompanyProfileAdmin, CompanyZone, OfferedAddon, OfferedService,
} from '../../domain/catalog/repositories/company-admin.js';
import type { FileInspector } from '../../domain/common/file-inspector.js';
import type { FileStorage } from '../../domain/common/file-storage.js';
import type { Transaction, UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import { Conflict, Forbidden, ValidationError, NotFound } from '../../shared/errors.js';
import {
  COMPANY_DOCUMENT_TYPES, type CompanyDocumentType, type CompanyVerificationHistory, type OpenCompanyVerification, type VerificationDocument,
} from '../administration/contract.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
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
  /** BACKEND-3 G4: bitácora de las escrituras del administrador. */
  audit?: RecordAudit;
}

const LOGO_BUCKET = 'perfiles' as const;
const DOCUMENTS_BUCKET = 'documentos-verificacion' as const;

/** Los datos del registro: solo los cambia un administrador (G4). */
const LEGAL_FIELDS = ['legalName', 'rnc', 'businessEmail', 'fiscalAddress'] as const;
/** Razón social y RNC: su cambio va en una fila propia de la bitácora, para que resalte (G4.3). */
const HIGHLIGHTED_FIELDS = new Set<keyof CompanyAllProfileChanges>(['legalName', 'rnc']);
/** Nombre en la bitácora de cada campo del perfil (los mismos que ve el portal). */
const PROFILE_FIELD_NAMES: Readonly<Record<keyof CompanyAllProfileChanges, string>> = {
  legalName: 'razonSocial', rnc: 'rnc', businessEmail: 'correoEmpresarial', fiscalAddress: 'direccionFiscal', tradeName: 'nombreComercial',
  description: 'descripcion', phone: 'telefonoContacto', bank: 'banco', accountNumber: 'numeroCuenta',
};

/**
 * El valor de los campos indicados del perfil para la bitácora. El número de cuenta nunca se escribe (DEC-11): solo
 * consta si había uno.
 */
function profileValue(p: CompanyProfileAdmin, fields: readonly (keyof CompanyAllProfileChanges)[]): string {
  return JSON.stringify(Object.fromEntries(fields.map((f) => [PROFILE_FIELD_NAMES[f], f === 'accountNumber' ? (p.accountNumber ? '[cifrado]' : null) : p[f]])));
}
const zoneValue = (z: Pick<CompanyZone, 'zone' | 'province' | 'sectorId'>) => JSON.stringify({ zona: z.zone, provincia: z.province, idSector: z.sectorId ?? null });
const serviceValue = (s: Pick<OfferedService, 'priceCents' | 'durationMinutes' | 'description' | 'active'>) =>
  JSON.stringify({ precioCentavos: s.priceCents, duracionMinutos: s.durationMinutes, descripcion: s.description, activo: s.active });
const addonValue = (a: Pick<OfferedAddon, 'priceCents' | 'active'>) => JSON.stringify({ precioCentavos: a.priceCents, activo: a.active });

/**
 * Perfil, cobertura, servicios, precios y verificación de la empresa (CP4.1). Los archivos se inspeccionan por su
 * contenido real (D-10), se suben con nombre aleatorio y, si la base falla, se borran (compensación).
 */
export function createCompanyManagementService(deps: CompanyManagementDeps): CompanyManagementService {
  const newId = deps.newId ?? randomUUID;
  const notFound = (what: string, code: string) => new NotFound(`${what} no encontrado`, code);

  /** La fila de bitácora de una escritura del administrador; nada si actúa el propio responsable (§3.4). */
  async function auditAdmin(
    actor: ActorContext, onBehalf: OnBehalfOfCompany | undefined, tx: Transaction,
    event: { action: string; entity: string; entityId: string; previousValue?: string | null; newValue?: string | null },
  ): Promise<void> {
    if (!onBehalf) return;
    if (!deps.audit) throw new Error('audit no configurado');
    await deps.audit({ actor, ...event, reason: onBehalf.reason, detail: { idEmpresa: onBehalf.companyId } }, tx);
  }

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

  /** La empresa del responsable, o la indicada por el administrador (G4). */
  const companyOf = companyOwnerOf;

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
    async getProfile(actor, onBehalf) {
      return view(await deps.companies.profile(companyOf(actor, onBehalf)));
    },

    async updateProfile(actor, changes, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      if (!onBehalf && LEGAL_FIELDS.some((f) => changes[f] !== undefined)) {
        throw new Forbidden('La razón social, el RNC, el correo empresarial y la dirección fiscal los cambia un administrador', 'field_not_editable');
      }
      const changed = (Object.keys(PROFILE_FIELD_NAMES) as (keyof CompanyAllProfileChanges)[]).filter((k) => changes[k] !== undefined);
      await deps.unitOfWork.run(async (tx) => {
        const before = onBehalf ? await deps.companies.profile(companyId, tx) : null;
        await deps.companies.updateProfile(companyId, changes, tx);
        if (!onBehalf) return;
        if (!before) throw notFound('Empresa', 'company_not_found');
        const after = (await deps.companies.profile(companyId, tx))!;
        // Razón social y RNC en su propia fila (resaltados); el resto del perfil, en otra.
        for (const [action, fields] of [
          ['editar_datos_legales_empresa', changed.filter((f) => HIGHLIGHTED_FIELDS.has(f))],
          ['editar_empresa', changed.filter((f) => !HIGHLIGHTED_FIELDS.has(f))],
        ] as const) {
          if (fields.length === 0) continue;
          await auditAdmin(actor, onBehalf, tx, {
            action, entity: 'empresa', entityId: companyId, previousValue: profileValue(before, fields), newValue: profileValue(after, fields),
          });
        }
      });
      return view(await deps.companies.profile(companyId));
    },

    async setLogo(actor, content, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      const file = await deps.fileInspector.inspectDocument(content);
      if (file.mime === 'application/pdf') throw new ValidationError('El logo debe ser una imagen JPG o PNG', undefined, 'logo_not_image');
      const path = `empresas/${companyId}/logo-${newId()}.${file.extension}`;
      await deps.storage.upload(LOGO_BUCKET, path, file.content, file.mime);
      let previous: string | null;
      try {
        ({ previous } = await deps.unitOfWork.run(async (tx) => {
          const result = await deps.companies.setLogo(companyId, path, tx);
          await auditAdmin(actor, onBehalf, tx, { action: 'cambiar_logo_empresa', entity: 'empresa', entityId: companyId });
          return result;
        }));
      } catch (e) {
        await deps.storage.delete(LOGO_BUCKET, [path]).catch(() => undefined);
        throw e;
      }
      // El logo anterior ya no se usa; si no se puede borrar, queda huérfano pero inaccesible (bucket privado).
      if (previous && previous !== path) await deps.storage.delete(LOGO_BUCKET, [previous]).catch(() => undefined);
      return view(await deps.companies.profile(companyId));
    },

    listZones: async (actor, onBehalf) => deps.companies.zones(companyOf(actor, onBehalf)),

    async addZone(actor, input, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      const zone = await zoneFields(input);
      if (zone.zone === undefined || zone.province === undefined) {
        throw new ValidationError('Indique la zona y la provincia, o idSector', { campos: [{ campo: 'zona', problema: 'Obligatorio' }] }, 'validation_error');
      }
      const complete = { zone: zone.zone, province: zone.province, sectorId: zone.sectorId ?? null };
      return deps.unitOfWork.run(async (tx) => {
        const created = await deps.companies.addZone(companyId, complete, tx);
        await auditAdmin(actor, onBehalf, tx, { action: 'crear_zona_empresa', entity: 'zona_empresa', entityId: created.zoneId, newValue: zoneValue(created) });
        return created;
      });
    },

    async updateZone(actor, zoneId, input, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      const changes = await zoneFields(input);
      const before = onBehalf ? (await deps.companies.zones(companyId)).find((z) => z.zoneId === zoneId) : undefined;
      const zone = await deps.unitOfWork.run(async (tx) => {
        const updated = await deps.companies.updateZone(companyId, zoneId, changes, tx);
        if (updated) {
          await auditAdmin(actor, onBehalf, tx, {
            action: 'editar_zona_empresa', entity: 'zona_empresa', entityId: zoneId, previousValue: before ? zoneValue(before) : null, newValue: zoneValue(updated),
          });
        }
        return updated;
      });
      if (!zone) throw notFound('Zona', 'zone_not_found');
      return zone;
    },

    async deleteZone(actor, zoneId, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      const before = onBehalf ? (await deps.companies.zones(companyId)).find((z) => z.zoneId === zoneId) : undefined;
      const result = await deps.unitOfWork.run(async (tx) => {
        const r = await deps.companies.deleteZone(companyId, zoneId, tx);
        if (r === 'deleted') {
          await auditAdmin(actor, onBehalf, tx, { action: 'eliminar_zona_empresa', entity: 'zona_empresa', entityId: zoneId, previousValue: before ? zoneValue(before) : null });
        }
        return r;
      });
      if (result === 'not_found') throw notFound('Zona', 'zone_not_found');
      if (result === 'has_staff') throw new Conflict('La zona tiene personal asignado: muévalo a otra zona antes de borrarla', 'zone_has_staff');
    },

    listServices: async (actor, onBehalf) => deps.companies.services(companyOf(actor, onBehalf)),

    async putService(actor, categoryId, s, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      const before = onBehalf ? (await deps.companies.services(companyId)).find((x) => x.categoryId === categoryId) : undefined;
      const result = await deps.unitOfWork.run(async (tx) => {
        const r = await deps.companies.upsertService(companyId, categoryId, s, tx);
        if (r === 'ok') {
          // RN-07: el precio de las reservas ya hechas está congelado; el cambio solo vale para las nuevas.
          const after = {
            priceCents: s.priceCents ?? before?.priceCents ?? 0, durationMinutes: s.durationMinutes ?? before?.durationMinutes ?? 0,
            description: s.description !== undefined ? s.description : (before?.description ?? null), active: s.active ?? before?.active ?? true,
          };
          await auditAdmin(actor, onBehalf, tx, {
            action: 'editar_servicio_empresa', entity: 'servicio_empresa', entityId: categoryId,
            previousValue: before ? serviceValue(before) : null, newValue: serviceValue(after),
          });
        }
        return r;
      });
      if (result === 'no_category') throw new NotFound('Categoría no encontrada', 'category_not_found');
      const saved = (await deps.companies.services(companyId)).find((x) => x.categoryId === categoryId);
      if (!saved) throw new NotFound('Categoría no encontrada', 'category_not_found');
      return saved;
    },

    async deleteService(actor, categoryId, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      const before = onBehalf ? (await deps.companies.services(companyId)).find((x) => x.categoryId === categoryId) : undefined;
      const deleted = await deps.unitOfWork.run(async (tx) => {
        const ok = await deps.companies.deleteService(companyId, categoryId, tx);
        if (ok) {
          await auditAdmin(actor, onBehalf, tx, {
            action: 'eliminar_servicio_empresa', entity: 'servicio_empresa', entityId: categoryId, previousValue: before ? serviceValue(before) : null,
          });
        }
        return ok;
      });
      if (!deleted) throw new NotFound('La empresa no ofrece esa categoría', 'service_not_found');
    },

    listAddons: async (actor, onBehalf) => deps.companies.addons(companyOf(actor, onBehalf)),

    async putAddon(actor, addonId, changes, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      const before = onBehalf ? (await deps.companies.addons(companyId)).find((x) => x.addonId === addonId) : undefined;
      const result = await deps.unitOfWork.run(async (tx) => {
        const r = await deps.companies.upsertAddon(companyId, addonId, changes, tx);
        if (r === 'ok') {
          const after = { priceCents: changes.priceCents ?? before?.priceCents ?? 0, active: changes.active ?? before?.active ?? true };
          await auditAdmin(actor, onBehalf, tx, {
            action: 'editar_adicional_empresa', entity: 'empresa_servicio_adicional', entityId: addonId,
            previousValue: before ? addonValue(before) : null, newValue: addonValue(after),
          });
        }
        return r;
      });
      if (result === 'no_addon') throw new NotFound('Servicio adicional no encontrado', 'addon_not_found');
      const saved = (await deps.companies.addons(companyId)).find((x) => x.addonId === addonId);
      if (!saved) throw new NotFound('Servicio adicional no encontrado', 'addon_not_found');
      return saved;
    },

    async deleteAddon(actor, addonId, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      const before = onBehalf ? (await deps.companies.addons(companyId)).find((x) => x.addonId === addonId) : undefined;
      const deleted = await deps.unitOfWork.run(async (tx) => {
        const ok = await deps.companies.deleteAddon(companyId, addonId, tx);
        if (ok) {
          await auditAdmin(actor, onBehalf, tx, {
            action: 'eliminar_adicional_empresa', entity: 'empresa_servicio_adicional', entityId: addonId, previousValue: before ? addonValue(before) : null,
          });
        }
        return ok;
      });
      if (!deleted) throw new NotFound('La empresa no ofrece ese servicio adicional', 'addon_not_found');
    },

    verification: async (actor, onBehalf) => verificationView(companyOf(actor, onBehalf)),

    async resubmitDocuments(actor, documents, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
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
          await auditAdmin(actor, onBehalf, tx, {
            action: 'subir_documentos_empresa', entity: 'empresa', entityId: companyId, newValue: JSON.stringify({ documentos: types }),
          });
        });
      } catch (e) {
        if (uploaded.length > 0) await deps.storage.delete(DOCUMENTS_BUCKET, uploaded).catch(() => undefined);
        throw e;
      }
      return verificationView(companyId);
    },
  };
}
