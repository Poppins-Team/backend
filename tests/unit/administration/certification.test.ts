import { beforeEach, describe, expect, it } from 'vitest';
import { createCertificationService } from '../../../src/application/administration/certification.js';
import type { AuditEvent } from '../../../src/application/audit/contract.js';
import type { AdminCompanyDetail, AdminStaffVerificationDetail } from '../../../src/domain/administration/repositories/review-queries.js';
import type { ActiveBooking } from '../../../src/domain/bookings/repositories/booking-lifecycle.js';
import type { BookingPolicy, CompanyOperationalState } from '../../../src/domain/catalog/repositories/company-status.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import { InMemoryStorage } from '../../support/doubles/other-doubles.js';

/** Certificación de empresas y verificación de personal (CP6.1) con dobles en memoria. */
const admin: ActorContext = { authId: 'a-1', role: 'administrador', profileId: 'adm-1', aal: 'aal2', accountStatus: 'active', level: 'operaciones' };

let companies: Map<string, { state: CompanyOperationalState; verifications: { state: string; adminId?: string; observations?: string | null }[]; invited: number }>;
let staffVerifications: Map<string, { staffId: string; state: 'pendiente' | 'aprobada' | 'rechazada'; latest: boolean }>;
let staffStatus: Map<string, string>;
let audits: AuditEvent[];
let events: { eventType: string; aggregate: string; aggregateId: string }[];
let storage: InMemoryStorage;
let suspensions: Map<string, BookingPolicy | null>;
let activeBookings: (ActiveBooking & { companyId: string })[];
let cancelled: string[];

const detail = (id: string): AdminCompanyDetail => {
  const c = companies.get(id)!;
  return {
    companyId: id, legalName: 'L', tradeName: 'T', rnc: '1', state: c.state, certifiedAt: null, createdAt: new Date(),
    pendingVerification: c.verifications.at(-1)?.state === 'pendiente', rating: 0, reviewCount: 0, businessEmail: 'e', phone: 'p',
    fiscalAddress: 'f', description: null, commissionRate: null, zones: [], managers: [], staffCount: 0, verifications: [],
  };
};

const staffDetail = (id: string): AdminStaffVerificationDetail => {
  const v = staffVerifications.get(id)!;
  return {
    verificationId: id, state: v.state, observations: null, submittedAt: new Date(), decidedAt: null, latest: v.latest,
    staff: { staffId: v.staffId, firstNames: 'A', lastNames: 'B', email: 'x', verificationStatus: staffStatus.get(v.staffId) ?? 'pendiente', accountStatus: 'activa' },
    company: { companyId: 'e-1', tradeName: 'T', state: 'certificada' }, documents: [], history: [],
  };
};

function service() {
  return createCertificationService({
    queries: {
      listCompanies: async () => ({ items: [], total: 0 }),
      companyDetail: async (id) => (companies.has(id) ? detail(id) : null),
      listVerifications: async () => ({ items: [], total: 0 }),
      staffVerification: async (id) => (staffVerifications.has(id) ? staffDetail(id) : null),
    },
    companyVerifications: {
      decideLatest: async (companyId, decision, adminId, observations) => {
        const last = companies.get(companyId)?.verifications.at(-1);
        if (!last || last.state !== 'pendiente') return false;
        Object.assign(last, { state: decision, adminId, observations });
        return true;
      },
      documentPath: async (id) => (id === 'doc-empresa' ? 'empresas/e-1/rnc.pdf' : null),
    },
    staffVerifications: {
      lockForDecision: async (id) => {
        const v = staffVerifications.get(id);
        return v ? { staffId: v.staffId, state: v.state, latest: v.latest } : null;
      },
      decide: async (id, decision) => {
        const v = staffVerifications.get(id)!;
        if (v.state !== 'pendiente') return false;
        v.state = decision;
        return true;
      },
      documentPath: async (id) => (id === 'doc-personal' ? 'empresas/e-1/personal/cedula.png' : null),
    },
    companyStatus: {
      lock: async (id) => (companies.has(id) ? { state: companies.get(id)!.state, commissionRate: null } : null),
      setState: async (id, state) => { companies.get(id)!.state = state; },
      markSuspended: async (id, policy) => { suspensions.set(id, policy); },
      clearSuspension: async (id) => { suspensions.delete(id); },
      suspension: async (id) => (suspensions.has(id) ? { since: new Date(), policy: suspensions.get(id) ?? null } : null),
      setCommission: async () => undefined,
    },
    bookings: {
      activeOfCompany: async (id) => activeBookings.filter((b) => b.companyId === id).map(({ companyId: _c, ...b }) => b),
      cancelConfirmedOfCompany: async (id) => {
        const confirmed = activeBookings.filter((b) => b.companyId === id && b.state === 'confirmada');
        for (const b of confirmed) cancelled.push(b.bookingId);
        return confirmed.map((b) => ({ bookingId: b.bookingId, code: b.code }));
      },
    },
    identity: {
      activateInvitedManagers: async (id) => {
        const n = companies.get(id)!.invited;
        companies.get(id)!.invited = 0;
        return n;
      },
      setStaffVerification: async (staffId, status) => { staffStatus.set(staffId, status); },
    },
    storage,
    audit: async (e) => { audits.push(e); },
    enqueue: async (e) => { events.push({ eventType: e.eventType, aggregate: e.aggregate, aggregateId: e.aggregateId }); },
    unitOfWork: { run: (work) => work({ type: 'transaction' } as never) },
  });
}

const codeOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string; httpStatus?: number }) => `${e.httpStatus}:${e.code}`);

beforeEach(async () => {
  companies = new Map([
    ['e-pend', { state: 'pendiente', verifications: [{ state: 'pendiente' }], invited: 2 }],
    ['e-sin', { state: 'pendiente', verifications: [{ state: 'rechazada' }], invited: 1 }],
    ['e-cert', { state: 'certificada', verifications: [{ state: 'aprobada' }], invited: 0 }],
  ]);
  staffVerifications = new Map([
    ['v-vieja', { staffId: 's-1', state: 'pendiente', latest: false }],
    ['v-nueva', { staffId: 's-1', state: 'pendiente', latest: true }],
  ]);
  staffStatus = new Map();
  suspensions = new Map();
  activeBookings = [];
  cancelled = [];
  audits = [];
  events = [];
  storage = new InMemoryStorage();
  await storage.upload('documentos-verificacion', 'empresas/e-1/rnc.pdf', Buffer.from('pdf'), 'application/pdf');
  await storage.upload('documentos-verificacion', 'empresas/e-1/personal/cedula.png', Buffer.from('png'), 'image/png');
});

describe('certificación y verificación', () => {
  it('PR-61-001 · certificar: pendiente → certificada, aprueba el envío vigente con el administrador, activa a los invitados y deja bitácora [RF-12, D-30, S15]', async () => {
    const view = await service().certify(admin, 'e-pend');
    expect(view.state).toBe('certificada');
    expect(companies.get('e-pend')!.verifications[0]).toMatchObject({ state: 'aprobada', adminId: 'adm-1' });
    expect(companies.get('e-pend')!.invited).toBe(0);
    expect(audits).toEqual([expect.objectContaining({ action: 'certificar_empresa', entity: 'empresa', entityId: 'e-pend' })]);
    expect(events).toEqual([{ eventType: 'empresa_certificada', aggregate: 'empresa', aggregateId: 'e-pend' }]); // CO-7: el correo a los responsables
  });

  it('PR-61-002 · certificar sin envío pendiente o una empresa no pendiente es 409 y no cambia nada; inexistente es 404 [S9, RS-07]', async () => {
    expect(await codeOf(service().certify(admin, 'e-sin'))).toBe('409:no_pending_verification');
    expect(await codeOf(service().certify(admin, 'e-cert'))).toBe('409:company_not_pending');
    expect(await codeOf(service().certify(admin, 'e-x'))).toBe('404:company_not_found');
    expect(audits).toEqual([]);
    expect(events).toEqual([]);
  });

  it('PR-61-003 · rechazar guarda las observaciones y la empresa sigue pendiente; suspender y reactivar solo desde su estado de origen, con bitácora y el motivo en el detalle [RF-12, D-30, S15]', async () => {
    const rejected = await service().reject(admin, 'e-pend', 'Póliza vencida');
    expect(rejected.state).toBe('pendiente');
    expect(companies.get('e-pend')!.verifications[0]).toMatchObject({ state: 'rechazada', observations: 'Póliza vencida' });
    expect(await codeOf(service().suspend(admin, 'e-pend', 'motivo'))).toBe('409:company_not_certified');
    expect((await service().suspend(admin, 'e-cert', 'Quejas')).state).toBe('suspendida');
    expect(await codeOf(service().suspend(admin, 'e-cert', 'otra vez'))).toBe('409:company_not_certified');
    expect((await service().reactivate(admin, 'e-cert')).state).toBe('certificada');
    expect(await codeOf(service().reactivate(admin, 'e-cert'))).toBe('409:company_not_suspended');
    expect(audits.map((a) => a.action)).toEqual(['rechazar_empresa', 'suspender_empresa', 'reactivar_empresa']);
    expect(events).toEqual([{ eventType: 'empresa_rechazada', aggregate: 'empresa', aggregateId: 'e-pend' }]);
    expect(audits[1]!.detail).toEqual({ motivo: 'Quejas' });
  });

  it('PR-134-006 · PB-15 · suspender con reservas activas: sin política → 409 company_has_active_bookings con la lista y nada cambia; mantener guarda la política; cancelar cancela solo las confirmadas y deja la cuenta en la bitácora [DEC-04]', async () => {
    const booking = (bookingId: string, state: 'confirmada' | 'en_camino' | 'en_ejecucion'): ActiveBooking & { companyId: string } =>
      ({ companyId: 'e-cert', bookingId, code: `PP-${bookingId}`, state, startsAt: new Date('2026-12-10T14:00:00Z'), createdAt: new Date('2026-12-01T10:00:00Z'), staffId: null });
    activeBookings = [booking('1', 'confirmada'), booking('2', 'en_camino'), booking('3', 'en_ejecucion')];

    const refused = await service().suspend(admin, 'e-cert', 'Quejas').catch((e: { httpStatus: number; code: string; details: { reservas: unknown[] } }) => e);
    expect(refused).toMatchObject({ httpStatus: 409, code: 'company_has_active_bookings' });
    expect((refused as { details: { reservas: unknown[] } }).details.reservas).toEqual([
      { codigo: 'PP-1', estado: 'confirmada', fecha: '2026-12-10T14:00:00.000Z' },
      { codigo: 'PP-2', estado: 'en_camino', fecha: '2026-12-10T14:00:00.000Z' },
      { codigo: 'PP-3', estado: 'en_ejecucion', fecha: '2026-12-10T14:00:00.000Z' },
    ]);
    expect(suspensions.size).toBe(0);
    expect(audits).toEqual([]);
    companies.get('e-cert')!.state = 'certificada'; // la transacción real se revierte; el doble en memoria no.

    // mantener: la empresa queda suspendida con la política guardada y ninguna reserva se cancela.
    await service().suspend(admin, 'e-cert', 'Quejas', 'mantener');
    expect(suspensions.get('e-cert')).toBe('mantener');
    expect(cancelled).toEqual([]);
    expect(audits[0]).toMatchObject({ action: 'suspender_empresa', detail: { motivo: 'Quejas', politicaReservas: 'mantener', reservasActivas: '3', reservasCanceladas: '0' } });

    // cancelar: solo las confirmadas se cancelan; las que están en curso siguen.
    await service().reactivate(admin, 'e-cert');
    expect(suspensions.has('e-cert')).toBe(false);
    audits = [];
    await service().suspend(admin, 'e-cert', 'Fraude', 'cancelar');
    expect(cancelled).toEqual(['1']);
    expect(audits[0]).toMatchObject({ detail: { politicaReservas: 'cancelar', reservasActivas: '3', reservasCanceladas: '1' } });

    // Sin reservas vivas la política es innecesaria: se suspende sin guardarla.
    companies.get('e-cert')!.state = 'certificada';
    suspensions.clear();
    activeBookings = [];
    await service().suspend(admin, 'e-cert', 'Cierre temporal');
    expect(suspensions.get('e-cert')).toBeNull();
  });

  it('PR-61-004 · aprobar al personal lo deja verificado; un envío reemplazado o ya decidido es 409; inexistente 404 [RN-04, D-31, S9]', async () => {
    expect(await codeOf(service().approveStaff(admin, 'v-vieja'))).toBe('409:verification_superseded');
    const approved = await service().approveStaff(admin, 'v-nueva');
    expect(approved.state).toBe('aprobada');
    expect(staffStatus.get('s-1')).toBe('aprobada');
    expect(await codeOf(service().rejectStaff(admin, 'v-nueva', 'tarde'))).toBe('409:verification_decided');
    expect(await codeOf(service().approveStaff(admin, 'v-x'))).toBe('404:verification_not_found');
    expect(audits).toEqual([expect.objectContaining({ action: 'aprobar_personal', entity: 'verificacion_personal', entityId: 'v-nueva' })]);
    expect(events).toEqual([{ eventType: 'personal_aprobado', aggregate: 'personal', aggregateId: 's-1' }]);
  });

  it('PR-61-005 · rechazar al personal lo deja rechazado (puede reenviar) y deja bitácora [D-31, S15]', async () => {
    staffVerifications.set('v-otra', { staffId: 's-2', state: 'pendiente', latest: true });
    expect((await service().rejectStaff(admin, 'v-otra', 'Cédula ilegible')).state).toBe('rechazada');
    expect(staffStatus.get('s-2')).toBe('rechazada');
    expect(audits.map((a) => a.action)).toEqual(['rechazar_personal']);
    expect(events).toEqual([{ eventType: 'personal_rechazado', aggregate: 'personal', aggregateId: 's-2' }]);
  });

  it('PR-61-006 · la URL de un documento vence a los 5 minutos y cada lectura deja una fila en la bitácora; un documento o tipo inexistente es 404 sin bitácora [RS-15, RS-16, S11, S15]', async () => {
    const svc = service();
    const company = await svc.documentUrl(admin, 'empresa', 'doc-empresa');
    expect(company.expiresInSeconds).toBe(300);
    expect(storage.read(company.url)?.toString()).toBe('pdf');
    const expires = Number(/expira=(\d+)/.exec(company.url)![1]);
    expect(expires - Date.now()).toBeLessThanOrEqual(300_000);
    expect(expires - Date.now()).toBeGreaterThan(290_000);
    await svc.documentUrl(admin, 'personal', 'doc-personal');
    expect(audits.map((a) => [a.action, a.entity, a.entityId])).toEqual([
      ['ver_documento', 'documento_verificacion_empresa', 'doc-empresa'],
      ['ver_documento', 'documento_verificacion_personal', 'doc-personal'],
    ]);
    expect(await codeOf(svc.documentUrl(admin, 'empresa', 'doc-personal'))).toBe('404:document_not_found');
    expect(audits).toHaveLength(2);
  });
});
