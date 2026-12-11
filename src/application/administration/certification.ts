import type { CompanyVerifications } from '../../domain/administration/repositories/company-verifications.js';
import type { AdminReviewQueries } from '../../domain/administration/repositories/review-queries.js';
import type { StaffVerifications } from '../../domain/administration/repositories/staff-verifications.js';
import type { FileStorage } from '../../domain/common/file-storage.js';
import type { Transaction, UnitOfWork } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import { Conflict, NotFound } from '../../shared/errors.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
import type { CatalogCompanyStatus, CompanyOperationalState } from '../catalog/contract.js';
import type { BookingLifecycleService } from '../bookings/contract.js';
import type { AdminIdentityChanges } from '../identity/contract.js';
import { DOCUMENT_URL_SECONDS, type AdminCompanyDetail, type AdminStaffVerificationDetail, type CertificationService } from './contract.js';

export interface CertificationDeps {
  queries: AdminReviewQueries;
  companyVerifications: Pick<CompanyVerifications, 'decideLatest' | 'documentPath'>;
  staffVerifications: Pick<StaffVerifications, 'lockForDecision' | 'decide' | 'documentPath'>;
  companyStatus: CatalogCompanyStatus;
  identity: AdminIdentityChanges;
  /** B4 (DEC-04): las reservas vivas de la empresa al suspenderla. */
  bookings: Pick<BookingLifecycleService, 'activeOfCompany' | 'cancelConfirmedOfCompany'>;
  storage: Pick<FileStorage, 'signedUrl'>;
  audit: RecordAudit;
  /** CO-7: la decisión deja un evento en la outbox para el correo al interesado (sin payload). */
  enqueue: EnqueueEvent;
  unitOfWork: UnitOfWork;
  /** BACKEND-3 G7 (adenda): banco, número de cuenta y logo firmado de la empresa (los da catalog). */
  companyPayout?: (actor: ActorContext, companyId: string) => Promise<Pick<AdminCompanyDetail, 'bank' | 'accountNumber' | 'logoUrl'>>;
}

const DOCUMENTS_BUCKET = 'documentos-verificacion' as const;

/**
 * Certificación de empresas y verificación de personal (CP6.1, RF-12). Cada decisión bloquea la empresa o el envío,
 * valida el estado de origen (409 si no corresponde) y deja su fila en la bitácora en la misma transacción.
 */
