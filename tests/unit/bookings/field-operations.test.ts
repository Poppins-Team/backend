import { beforeEach, describe, expect, it } from 'vitest';
import type { OutboxEvent } from '../../../src/application/audit/contract.js';
import { createFieldOperationsService } from '../../../src/application/bookings/field-operations.js';
import type { Incident } from '../../../src/application/support/contract.js';
import type { BookingState } from '../../../src/domain/bookings/repositories/bookings.js';
import type { StaffAssignmentDetail } from '../../../src/domain/bookings/repositories/staff-bookings.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import { FileInspectorSharp } from '../../../src/infrastructure/adapters/file-inspector.js';
import { AlmacenMemoria } from '../../support/doubles/other-doubles.js';
import { exifOf, jpegWithExif, minimalPdf, pngImage } from '../../support/files.js';

/** Operación en campo del personal (CP5.1) con una reserva en memoria y el inspector de archivos real. */
const actor: ActorContext = {
  authId: 'a-1', role: 'personal', profileId: 'p-1', aal: 'aal1', accountStatus: 'active', companyId: 'e-1', companyStatus: 'certified', verificationStatus: 'verified',
};
const other: ActorContext = { ...actor, authId: 'a-2', profileId: 'p-2' };

interface MemBooking {
  bookingId: string; staffId: string; state: BookingState; receptionConfirmedAt: Date | null; actualStart: Date | null; actualEnd: Date | null;
  closingNotes: string | null; evidencePaths: string[];
}

let booking: MemBooking;
let tracking: { staffId: string; type: string; etaMinutes?: number }[];
let events: OutboxEvent[];
let incidents: (Incident & { staffId: string })[];
let storage: AlmacenMemoria;
/** Si se activa, el `UPDATE` de completar no encuentra la reserva como esperaba (otra petición la movió). */
let raceOnComplete: boolean;

function detail(): StaffAssignmentDetail {
  return {
    bookingId: booking.bookingId, code: 'PP-AAAAAA', state: booking.state, startsAt: new Date('2030-01-01T14:00:00Z'), endsAt: new Date('2030-01-01T16:00:00Z'),
    categoryName: 'General', companyName: 'Limpia', sector: 'Naco',
    address: { alias: 'Casa', street: 'Calle 1', sector: 'Naco', city: 'Santo Domingo' }, rooms: 3, notes: 'Tocar el timbre dos veces', addons: ['Nevera'],
    assignedAt: new Date(), receptionConfirmedAt: booking.receptionConfirmedAt, actualStart: booking.actualStart, actualEnd: booking.actualEnd,
    closingNotes: booking.closingNotes, evidencePaths: [...booking.evidencePaths],
  };
}

const mine = (staffId: string, id: string) => staffId === booking.staffId && id === booking.bookingId;
const move = (from: BookingState, staffId: string, id: string, change: Partial<MemBooking>) => {
  if (!mine(staffId, id) || booking.state !== from) return false;
  Object.assign(booking, change);
  return true;
};

function service() {
  return createFieldOperationsService({
    bookings: {
      listForStaff: async (staffId) => (staffId === booking.staffId ? { items: [detail()], total: 1 } : { items: [], total: 0 }),
      getForStaff: async (staffId, id) => (mine(staffId, id) ? detail() : null),
      lockForStaff: async (staffId, id) => (mine(staffId, id) ? { bookingId: id, state: booking.state, receptionConfirmedAt: booking.receptionConfirmedAt } : null),
      confirmReception: async (id, staffId) => !booking.receptionConfirmedAt && move('confirmada', staffId, id, { receptionConfirmedAt: new Date() }),
      startTrip: async (id, staffId) => !!booking.receptionConfirmedAt && move('confirmada', staffId, id, { state: 'en_camino' }),
      registerArrival: async (id, staffId) => move('en_camino', staffId, id, { state: 'en_ejecucion', actualStart: new Date() }),
      complete: async (id, staffId, input) => !raceOnComplete
        && move('en_ejecucion', staffId, id, { state: 'completada', actualEnd: new Date(), closingNotes: input.closingNotes, evidencePaths: [...input.evidencePaths] }),
    },
    tracking: { record: async (e) => { tracking.push({ staffId: e.staffId, type: e.type, ...(e.etaMinutes !== undefined ? { etaMinutes: e.etaMinutes } : {}) }); } },
    incidents: {
      open: async (i) => {
        const id = `i-${incidents.length + 1}`;
        incidents.push({ incidentId: id, bookingId: i.bookingId, bookingCode: 'PP-AAAAAA', type: i.type, description: i.description, state: 'abierta', createdAt: new Date(), resolvedAt: null, staffId: i.staffId });
        return id;
      },
      listForStaff: async (staffId) => {
        const items = incidents.filter((i) => i.staffId === staffId);
        return { items, total: items.length };
      },
      getForStaff: async (staffId, id) => incidents.find((i) => i.staffId === staffId && i.incidentId === id) ?? null,
    },
    storage,
    fileInspector: new FileInspectorSharp(),
    enqueue: async (e) => { events.push(e); },
    unitOfWork: { ejecutar: (work) => work({ tipo: 'transaccion' } as never) },
  });
}

