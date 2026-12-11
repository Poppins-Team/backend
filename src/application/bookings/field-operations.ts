import { randomUUID } from 'node:crypto';
import type { StaffAssignmentDetail, StaffBookingLock, StaffBookings } from '../../domain/bookings/repositories/staff-bookings.js';
import type { FileInspector } from '../../domain/common/file-inspector.js';
import type { FileStorage } from '../../domain/common/file-storage.js';
import type { Transaction, UnitOfWork } from '../../domain/common/unit-of-work.js';
import { Conflict, ValidationError, NotFound } from '../../shared/errors.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { EnqueueEvent, RecordAudit } from '../audit/contract.js';
import { ownerOf } from '../../domain/administration/on-behalf.js';
import type { StaffIncidentRecords } from '../support/contract.js';
import type { RecordTrackingEvents } from '../tracking/contract.js';
import { MAX_EVIDENCE_PHOTOS, MIN_EVIDENCE_PHOTOS, type FieldOperationsService, type StaffAssignmentView } from './contract.js';

export interface FieldOperationsDeps {
  bookings: StaffBookings;
  tracking: RecordTrackingEvents;
  incidents: StaffIncidentRecords;
  storage: Pick<FileStorage, 'upload' | 'delete' | 'signedUrl'>;
  fileInspector: FileInspector;
  enqueue: EnqueueEvent;
  unitOfWork: UnitOfWork;
  newId?: () => string;
  /** BACKEND-3 G7: solo para registrar una incidencia a nombre del personal. */
  audit?: RecordAudit;
}

const EVIDENCE_BUCKET = 'evidencias' as const;
/** Estados en los que el personal ve la calle (RS-18): una reserva cancelada ya no le hace falta. */
const FULL_ADDRESS = new Set(['confirmada', 'en_camino', 'en_ejecucion', 'completada']);
/** Una incidencia se reporta en campo: en camino o ejecutando (CP5.1). */
const INCIDENT_STATES = new Set(['en_camino', 'en_ejecucion']);

const notAllowed = (message: string, code = 'transition_not_allowed') => new Conflict(message, code);

/**
 * Operación en campo del personal (CP5.1, §7.1). Cada acción bloquea la reserva, la valida contra su estado, la
 * mueve con un `UPDATE` condicionado y deja su hito de seguimiento (con `id_personal`) y su evento en la outbox en la
 * misma transacción. Una reserva ajena o inexistente es 404 (RS-07).
 */