export function createCertificationService(deps: CertificationDeps): CertificationService {
  const companyNotFound = () => new NotFound('Empresa no encontrada', 'company_not_found');
  const verificationNotFound = () => new NotFound('Verificación no encontrada', 'verification_not_found');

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
    normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });

  /** Cambia el estado de la empresa si está en `from`; si no, 409 con `code`. */
  async function transition(
    companyId: string, from: CompanyOperationalState, to: CompanyOperationalState, code: string, message: string,
    extra: (tx: Transaction) => Promise<void>,
  ): Promise<void> {
    await deps.unitOfWork.run(async (tx) => {
      const current = await deps.companyStatus.lock(companyId, tx);
      if (!current) throw companyNotFound();
      if (current.state !== from) throw new Conflict(message, code);
      if (from !== to) await deps.companyStatus.setState(companyId, to, tx);
      await extra(tx);
    });
  }

  async function decideStaff(actorId: string, verificationId: string, decision: 'aprobada' | 'rechazada', observations: string | null, audit: (tx: Transaction) => Promise<void>): Promise<void> {
    await deps.unitOfWork.run(async (tx) => {
      const v = await deps.staffVerifications.lockForDecision(verificationId, tx);
      if (!v) throw verificationNotFound();
      if (v.state !== 'pendiente') throw new Conflict('El envío ya fue decidido', 'verification_decided');
      // D-31: si el personal reenvió documentos, se decide el envío nuevo, no uno anterior.
      if (!v.latest) throw new Conflict('Hay un envío más reciente de este personal: decida ese', 'verification_superseded');
      if (!(await deps.staffVerifications.decide(verificationId, decision, actorId, observations, tx))) {
        throw new Conflict('El envío ya fue decidido', 'verification_decided');
      }
      // Desde la migración de Randy del 2026-11-27, el personal usa el mismo enum que su envío (`estado_verificacion`).
      await deps.identity.setStaffVerification(v.staffId, decision, tx);
      await audit(tx);
      await deps.enqueue({ eventType: decision === 'aprobada' ? 'personal_aprobado' : 'personal_rechazado', aggregate: 'personal', aggregateId: v.staffId }, tx);
    });
  }

  return {
    async listCompanies(_actor, q) {
      const page = paging(q);
      const { page: _page, limit: _limit, ...filter } = q;
      const r = await deps.queries.listCompanies(filter, { limit: page.limit, offset: page.offset });
      return { ...r, page: page.page, limit: page.limit };
    },

    async getCompany(actor, companyId) {
      const detail = await company(companyId);
      return deps.companyPayout ? { ...detail, ...(await deps.companyPayout(actor, companyId)) } : detail;
    },

    async certify(actor, companyId) {
      await transition(companyId, 'pendiente', 'certificada', 'company_not_pending', 'Solo se certifica una empresa pendiente', async (tx) => {
        if (!(await deps.companyVerifications.decideLatest(companyId, 'aprobada', actor.profileId, null, tx))) {
          throw new Conflict('La empresa no tiene un envío de documentos pendiente', 'no_pending_verification');
        }
        // D-30: los responsables invitados quedan activos con la certificación.
        await deps.identity.activateInvitedManagers(companyId, tx);
        await deps.audit({ actor, action: 'certificar_empresa', entity: 'empresa', entityId: companyId }, tx);
        await deps.enqueue({ eventType: 'empresa_certificada', aggregate: 'empresa', aggregateId: companyId }, tx);
      });
      return company(companyId);
    },

    async reject(actor, companyId, observations) {
      await transition(companyId, 'pendiente', 'pendiente', 'company_not_pending', 'Solo se rechaza la verificación de una empresa pendiente', async (tx) => {
        if (!(await deps.companyVerifications.decideLatest(companyId, 'rechazada', actor.profileId, observations, tx))) {
          throw new Conflict('La empresa no tiene un envío de documentos pendiente', 'no_pending_verification');
        }
        await deps.audit({ actor, action: 'rechazar_empresa', entity: 'empresa', entityId: companyId }, tx);
        await deps.enqueue({ eventType: 'empresa_rechazada', aggregate: 'empresa', aggregateId: companyId }, tx);
      });
      return company(companyId);
    },

    async suspend(actor, companyId, reason, bookingPolicy) {
      await transition(companyId, 'certificada', 'suspendida', 'company_not_certified', 'Solo se suspende una empresa certificada', async (tx) => {
        // DEC-04: con reservas vivas, la decisión es del administrador; sin política, 409 con la lista y no se cambia nada.
        const active = await deps.bookings.activeOfCompany(companyId, tx);
        if (active.length > 0 && !bookingPolicy) {
          throw new Conflict('La empresa tiene reservas activas: indique qué hacer con ellas (politicaReservas)', 'company_has_active_bookings', {
            reservas: active.map((b) => ({ codigo: b.code, estado: b.state, fecha: b.startsAt.toISOString() })),
          });
        }
        await deps.companyStatus.markSuspended(companyId, active.length > 0 ? bookingPolicy ?? null : null, tx);
        const cancelled = active.length > 0 && bookingPolicy === 'cancelar'
          ? await deps.bookings.cancelConfirmedOfCompany(companyId, 'La empresa fue suspendida', tx)
          : [];
        // La bitácora no tiene columna para el motivo: va al log de auditoría (D-24).
        await deps.audit({
          actor, action: 'suspender_empresa', entity: 'empresa', entityId: companyId,
          detail: { motivo: reason, ...(active.length > 0 && bookingPolicy ? { politicaReservas: bookingPolicy, reservasActivas: String(active.length), reservasCanceladas: String(cancelled.length) } : {}) },
        }, tx);
      });
      return company(companyId);
    },

    async reactivate(actor, companyId) {
      await transition(companyId, 'suspendida', 'certificada', 'company_not_suspended', 'Solo se reactiva una empresa suspendida', async (tx) => {
        await deps.companyStatus.clearSuspension(companyId, tx);
        await deps.audit({ actor, action: 'reactivar_empresa', entity: 'empresa', entityId: companyId }, tx);
      });
      return company(companyId);
    },

    async listVerifications(_actor, q) {
      const page = paging(q);
      const { page: _page, limit: _limit, ...filter } = q;
      const r = await deps.queries.listVerifications(filter, { limit: page.limit, offset: page.offset });
      return { ...r, page: page.page, limit: page.limit };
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
      if (!path) throw new NotFound('Documento no encontrado', 'document_not_found');
      // RS-15/16: primero la bitácora; sin ella no se entrega la URL.
      await deps.audit({
        actor, action: 'ver_documento', entity: subject === 'empresa' ? 'documento_verificacion_empresa' : 'documento_verificacion_personal', entityId: documentId,
      });
      return { url: await deps.storage.signedUrl(DOCUMENTS_BUCKET, path, DOCUMENT_URL_SECONDS), expiresInSeconds: DOCUMENT_URL_SECONDS };
    },
  };
}