const withState = (state: BookingState, over: Partial<MemBooking> = {}) => { Object.assign(booking, { state, ...over }); };
const codeOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { codigo?: string; estadoHttp?: number }) => `${e.estadoHttp}:${e.codigo}`);
const evidenceFiles = () => [...storage.archivos.keys()].filter((k) => k.startsWith('evidencias/'));

beforeEach(() => {
  booking = { bookingId: 'r-1', staffId: 'p-1', state: 'confirmada', receptionConfirmedAt: null, actualStart: null, actualEnd: null, closingNotes: null, evidencePaths: [] };
  tracking = [];
  events = [];
  incidents = [];
  storage = new AlmacenMemoria();
  raceOnComplete = false;
});

describe('operación en campo del personal', () => {
  it('PR-51-001 · confirmar la recepción deja el hito recepcion_confirmada con el id del personal y su evento; repetirla es 409 [§7.1, S9]', async () => {
    const view = await service().confirmReception(actor, 'r-1');
    expect(view.receptionConfirmedAt).toBeInstanceOf(Date);
    expect(view.state).toBe('confirmada');
    expect(tracking).toEqual([{ staffId: 'p-1', type: 'recepcion_confirmada' }]);
    expect(events.map((e) => e.eventType)).toEqual(['recepcion_confirmada']);
    expect(await codeOf(service().confirmReception(actor, 'r-1'))).toBe('409:recepcion_ya_confirmada');
    withState('en_camino');
    expect(await codeOf(service().confirmReception(actor, 'r-1'))).toBe('409:transicion_no_permitida');
  });

  it('PR-51-002 · iniciar el trayecto exige la recepción confirmada (409); con ella pasa a en_camino con hito y ETA y encola personal_en_camino [§7.1, S9]', async () => {
    expect(await codeOf(service().startTrip(actor, 'r-1', 20))).toBe('409:recepcion_no_confirmada');
    expect(tracking).toEqual([]);
    withState('confirmada', { receptionConfirmedAt: new Date() });
    const view = await service().startTrip(actor, 'r-1', 20);
    expect(view.state).toBe('en_camino');
    expect(tracking).toEqual([{ staffId: 'p-1', type: 'en_camino', etaMinutes: 20 }]);
    expect(events).toEqual([expect.objectContaining({ eventType: 'personal_en_camino', aggregateId: 'r-1', payload: { etaMinutos: 20 } })]);
    expect(await codeOf(service().startTrip(actor, 'r-1', 20))).toBe('409:transicion_no_permitida');
  });

  it('PR-51-003 · registrar la llegada solo desde en_camino: pasa a en_ejecucion con hora de inicio y los hitos llegada e inicio_limpieza en orden [§7.1, S9]', async () => {
    expect(await codeOf(service().registerArrival(actor, 'r-1'))).toBe('409:transicion_no_permitida');
    withState('en_camino', { receptionConfirmedAt: new Date() });
    const view = await service().registerArrival(actor, 'r-1');
    expect(view.state).toBe('en_ejecucion');
    expect(view.actualStart).toBeInstanceOf(Date);
    expect(tracking.map((t) => t.type)).toEqual(['llegada', 'inicio_limpieza']);
    expect(tracking.every((t) => t.staffId === 'p-1')).toBe(true);
    expect(events.map((e) => e.eventType)).toEqual(['servicio_iniciado']);
  });

  it('PR-51-004 · completar sin haber iniciado (confirmada o en_camino) es 409 y no sube ninguna foto [CP5.1, S9]', async () => {
    const photo = await jpegWithExif();
    for (const state of ['confirmada', 'en_camino'] as const) {
      withState(state, { receptionConfirmedAt: new Date() });
      expect(await codeOf(service().complete(actor, 'r-1', { closingNotes: null, photos: [photo] }))).toBe('409:transicion_no_permitida');
    }
    expect(evidenceFiles()).toEqual([]);
    expect(tracking).toEqual([]);
  });

  it('PR-51-005 · sin fotos, con más de 5 o con un PDF es 400 y no sube nada [CP5.1, S11]', async () => {
    withState('en_ejecucion', { receptionConfirmedAt: new Date() });
    const photo = await pngImage();
    expect(await codeOf(service().complete(actor, 'r-1', { closingNotes: null, photos: [] }))).toBe('400:evidencias_invalidas');
    expect(await codeOf(service().complete(actor, 'r-1', { closingNotes: null, photos: Array.from({ length: 6 }, () => photo) }))).toBe('400:evidencias_invalidas');
    expect(await codeOf(service().complete(actor, 'r-1', { closingNotes: null, photos: [photo, minimalPdf()] }))).toBe('400:evidencia_no_imagen');
    expect(evidenceFiles()).toEqual([]);
    expect(booking.state).toBe('en_ejecucion');
  });

  it('PR-51-006 · completar: las fotos se guardan sin EXIF bajo la carpeta de la empresa, con notas, hitos fin_limpieza y completada, outbox y URL firmadas [§7.1, D-10, S11]', async () => {
    withState('en_ejecucion', { receptionConfirmedAt: new Date(), actualStart: new Date() });
    const view = await service().complete(actor, 'r-1', { closingNotes: 'Todo limpio', photos: [await jpegWithExif(), await pngImage()] });
    expect(view.state).toBe('completada');
    expect(view.closingNotes).toBe('Todo limpio');
    expect(view.actualEnd).toBeInstanceOf(Date);
    expect(booking.evidencePaths).toHaveLength(2);
    expect(booking.evidencePaths.every((p) => p.startsWith('empresas/e-1/reservas/r-1/'))).toBe(true);
    expect(evidenceFiles()).toHaveLength(2);
    const jpeg = storage.archivos.get(`evidencias/${booking.evidencePaths.find((p) => p.endsWith('.jpg'))}`)!;
    expect(await exifOf(jpeg.contenido)).toBeUndefined();
    expect(tracking.map((t) => t.type)).toEqual(['fin_limpieza', 'completada']);
    expect(events).toEqual([expect.objectContaining({ eventType: 'servicio_completado', payload: { evidencias: 2 } })]);
    expect(view.evidenceUrls).toHaveLength(2);
    expect(view.evidenceUrls.every((u) => storage.leer(u) !== null)).toBe(true);
  });

  it('PR-51-007 · si la reserva cambió entre la validación y el cierre, es 409 y las fotos subidas se borran (compensación) [§6.3, D-10]', async () => {
    withState('en_ejecucion', { receptionConfirmedAt: new Date() });
    raceOnComplete = true;
    expect(await codeOf(service().complete(actor, 'r-1', { closingNotes: null, photos: [await pngImage()] }))).toBe('409:transicion_no_permitida');
    expect(evidenceFiles()).toEqual([]);
    expect(tracking).toEqual([]);
    expect(events).toEqual([]);
  });

  it('PR-51-008 · la reserva de otro personal o inexistente es 404 en todas las acciones, sin hitos, eventos ni archivos [RS-07, S3]', async () => {
    withState('en_ejecucion', { receptionConfirmedAt: new Date() });
    const svc = service();
    const photo = await pngImage();
    const attempts = [
      () => svc.get(other, 'r-1'), () => svc.confirmReception(other, 'r-1'), () => svc.startTrip(other, 'r-1', 10), () => svc.registerArrival(other, 'r-1'),
      () => svc.complete(other, 'r-1', { closingNotes: null, photos: [photo] }), () => svc.reportIncident(other, 'r-1', { type: 'otro', description: 'x' }),
      () => svc.get(actor, 'r-otra'),
    ];
    for (const a of attempts) expect(await codeOf(a())).toBe('404:asignacion_no_encontrada');
    expect(tracking).toEqual([]);
    expect(events).toEqual([]);
    expect(evidenceFiles()).toEqual([]);
    expect((await svc.list(other, {})).total).toBe(0);
  });

  it('PR-51-009 · una incidencia se reporta solo en camino o en ejecución (409 fuera), encola incidencia_reportada y se lista solo para su autor [CP5.1, RS-07]', async () => {
    const svc = service();
    for (const state of ['confirmada', 'completada', 'cancelada'] as const) {
      withState(state);
      expect(await codeOf(svc.reportIncident(actor, 'r-1', { type: 'cliente_ausente', description: 'Nadie abre' }))).toBe('409:incidencia_no_permitida');
    }
    withState('en_camino', { receptionConfirmedAt: new Date() });
    const incident = await svc.reportIncident(actor, 'r-1', { type: 'cliente_ausente', description: 'Nadie abre' });
    expect(incident).toMatchObject({ bookingId: 'r-1', type: 'cliente_ausente', description: 'Nadie abre', state: 'abierta' });
    expect(events).toEqual([expect.objectContaining({ eventType: 'incidencia_reportada', aggregate: 'incidencia', aggregateId: incident.incidentId, payload: { idReserva: 'r-1', tipo: 'cliente_ausente' } })]);
    expect(booking.state).toBe('en_camino');
    expect((await svc.listIncidents(actor, {})).items.map((i) => i.incidentId)).toEqual([incident.incidentId]);
    expect((await svc.listIncidents(other, {})).total).toBe(0);
  });

  it('PR-51-010 · el detalle trae la dirección completa y las indicaciones; en una cancelada solo el sector [RS-18, S13]', async () => {
    const live = await service().get(actor, 'r-1');
    expect(live.address).toEqual({ alias: 'Casa', street: 'Calle 1', sector: 'Naco', city: 'Santo Domingo' });
    expect(live.notes).toBe('Tocar el timbre dos veces');
    withState('cancelada');
    expect((await service().get(actor, 'r-1')).address).toEqual({ alias: null, street: null, sector: 'Naco', city: null });
  });
});
