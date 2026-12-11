import { randomUUID } from 'node:crypto';
import { companyOwnerOf, type OnBehalfOfCompany } from '../../domain/administration/on-behalf.js';
import type { FileInspector } from '../../domain/common/file-inspector.js';
import type { FileStorage } from '../../domain/common/file-storage.js';
import type { Transaction, UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import { Conflict, ValidationError, NotFound } from '../../shared/errors.js';
import {
  STAFF_DOCUMENT_TYPES, type OpenStaffVerification, type ReplaceStaffVerificationDocuments, type StaffDocumentType, type StaffVerificationDocument, type StaffVerificationHistory,
} from '../administration/contract.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
import type { StaffWorkload } from '../bookings/contract.js';
import { scheduleProblem, type CatalogStaffSkills, type WeeklySlot } from '../catalog/contract.js';
import type { AccountService, CompanyPeople, StaffAvailability, StaffMember } from '../identity/contract.js';
import type { StaffDetail, StaffDocumentUpload, StaffUpdate, StaffView, TeamService } from './contract.js';

export interface TeamDeps {
  accounts: AccountService;
  people: CompanyPeople;
  skills: CatalogStaffSkills;
  workload: StaffWorkload;
  openVerification: OpenStaffVerification;
  replacePendingDocuments: ReplaceStaffVerificationDocuments;
  verificationHistory: StaffVerificationHistory;
  storage: Pick<FileStorage, 'upload' | 'delete' | 'signedUrl'>;
  fileInspector: FileInspector;
  enqueue: EnqueueEvent;
  unitOfWork: UnitOfWork;
  newId?: () => string;
  /** BACKEND-3 G5: bitácora de las escrituras del administrador. */
  audit?: RecordAudit;
}

const DOCUMENTS_BUCKET = 'documentos-verificacion' as const;
const PHOTO_BUCKET = 'perfiles' as const;
/** B5.2: lado máximo de la foto del personal, en píxeles. */
const PHOTO_MAX_SIDE = 800;

/** Lo que guarda la bitácora de los campos cambiados del personal (G5); nunca el documento de identidad ni archivos. */
function staffValue(
  m: { firstNames: string; lastNames: string; zoneId: string; availability: StaffAvailability },
  skills: { categoryIds: readonly string[]; schedule: readonly WeeklySlot[] }, changes: StaffUpdate,
): string {
  return JSON.stringify({
    ...(changes.firstNames !== undefined ? { nombres: m.firstNames } : {}),
    ...(changes.lastNames !== undefined ? { apellidos: m.lastNames } : {}),
    ...(changes.zoneId !== undefined ? { idZona: m.zoneId } : {}),
    ...(changes.availability !== undefined ? { estadoDisponibilidad: m.availability } : {}),
    ...(changes.categoryIds !== undefined ? { categorias: [...skills.categoryIds].sort() } : {}),
    ...(changes.schedule !== undefined ? { horarios: skills.schedule.map((h) => ({ dia: h.day, horaInicio: h.start, horaFin: h.end })) } : {}),
  });
}

/**
 * Equipo de la empresa (CP4.2). Crear personal es una sola operación: credencial y perfil (identity), categorías y
 * horario (catalog) y verificación con sus documentos (administration) quedan en la misma transacción; si algo
 * falla no queda credencial ni archivos (compensación, §6.3).
 */
export function createTeamService(deps: TeamDeps): TeamService {
  const newId = deps.newId ?? randomUUID;
  const staffNotFound = () => new NotFound('Personal no encontrado', 'staff_not_found');

  /** La empresa del responsable o del personal, o la indicada por el administrador (G5). */
  const companyOf = (actor: ActorContext, onBehalf?: OnBehalfOfCompany) => companyOwnerOf(actor, onBehalf);

  async function ownStaff(actor: ActorContext, staffId: string, onBehalf?: OnBehalfOfCompany): Promise<StaffMember> {
    const member = await deps.people.getStaff(companyOf(actor, onBehalf), staffId);
    if (!member) throw staffNotFound();
    return member;
  }

  /** La fila de bitácora de una escritura del administrador sobre el personal; nada si actúa la empresa (§3.4). */
  async function auditAdmin(
    actor: ActorContext, onBehalf: OnBehalfOfCompany | undefined, tx: Transaction,
    event: { action: string; staffId: string; previousValue?: string | null; newValue?: string | null },
  ): Promise<void> {
    if (!onBehalf) return;
    if (!deps.audit) throw new Error('audit no configurado');
    const { staffId, ...rest } = event;
    await deps.audit({ actor, entity: 'personal', entityId: staffId, ...rest, reason: onBehalf.reason, detail: { idEmpresa: onBehalf.companyId } }, tx);
  }

  async function view(m: StaffMember): Promise<StaffView> {
    const { photoPath, ...rest } = m;
    return {
      ...rest,
      photoUrl: photoPath ? await deps.storage.signedUrl(PHOTO_BUCKET, photoPath) : null,
      assignable: m.verificationStatus === 'aprobada' && m.accountStatus === 'activa' && m.availability === 'disponible',
    };
  }

  async function detail(companyId: string, staffId: string): Promise<StaffDetail> {
    const member = await deps.people.getStaff(companyId, staffId);
    if (!member) throw staffNotFound();
    const [skills, verifications] = await Promise.all([deps.skills.get(staffId), deps.verificationHistory(staffId)]);
    return { ...(await view(member)), categoryIds: skills.categoryIds, schedule: skills.schedule, verifications };
  }

  function validateSchedule(schedule: readonly WeeklySlot[]): void {
    const problem = scheduleProblem(schedule);
    if (problem) throw new ValidationError(problem, undefined, 'invalid_schedule');
  }

  /** Los dos documentos del personal (D-31), inspeccionados por su contenido real antes de subir nada (D-10). */
  async function inspectDocuments(documents: readonly StaffDocumentUpload[]) {
    const types = documents.map((d) => d.type).sort();
    if (types.join() !== [...STAFF_DOCUMENT_TYPES].sort().join()) {
      throw new ValidationError('Adjunte la cédula y los antecedentes penales', undefined, 'incomplete_documents');
    }
    return Promise.all(documents.map(async (d) => ({ type: d.type as StaffDocumentType, file: await deps.fileInspector.inspectDocument(d.content) })));
  }

  async function uploadDocuments(companyId: string, inspected: Awaited<ReturnType<typeof inspectDocuments>>, uploaded: string[]): Promise<StaffVerificationDocument[]> {
    const docs: StaffVerificationDocument[] = [];
    for (const { type, file } of inspected) {
      // Todo lo de una empresa vive bajo su carpeta (como sus documentos y su logo).
      const storagePath = `empresas/${companyId}/personal/${newId()}.${file.extension}`;
      await deps.storage.upload(DOCUMENTS_BUCKET, storagePath, file.content, file.mime);
      uploaded.push(storagePath);
      docs.push({ type, storagePath });
    }
    return docs;
  }

  const compensateFiles = (uploaded: string[]) => (uploaded.length > 0 ? deps.storage.delete(DOCUMENTS_BUCKET, uploaded).catch(() => undefined) : Promise.resolve());
  const badCategories = (missing: string[]) => new ValidationError('Alguna categoría no existe', { categorias: missing }, 'invalid_category');

  return {
    listManagers: async (actor, onBehalf) => deps.people.listManagers(companyOwnerOf(actor, onBehalf)),

    async inviteManager(actor, input, onBehalf) {
      const companyId = companyOwnerOf(actor, onBehalf);
      // BACKEND-3 G4: el administrador invita a nombre de la empresa, sin contraseña (D-1) y con su motivo en la bitácora.
      const created = await deps.accounts.create(actor, {
        role: 'responsable', email: input.email, ...(input.password !== undefined ? { password: input.password } : {}),
        firstNames: input.firstNames, lastNames: input.lastNames, policyVersion: input.policyVersion,
        ...(onBehalf ? { companyId, reason: onBehalf.reason } : {}),
      });
      const manager = (await deps.people.listManagers(companyId)).find((m) => m.managerId === created.profileId);
      if (!manager) throw new NotFound('Responsable no encontrado', 'manager_not_found');
      return created.passwordSetupSent === undefined ? manager : { ...manager, passwordSetupSent: created.passwordSetupSent };
    },

    async listStaff(actor, onBehalf) {
      return Promise.all((await deps.people.listStaff(companyOf(actor, onBehalf))).map(view));
    },

    async createStaff(actor, input, documents, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      validateSchedule(input.schedule);
      // BACKEND-3 G5: el administrador da de alta sin documentos; la verificación se abre cuando los sube (reenvío).
      const withDocuments = !onBehalf || documents.length > 0;
      const inspected = withDocuments ? await inspectDocuments(documents) : [];
      const uploaded: string[] = [];
      let staffId: string;
      let passwordSetupSent: boolean | undefined;
      try {
        const docs = await uploadDocuments(companyId, inspected, uploaded);
        ({ profileId: staffId, passwordSetupSent } = await deps.accounts.create(actor, {
          role: 'personal', email: input.email, ...(input.password !== undefined ? { password: input.password } : {}),
          firstNames: input.firstNames, lastNames: input.lastNames, policyVersion: input.policyVersion, zoneId: input.zoneId,
          ...(onBehalf ? { companyId, reason: onBehalf.reason } : {}),
          withinTransaction: async (tx, id) => {
            const { missing } = await deps.skills.setCategories(id, input.categoryIds, tx);
            if (missing.length > 0) throw badCategories(missing);
            await deps.skills.setSchedule(id, input.schedule, tx);
            if (withDocuments) {
              await deps.openVerification(id, docs, tx);
              await deps.enqueue({ eventType: 'verificacion_pendiente', aggregate: 'personal', aggregateId: id }, tx);
            }
          },
        }));
      } catch (e) {
        await compensateFiles(uploaded);
        throw e;
      }
      const created = await detail(companyId, staffId);
      return passwordSetupSent === undefined ? created : { ...created, passwordSetupSent };
    },

    async getStaff(actor, staffId, onBehalf) {
      return detail(companyOf(actor, onBehalf), staffId);
    },

    async updateStaff(actor, staffId, changes, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      if (changes.schedule) validateSchedule(changes.schedule);
      await deps.unitOfWork.run(async (tx) => {
        const before = onBehalf ? await deps.people.getStaff(companyId, staffId, tx) : null;
        const beforeSkills = before ? await deps.skills.get(staffId, tx) : null;
        const result = await deps.people.updateStaff(companyId, staffId, {
          ...(changes.firstNames !== undefined ? { firstNames: changes.firstNames } : {}),
          ...(changes.lastNames !== undefined ? { lastNames: changes.lastNames } : {}),
          ...(changes.zoneId !== undefined ? { zoneId: changes.zoneId } : {}),
          ...(changes.availability !== undefined ? { availability: changes.availability } : {}),
        }, tx);
        if (result === 'not_found') throw staffNotFound();
        // G5.4: el administrador ve todas las empresas; una zona de otra es un cambio de empresa, que no se permite.
        // La empresa solo recibe 400: no conoce las zonas de las demás (RS-07).
        if (result === 'zone_in_other_company' && onBehalf) {
          throw new Conflict('Un personal no cambia de empresa: dele de baja en esta y de alta en la otra', 'staff_company_change');
        }
        // La FK solo garantiza que la zona existe; la pertenencia a la empresa la valida la aplicación (CP4.2).
        if (result !== 'ok') throw new ValidationError('La zona no pertenece a su empresa', undefined, 'invalid_zone');
        if (changes.categoryIds) {
          const { missing } = await deps.skills.setCategories(staffId, changes.categoryIds, tx);
          if (missing.length > 0) throw badCategories(missing);
        }
        if (changes.schedule) await deps.skills.setSchedule(staffId, changes.schedule, tx);
        if (before && beforeSkills) {
          const after = { ...before, ...changes };
          const afterSkills = { categoryIds: changes.categoryIds ?? beforeSkills.categoryIds, schedule: changes.schedule ?? beforeSkills.schedule };
          await auditAdmin(actor, onBehalf, tx, {
            action: 'editar_personal', staffId,
            previousValue: staffValue(before, beforeSkills, changes), newValue: staffValue(after, afterSkills, changes),
          });
        }
      });
      return detail(companyId, staffId);
    },

    async updateOwnAvailability(actor, availability: StaffAvailability) {
      if (actor.role !== 'personal') throw new NotFound('Recurso no encontrado');
      const companyId = companyOf(actor);
      await deps.unitOfWork.run(async (tx) => {
        // CO-2: con una reserva en camino o en ejecución no se pasa a no disponible ni a vacaciones.
        if (availability !== 'disponible' && (await deps.workload.hasActiveWork(actor.profileId, tx))) {
          throw new Conflict('No puede dejar de estar disponible con una reserva en camino o en ejecución', 'staff_on_duty');
        }
        const result = await deps.people.updateStaff(companyId, actor.profileId, { availability }, tx);
        if (result !== 'ok') throw staffNotFound();
      });
      return detail(companyId, actor.profileId);
    },

    async editStaffCredentials(actor, staffId, changes) {
      await ownStaff(actor, staffId);
      await deps.accounts.editCredentials(actor, { role: 'personal', profileId: staffId }, changes);
    },

    async suspendStaff(actor, staffId) {
      await ownStaff(actor, staffId);
      await deps.accounts.suspend(actor, { role: 'personal', profileId: staffId });
    },

    async reactivateStaff(actor, staffId) {
      await ownStaff(actor, staffId);
      await deps.accounts.reactivate(actor, { role: 'personal', profileId: staffId });
    },

    async removeStaff(actor, staffId) {
      await ownStaff(actor, staffId);
      return deps.accounts.remove(actor, { role: 'personal', profileId: staffId });
    },

    async setStaffPhoto(actor, staffId, content, onBehalf) {
      const companyId = companyOf(actor, onBehalf);
      await ownStaff(actor, staffId, onBehalf);
      if (!content) throw new ValidationError('Adjunte la imagen en el campo foto', undefined, 'photo_required');
      const file = await deps.fileInspector.inspectPhoto(content, PHOTO_MAX_SIDE);
      const path = `empresas/${companyId}/personal/${staffId}/foto-${newId()}.${file.extension}`;
      await deps.storage.upload(PHOTO_BUCKET, path, file.content, file.mime);
      let previous: string | null;
      try {
        const result = await deps.unitOfWork.run(async (tx) => {
          const r = await deps.people.setPhoto(companyId, staffId, path, tx);
          if (r) await auditAdmin(actor, onBehalf, tx, { action: 'cambiar_foto_personal', staffId });
          return r;
        });
        if (!result) throw staffNotFound();
        previous = result.previous;
      } catch (e) {
        await deps.storage.delete(PHOTO_BUCKET, [path]).catch(() => undefined);
        throw e;
      }
      if (previous && previous !== path) await deps.storage.delete(PHOTO_BUCKET, [previous]).catch(() => undefined);
      return detail(companyId, staffId);
    },

    resubmitStaffDocuments: (actor, staffId, documents, onBehalf) => resubmit(actor, staffId, documents, onBehalf),
  };

  /** D-31: reenvío de la cédula y los antecedentes mientras el personal no esté verificado (por su empresa o él mismo). */
  async function resubmit(actor: ActorContext, staffId: string, documents: readonly StaffDocumentUpload[], onBehalf?: OnBehalfOfCompany): Promise<StaffDetail> {
    const companyId = companyOf(actor, onBehalf);
    // Primero la propiedad (404), después los archivos: un id ajeno no revela nada (RS-07).
    const member = await ownStaff(actor, staffId, onBehalf);
    if (member.verificationStatus === 'aprobada') {
      throw new Conflict('El personal ya está verificado: sus documentos no se reemplazan', 'staff_verified');
    }
    const inspected = await inspectDocuments(documents);
    const uploaded: string[] = [];
    let replaced: string[] = [];
    try {
      const docs = await uploadDocuments(companyId, inspected, uploaded);
      await deps.unitOfWork.run(async (tx) => {
        // Solo los tipos: las rutas de los archivos no van a la bitácora.
        await auditAdmin(actor, onBehalf, tx, { action: 'subir_documentos_personal', staffId, newValue: JSON.stringify({ documentos: inspected.map((d) => d.type).sort() }) });
        // PB-23 (M-019): una sola verificación pendiente por personal. Con una pendiente, el reenvío cambia sus documentos
        // (no abre otra ni vuelve a avisar); si no hay, abre una nueva.
        const previous = member.verificationStatus === 'pendiente' ? await deps.replacePendingDocuments(staffId, docs, tx) : null;
        if (previous) {
          replaced = previous;
          return;
        }
        await deps.openVerification(staffId, docs, tx);
        await deps.people.markVerificationPending(companyId, staffId, tx);
        await deps.enqueue({ eventType: 'verificacion_pendiente', aggregate: 'personal', aggregateId: staffId }, tx);
      });
    } catch (e) {
      await compensateFiles(uploaded);
      throw e;
    }
    // Los archivos reemplazados ya no los referencia nadie; si no se pueden borrar quedan huérfanos pero inaccesibles (bucket privado).
    if (replaced.length > 0) await deps.storage.delete(DOCUMENTS_BUCKET, replaced).catch(() => undefined);
    return detail(companyId, staffId);
  }
}
