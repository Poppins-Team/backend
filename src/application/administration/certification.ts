import type { CompanyVerifications } from '../../domain/administration/repositories/company-verifications.js';
import type { AdminReviewQueries } from '../../domain/administration/repositories/review-queries.js';
import type { StaffVerifications } from '../../domain/administration/repositories/staff-verifications.js';
import type { AlmacenArchivos } from '../../domain/common/file-storage.js';
import type { Transaccion, UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import { Conflicto, NoEncontrado } from '../../shared/errors.js';
import { normalizarPaginacion } from '../../shared/pagination.js';
import type { RecordAudit } from '../audit/contract.js';
import type { CatalogCompanyStatus, CompanyOperationalState } from '../catalog/contract.js';
import type { AdminIdentityChanges } from '../identity/contract.js';
import { DOCUMENT_URL_SECONDS, type AdminCompanyDetail, type AdminStaffVerificationDetail, type CertificationService } from './contract.js';

export interface CertificationDeps {
  queries: AdminReviewQueries;
  companyVerifications: Pick<CompanyVerifications, 'decideLatest' | 'documentPath'>;
  staffVerifications: Pick<StaffVerifications, 'lockForDecision' | 'decide' | 'documentPath'>;
  companyStatus: CatalogCompanyStatus;
  identity: AdminIdentityChanges;
  storage: Pick<AlmacenArchivos, 'urlFirmada'>;
  audit: RecordAudit;
  unitOfWork: UnidadDeTrabajo;
}

const DOCUMENTS_BUCKET = 'documentos-verificacion' as const;

/**
 * Certificación de empresas y verificación de personal (CP6.1, RF-12). Cada decisión bloquea la empresa o el envío,
 * valida el estado de origen (409 si no corresponde) y deja su fila en la bitácora en la misma transacción.
 */
export function createCertificationService(deps: CertificationDeps): CertificationService {
  const companyNotFound = () => new NoEncontrado('Empresa no encontrada', 'empresa_no_encontrada');
  const verificationNotFound = () => new NoEncontrado('Verificación no encontrada', 'verificacion_no_encontrada');

  async function company(companyId: string): Promise<AdminCompanyDetail> {
    const d = await deps.queries.companyDetail(companyId);
    if (!d) throw companyNotFound();
    return d;
  }

  async function staffVerification(verificationId: string): Promise<AdminStaffVerificationDetail> {
    const d = await deps.queries.staffVerification(verificationId);
    if (!d) throw verificationNotFound();
    return d;
  }

  const paging = (q: { page?: number; limit?: number }) =>
    normalizarPaginacion({ ...(q.page !== undefined ? { pagina: q.page } : {}), ...(q.limit !== undefined ? { limite: q.limit } : {}) });

  /** Cambia el estado de la empresa si está en `from`; si no, 409 con `code`. */
  async function transition(
    companyId: string, from: CompanyOperationalState, to: CompanyOperationalState, code: string, message: string,
    extra: (tx: Transaccion) => Promise<void>,
  ): Promise<void> {
    await deps.unitOfWork.ejecutar(async (tx) => {
      const current = await deps.companyStatus.lock(companyId, tx);
      if (!current) throw companyNotFound();
      if (current.state !== from) throw new Conflicto(message, code);
      if (from !== to) await deps.companyStatus.setState(companyId, to, tx);
      await extra(tx);
    });
  }

  async function decideStaff(actorId: string, verificationId: string, decision: 'aprobada' | 'rechazada', observations: string | null, audit: (tx: Transaccion) => Promise<void>): Promise<void> {
    await deps.unitOfWork.ejecutar(async (tx) => {
      const v = await deps.staffVerifications.lockForDecision(verificationId, tx);
      if (!v) throw verificationNotFound();
      if (v.state !== 'pendiente') throw new Conflicto('El envío ya fue decidido', 'verificacion_decidida');
      // D-31: si el personal reenvió documentos, se decide el envío nuevo, no uno anterior.
      if (!v.latest) throw new Conflicto('Hay un envío más reciente de este personal: decida ese', 'verificacion_reemplazada');
      if (!(await deps.staffVerifications.decide(verificationId, decision, actorId, observations, tx))) {
        throw new Conflicto('El envío ya fue decidido', 'verificacion_decidida');
      }
      // Desde la migración de Randy del 2026-11-27, el personal usa el mismo enum que su envío (`estado_verificacion`).
      await deps.identity.setStaffVerification(v.staffId, decision, tx);
      await audit(tx);
    });
  }

  return {
    async listCompanies(_actor, q) {
      const page = paging(q);
      const r = await deps.queries.listCompanies(q.state ? { state: q.state } : {}, { limit: page.limite, offset: page.desplazamiento });
      return { ...r, page: page.pagina, limit: page.limite };
    },

    getCompany: (_actor, companyId) => company(companyId),

    async certify(actor, companyId) {
      await transition(companyId, 'pendiente', 'certificada', 'empresa_no_pendiente', 'Solo se certifica una empresa pendiente', async (tx) => {
        if (!(await deps.companyVerifications.decideLatest(companyId, 'aprobada', actor.profileId, null, tx))) {
          throw new Conflicto('La empresa no tiene un envío de documentos pendiente', 'sin_verificacion_pendiente');
        }
        // D-30: los responsables invitados quedan activos con la certificación.
        await deps.identity.activateInvitedManagers(companyId, tx);
        await deps.audit({ actor, action: 'certificar_empresa', entity: 'empresa', entityId: companyId }, tx);
      });
      return company(companyId);
    },

    async reject(actor, companyId, observations) {
      await transition(companyId, 'pendiente', 'pendiente', 'empresa_no_pendiente', 'Solo se rechaza la verificación de una empresa pendiente', async (tx) => {
        if (!(await deps.companyVerifications.decideLatest(companyId, 'rechazada', actor.profileId, observations, tx))) {
          throw new Conflicto('La empresa no tiene un envío de documentos pendiente', 'sin_verificacion_pendiente');
        }
        await deps.audit({ actor, action: 'rechazar_empresa', entity: 'empresa', entityId: companyId }, tx);
      });
      return company(companyId);
    },

    async suspend(actor, companyId, reason) {
      await transition(companyId, 'certificada', 'suspendida', 'empresa_no_certificada', 'Solo se suspende una empresa certificada', async (tx) => {
        // La bitácora no tiene columna para el motivo: va al log de auditoría (D-24).
        await deps.audit({ actor, action: 'suspender_empresa', entity: 'empresa', entityId: companyId, detail: { motivo: reason } }, tx);
      });
      return company(companyId);
    },

    async reactivate(actor, companyId) {
      await transition(companyId, 'suspendida', 'certificada', 'empresa_no_suspendida', 'Solo se reactiva una empresa suspendida', async (tx) => {
        await deps.audit({ actor, action: 'reactivar_empresa', entity: 'empresa', entityId: companyId }, tx);
      });
      return company(companyId);
    },

    async listVerifications(_actor, q) {
      const page = paging(q);
      const r = await deps.queries.listVerifications(
        { ...(q.subject ? { subject: q.subject } : {}), ...(q.state ? { state: q.state } : {}) },
        { limit: page.limite, offset: page.desplazamiento });
      return { ...r, page: page.pagina, limit: page.limite };
    },

    getStaffVerification: (_actor, verificationId) => staffVerification(verificationId),

    async approveStaff(actor, verificationId) {
      await decideStaff(actor.profileId, verificationId, 'aprobada', null, (tx) =>
        deps.audit({ actor, action: 'aprobar_personal', entity: 'verificacion_personal', entityId: verificationId }, tx));
      return staffVerification(verificationId);
    },

    async rejectStaff(actor, verificationId, observations) {
      await decideStaff(actor.profileId, verificationId, 'rechazada', observations, (tx) =>
        deps.audit({ actor, action: 'rechazar_personal', entity: 'verificacion_personal', entityId: verificationId }, tx));
      return staffVerification(verificationId);
    },

    async documentUrl(actor, subject, documentId) {
      const path = subject === 'empresa'
        ? await deps.companyVerifications.documentPath(documentId)
        : await deps.staffVerifications.documentPath(documentId);
      if (!path) throw new NoEncontrado('Documento no encontrado', 'documento_no_encontrado');
      // RS-15/16: primero la bitácora; sin ella no se entrega la URL.
      await deps.audit({
        actor, action: 'ver_documento', entity: subject === 'empresa' ? 'documento_verificacion_empresa' : 'documento_verificacion_personal', entityId: documentId,
      });
      return { url: await deps.storage.urlFirmada(DOCUMENTS_BUCKET, path, DOCUMENT_URL_SECONDS), expiresInSeconds: DOCUMENT_URL_SECONDS };
    },
  };
}