export function createFieldOperationsService(deps: FieldOperationsDeps): FieldOperationsService {
  const newId = deps.newId ?? randomUUID;
  const notFound = () => new NotFound('Asignación no encontrada', 'assignment_not_found');

  async function view(d: StaffAssignmentDetail): Promise<StaffAssignmentView> {
    const { evidencePaths, address, ...rest } = d;
    const full = FULL_ADDRESS.has(d.state);
    return {
      ...rest,
      address: full ? address : { alias: null, street: null, sector: address.sector, city: null, latitude: null, longitude: null },
      evidenceUrls: await Promise.all(evidencePaths.map((p) => deps.storage.signedUrl(EVIDENCE_BUCKET, p))),
    };
  }

  async function reload(staffId: string, bookingId: string): Promise<StaffAssignmentView> {
    const d = await deps.bookings.getForStaff(staffId, bookingId);
    if (!d) throw notFound();
    return view(d);
  }

  /** La reserva del personal, bloqueada; ajena o inexistente → 404. */
  async function locked(staffId: string, bookingId: string, tx: Transaction): Promise<StaffBookingLock> {
    const b = await deps.bookings.lockForStaff(staffId, bookingId, tx);
    if (!b) throw notFound();
    return b;
  }

  function requireCompleteable(state: string): void {
    if (state !== 'en_ejecucion') throw notAllowed('Solo se completa un servicio en ejecución (inicie antes la limpieza)');
  }

  return {
    async list(actor, q) {
      const page = normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });
      const result = await deps.bookings.listForStaff(actor.profileId, q.state ? { state: q.state } : {}, { limit: page.limit, offset: page.offset });
      return { ...result, page: page.page, limit: page.limit };
    },

    get: (actor, bookingId) => reload(actor.profileId, bookingId),

    async confirmReception(actor, bookingId) {
      const staffId = actor.profileId;
      await deps.unitOfWork.run(async (tx) => {
        const b = await locked(staffId, bookingId, tx);
        if (b.state !== 'confirmada') throw notAllowed('Solo se confirma la recepción de una reserva confirmada');
        if (b.receptionConfirmedAt) throw notAllowed('La recepción ya estaba confirmada', 'reception_already_confirmed');
        if (!(await deps.bookings.confirmReception(bookingId, staffId, tx))) throw notAllowed('La reserva cambió; intente de nuevo');
        await deps.tracking.record({ bookingId, staffId, type: 'recepcion_confirmada' }, tx);
        await deps.enqueue({ eventType: 'recepcion_confirmada', aggregate: 'reserva', aggregateId: bookingId, payload: { idPersonal: staffId } }, tx);
      });
      return reload(staffId, bookingId);
    },

    async startTrip(actor, bookingId, etaMinutes) {
      const staffId = actor.profileId;
      await deps.unitOfWork.run(async (tx) => {
        const b = await locked(staffId, bookingId, tx);
        if (b.state !== 'confirmada') throw notAllowed('Solo se inicia el trayecto de una reserva confirmada');
        if (!b.receptionConfirmedAt) throw notAllowed('Confirme primero la recepción de la asignación', 'reception_not_confirmed');
        if (!(await deps.bookings.startTrip(bookingId, staffId, tx))) throw notAllowed('La reserva cambió; intente de nuevo');
        await deps.tracking.record({ bookingId, staffId, type: 'en_camino', etaMinutes }, tx);
        await deps.enqueue({ eventType: 'personal_en_camino', aggregate: 'reserva', aggregateId: bookingId, payload: { etaMinutos: etaMinutes } }, tx);
      });
      return reload(staffId, bookingId);
    },

    async registerArrival(actor, bookingId) {
      const staffId = actor.profileId;
      await deps.unitOfWork.run(async (tx) => {
        const b = await locked(staffId, bookingId, tx);
        if (b.state !== 'en_camino') throw notAllowed('Solo se registra la llegada con el trayecto iniciado');
        if (b.arrivedAt) throw notAllowed('La llegada ya estaba registrada', 'arrival_already_registered');
        if (!(await deps.bookings.registerArrival(bookingId, staffId, tx))) throw notAllowed('La reserva cambió; intente de nuevo');
        // DC-5: la llegada deja su hito y avisa al canal (el hogar ve que llegó); la reserva sigue en_camino.
        await deps.tracking.record({ bookingId, staffId, type: 'llegada' }, tx);
        await deps.enqueue({ eventType: 'personal_llego', aggregate: 'reserva', aggregateId: bookingId }, tx);
      });
      return reload(staffId, bookingId);
    },

    async startCleaning(actor, bookingId) {
      const staffId = actor.profileId;
      await deps.unitOfWork.run(async (tx) => {
        const b = await locked(staffId, bookingId, tx);
        if (b.state !== 'en_camino') throw notAllowed('Solo se inicia la limpieza con el trayecto iniciado');
        if (!b.arrivedAt) throw notAllowed('Registre primero la llegada', 'arrival_not_registered');
        if (!(await deps.bookings.startCleaning(bookingId, staffId, tx))) throw notAllowed('La reserva cambió; intente de nuevo');
        await deps.tracking.record({ bookingId, staffId, type: 'inicio_limpieza' }, tx);
        await deps.enqueue({ eventType: 'servicio_iniciado', aggregate: 'reserva', aggregateId: bookingId }, tx);
      });
      return reload(staffId, bookingId);
    },

    async complete(actor, bookingId, input) {
      const staffId = actor.profileId;
      if (!actor.companyId) throw notFound();
      // Primero la propiedad (404) y el estado (409); después los archivos: una reserva ajena no revela nada.
      const current = await deps.bookings.getForStaff(staffId, bookingId);
      if (!current) throw notFound();
      requireCompleteable(current.state);
      if (input.photos.length < MIN_EVIDENCE_PHOTOS || input.photos.length > MAX_EVIDENCE_PHOTOS) {
        throw new ValidationError(`Adjunte entre ${MIN_EVIDENCE_PHOTOS} y ${MAX_EVIDENCE_PHOTOS} fotos de evidencia`, undefined, 'invalid_evidence');
      }
      // D-10: tipo real por contenido; las imágenes se reescriben sin EXIF ni GPS. Un PDF no es una foto.
      const inspected = await Promise.all(input.photos.map((p) => deps.fileInspector.inspectDocument(p)));
      if (inspected.some((f) => f.mime === 'application/pdf')) {
        throw new ValidationError('La evidencia debe ser una foto JPG o PNG', undefined, 'evidence_not_image');
      }

      const uploaded: string[] = [];
      try {
        for (const file of inspected) {
          // Todo lo de una empresa vive bajo su carpeta (como sus documentos y su logo).
          const path = `empresas/${actor.companyId}/reservas/${bookingId}/${newId()}.${file.extension}`;
          await deps.storage.upload(EVIDENCE_BUCKET, path, file.content, file.mime);
          uploaded.push(path);
        }
        await deps.unitOfWork.run(async (tx) => {
          const b = await locked(staffId, bookingId, tx);
          requireCompleteable(b.state);
          if (!(await deps.bookings.complete(bookingId, staffId, { closingNotes: input.closingNotes, evidencePaths: uploaded }, tx))) {
            throw notAllowed('La reserva cambió; intente de nuevo');
          }
          await deps.tracking.record({ bookingId, staffId, type: 'fin_limpieza' }, tx);
          await deps.tracking.record({ bookingId, staffId, type: 'completada' }, tx);
          // El canal de tiempo real se cierra solo: la política de M-003 no admite una reserva completada (RS-19).
          await deps.enqueue({ eventType: 'servicio_completado', aggregate: 'reserva', aggregateId: bookingId, payload: { evidencias: uploaded.length } }, tx);
        });
      } catch (e) {
        if (uploaded.length > 0) await deps.storage.delete(EVIDENCE_BUCKET, uploaded).catch(() => undefined);
        throw e;
      }
      return reload(staffId, bookingId);
    },

    async reportIncident(actor, bookingId, input, onBehalf) {
      // BACKEND-3 G7 (§3.1): el administrador la registra a nombre del personal de la reserva, con las mismas reglas.
      const staffId = ownerOf(actor, onBehalf);
      const incidentId = await deps.unitOfWork.run(async (tx) => {
        const b = await locked(staffId, bookingId, tx);
        if (!INCIDENT_STATES.has(b.state)) {
          throw notAllowed('Una incidencia se reporta en camino o durante el servicio', 'incident_not_allowed');
        }
        const id = await deps.incidents.open({
          bookingId, staffId, type: input.type, description: input.description, ...(onBehalf ? { createdByAdmin: actor.profileId } : {}),
        }, tx);
        await deps.enqueue({ eventType: 'incidencia_reportada', aggregate: 'incidencia', aggregateId: id, payload: { idReserva: bookingId, tipo: input.type } }, tx);
        if (onBehalf) {
          if (!deps.audit) throw new Error('Falta la bitácora para registrar una incidencia a nombre del personal');
          await deps.audit({
            actor, action: 'crear_incidencia', entity: 'incidencia', entityId: id, reason: onBehalf.reason,
            newValue: JSON.stringify({ idReserva: bookingId, idPersonal: staffId, tipo: input.type }),
          }, tx);
        }
        return id;
      });
      const incident = await deps.incidents.getForStaff(staffId, incidentId);
      if (!incident) throw new NotFound('Incidencia no encontrada', 'incident_not_found');
      return incident;
    },

    async listIncidents(actor, q) {
      const page = normalizePagination({ ...(q.page !== undefined ? { page: q.page } : {}), ...(q.limit !== undefined ? { limit: q.limit } : {}) });
      const result = await deps.incidents.listForStaff(actor.profileId, q.state ? { state: q.state } : {}, { limit: page.limit, offset: page.offset });
      return { ...result, page: page.page, limit: page.limit };
    },
  };
}
