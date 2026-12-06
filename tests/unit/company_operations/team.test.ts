import { beforeEach, describe, expect, it } from 'vitest';
import type { OutboxEvent } from '../../../src/application/audit/contract.js';
import type { StaffVerificationDocument } from '../../../src/application/administration/contract.js';
import { createTeamService } from '../../../src/application/company_operations/team.js';
import type { AccountService, CreateAccountInput } from '../../../src/application/identity/contract.js';
import { scheduleProblem, type WeeklySlot } from '../../../src/domain/catalog/repositories/staff-skills.js';
import type { Transaction } from '../../../src/domain/common/unit-of-work.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import type { CompanyPeople, StaffMember } from '../../../src/domain/identity/repositories/company-people.js';
import { FileInspectorSharp } from '../../../src/infrastructure/adapters/file-inspector.js';
import { InMemoryStorage } from '../../support/doubles/other-doubles.js';
import { minimalPdf, pngImage } from '../../support/files.js';

/** Equipo de la empresa (CP4.2) con dobles: cuentas, personal, categorías y verificaciones en memoria. */
const TX: Transaction = { type: 'transaction' } as unknown as Transaction;
const actor: ActorContext = { authId: 'a-1', role: 'responsable', profileId: 'r-1', aal: 'aal1', accountStatus: 'active', companyId: 'e-1', companyStatus: 'certified' };

let storage: InMemoryStorage;
let staff: Map<string, StaffMember & { companyId: string }>;
let categories: Map<string, string[]>;
let schedules: Map<string, WeeklySlot[]>;
let verifications: { staffId: string; documents: readonly StaffVerificationDocument[] }[];
let events: OutboxEvent[];
let accountCalls: string[];
/** Si el personal tiene una reserva en camino o en ejecución. */
let activeWork = false;

const member = (id: string, companyId: string, over: Partial<StaffMember> = {}): StaffMember & { companyId: string } => ({
  staffId: id, firstNames: 'Ana', lastNames: 'Gómez', email: `${id}@x.do`, photoPath: null, zoneId: 'z-1', zoneName: 'Naco',
  accountStatus: 'activa', verificationStatus: 'pendiente', availability: 'disponible', createdAt: new Date(), companyId, ...over,
});

function accounts(): AccountService {
  return {
    create: async (_actor, input: CreateAccountInput) => {
      accountCalls.push(`create:${input.role}`);
      const id = `p-${staff.size + 1}`;
      if (input.zoneId === 'z-ajena') throw Object.assign(new Error('La zona no pertenece a la empresa'), { httpStatus: 400, code: 'invalid_zone' });
      // Igual que el servicio real: el perfil y el trabajo de los otros módulos van en una transacción; si falla, nada queda.
      const snapshot = new Map(staff);
      staff.set(id, member(id, 'e-1', { firstNames: input.firstNames, zoneId: input.zoneId ?? 'z-1' }));
      try {
        if (input.withinTransaction) await input.withinTransaction(TX, id);
      } catch (e) {
        staff = snapshot;
        categories.delete(id);
        schedules.delete(id);
        throw e;
      }
      return { authId: `auth-${id}`, profileId: id };
    },
    updateOwnCredentials: async () => undefined,
    editCredentials: async (_a, ref) => { accountCalls.push(`edit:${ref.profileId}`); },
    suspend: async (_a, ref) => { accountCalls.push(`suspend:${ref.profileId}`); },
    reactivate: async (_a, ref) => { accountCalls.push(`reactivate:${ref.profileId}`); },
    remove: async (_a, ref) => { accountCalls.push(`remove:${ref.profileId}`); return { outcome: 'anonymized' }; },
    closeSessions: async () => undefined,
    changeAdminLevel: async () => { throw new Error('unused: changeAdminLevel'); },
  };
}

function people(): CompanyPeople {
  return {
    listStaff: async (c) => [...staff.values()].filter((s) => s.companyId === c),
    getStaff: async (c, id) => { const s = staff.get(id); return s && s.companyId === c ? s : null; },
    setPhoto: async (c, id, path) => { const s = staff.get(id); if (!s || s.companyId !== c) return null; const previous = s.photoPath; s.photoPath = path; return { previous }; },
    updateStaff: async (c, id, changes) => {
      const s = staff.get(id);
      if (!s || s.companyId !== c) return 'not_found';
      if (changes.zoneId === 'z-ajena') return 'zone_not_in_company';
      Object.assign(s, Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)));
      return 'ok';
    },
    listManagers: async () => [],
    markVerificationPending: async (_c, id) => { const s = staff.get(id); if (s?.verificationStatus === 'rechazada') s.verificationStatus = 'pendiente'; },
  };
}

function service() {
  return createTeamService({
    accounts: accounts(), people: people(),
    skills: {
      get: async (id) => ({ categoryIds: categories.get(id) ?? [], schedule: schedules.get(id) ?? [] }),
      setCategories: async (id, ids) => {
        const missing = ids.filter((c) => !c.startsWith('cat-'));
        if (missing.length === 0) categories.set(id, [...ids]);
        return { missing };
      },
      setSchedule: async (id, s) => { schedules.set(id, [...s]); },
    },
    replacePendingDocuments: async (staffId, documents) => {
      const current = verifications.find((v) => v.staffId === staffId);
      if (!current) return null;
      const old = current.documents.map((d) => d.storagePath);
      current.documents = documents;
      return old;
    },
    openVerification: async (staffId, documents) => { verifications.push({ staffId, documents }); return `v-${verifications.length}`; },
    verificationHistory: async (id) => verifications.filter((v) => v.staffId === id).map((v, i) => ({
      verificationId: `v-${i}`, state: 'pendiente' as const, observations: null, submittedAt: new Date(), decidedAt: null, documentTypes: v.documents.map((d) => d.type),
    })),
    workload: { hasActiveWork: async () => activeWork },
    storage, fileInspector: new FileInspectorSharp(),
    enqueue: async (e) => { events.push(e); },
    unitOfWork: { run: (work) => work(TX) },
  });
}

const docs = async () => [{ type: 'cedula', content: await pngImage() }, { type: 'antecedentes_penales', content: minimalPdf() }];
const newStaff = { firstNames: 'Ana', lastNames: 'Gómez', email: 'ana@x.do', password: 'Ejemplo2026', policyVersion: '1.0', zoneId: 'z-1', categoryIds: ['cat-1'], schedule: [{ day: 1, start: '08:00', end: '17:00' }] };

beforeEach(() => {
  activeWork = false;
  storage = new InMemoryStorage();
  staff = new Map([['s-ajeno', member('s-ajeno', 'e-2')], ['s-verificado', member('s-verificado', 'e-1', { verificationStatus: 'aprobada' })]]);
  categories = new Map();
  schedules = new Map();
  verifications = [];
  events = [];
  accountCalls = [];
});

describe('equipo de la empresa', () => {
  it('PR-42-001 · el horario se valida: días 1 a 7, horas HH:MM, fin después del inicio y sin franjas solapadas el mismo día [CP4.2]', () => {
    expect(scheduleProblem([{ day: 1, start: '08:00', end: '12:00' }, { day: 1, start: '13:00', end: '17:00' }, { day: 2, start: '08:00', end: '12:00' }])).toBeNull();
    expect(scheduleProblem([{ day: 8, start: '08:00', end: '12:00' }])).toMatch(/día/);
    expect(scheduleProblem([{ day: 1, start: '8:00', end: '12:00' }])).toMatch(/HH:MM/);
    expect(scheduleProblem([{ day: 1, start: '12:00', end: '12:00' }])).toMatch(/posterior/);
    expect(scheduleProblem([{ day: 3, start: '08:00', end: '12:00' }, { day: 3, start: '11:30', end: '15:00' }])).toMatch(/solapan/);
  });

  it('PR-42-002 · crear personal: documentos subidos, cuenta de personal en la zona, categorías, horario, verificación y outbox en la misma transacción; nace pendiente y no asignable [D-31, CP4.2]', async () => {
    const created = await service().createStaff(actor, newStaff, await docs());
    expect(accountCalls).toEqual(['create:personal']);
    expect(created).toMatchObject({ verificationStatus: 'pendiente', assignable: false, categoryIds: ['cat-1'], schedule: newStaff.schedule });
    expect(verifications).toHaveLength(1);
    expect(verifications[0]!.documents.map((d) => d.type).sort()).toEqual(['antecedentes_penales', 'cedula']);
    expect([...storage.files.keys()].every((k) => k.startsWith('documentos-verificacion/empresas/e-1/personal/'))).toBe(true);
    expect(storage.files.size).toBe(2);
    expect(events).toEqual([{ eventType: 'verificacion_pendiente', aggregate: 'personal', aggregateId: created.staffId }]);
  });

  it('PR-42-003 · si algo falla (categoría inexistente o zona de otra empresa) no queda personal ni archivos (compensación) [§6.3, D-10]', async () => {
    await expect(service().createStaff(actor, { ...newStaff, categoryIds: ['otra'] }, await docs())).rejects.toMatchObject({ httpStatus: 400, code: 'invalid_category' });
    expect(storage.files.size).toBe(0);
    expect(verifications).toHaveLength(0);
    await expect(service().createStaff(actor, { ...newStaff, zoneId: 'z-ajena' }, await docs())).rejects.toMatchObject({ code: 'invalid_zone' });
    expect(storage.files.size).toBe(0);
    expect([...staff.keys()].sort()).toEqual(['s-ajeno', 's-verificado']);
  });

  it('PR-42-004 · sin los dos documentos o con un horario inválido es 400 antes de crear la cuenta o subir archivos [D-31, S5]', async () => {
    await expect(service().createStaff(actor, newStaff, [(await docs())[0]!])).rejects.toMatchObject({ httpStatus: 400, code: 'incomplete_documents' });
    await expect(service().createStaff(actor, { ...newStaff, schedule: [{ day: 1, start: '10:00', end: '09:00' }] }, await docs())).rejects.toMatchObject({ httpStatus: 400, code: 'invalid_schedule' });
    expect(accountCalls).toEqual([]);
    expect(storage.files.size).toBe(0);
  });

  it('PR-42-005 · personal de otra empresa es 404 en todas las operaciones sin llamar al servicio de cuentas ni subir archivos; una zona ajena al editar es 400 zona_invalida [RS-07, CP4.2]', async () => {
    const svc = service();
    for (const op of [
      () => svc.getStaff(actor, 's-ajeno'), () => svc.updateStaff(actor, 's-ajeno', { availability: 'vacaciones' }),
      () => svc.editStaffCredentials(actor, 's-ajeno', { password: 'Nueva2026x' }), () => svc.suspendStaff(actor, 's-ajeno'),
      () => svc.reactivateStaff(actor, 's-ajeno'), () => svc.removeStaff(actor, 's-ajeno'),
      async () => svc.resubmitStaffDocuments(actor, 's-ajeno', await docs()),
    ]) await expect(op()).rejects.toMatchObject({ httpStatus: 404 });
    expect(accountCalls).toEqual([]);
    expect(storage.files.size).toBe(0);
    await expect(svc.updateStaff(actor, 's-verificado', { zoneId: 'z-ajena' })).rejects.toMatchObject({ httpStatus: 400, code: 'invalid_zone' });
  });

  it('PR-42-006 · un personal verificado no reemplaza documentos (409); uno rechazado reenvía, abre una verificación nueva y vuelve a pendiente [D-31, RF-12]', async () => {
    const svc = service();
    await expect(svc.resubmitStaffDocuments(actor, 's-verificado', await docs())).rejects.toMatchObject({ httpStatus: 409, code: 'staff_verified' });
    staff.set('s-rechazado', member('s-rechazado', 'e-1', { verificationStatus: 'rechazada' }));
    const result = await svc.resubmitStaffDocuments(actor, 's-rechazado', await docs());
    expect(result.verificationStatus).toBe('pendiente');
    expect(verifications.map((v) => v.staffId)).toEqual(['s-rechazado']);
    expect(events.map((e) => e.eventType)).toEqual(['verificacion_pendiente']);
  });

  it('PB-23 · PR-42-006b · con una verificación pendiente el reenvío reemplaza los documentos de esa verificación: no abre otra, no avisa de nuevo y borra los archivos anteriores [D-31, RF-12]', async () => {
    const svc = service();
    const created = await svc.createStaff(actor, { ...newStaff }, await docs());
    const firstFiles = [...storage.files.keys()];
    expect(firstFiles).toHaveLength(2);
    events.length = 0;
    const result = await svc.resubmitStaffDocuments(actor, created.staffId, await docs());
    expect(result.verificationStatus).toBe('pendiente');
    expect(verifications).toHaveLength(1);
    expect(events).toEqual([]);
    const current = [...storage.files.keys()];
    expect(current).toHaveLength(2);
    expect(current.some((k) => firstFiles.includes(k))).toBe(false);
  });

  it('PR-102-003 · el personal cambia su propia disponibilidad (la empresa lo ve); con una reserva en camino o en ejecución no pasa a no_disponible ni a vacaciones (409) pero sí a disponible; otros roles → 404 [CO-2]', async () => {
    const self: ActorContext = { authId: 'a-s', role: 'personal', profileId: 's-verificado', aal: 'aal1', accountStatus: 'active', companyId: 'e-1', companyStatus: 'certified', verificationStatus: 'verified' };
    const svc = service();
    expect(await svc.updateOwnAvailability(self, 'vacaciones')).toMatchObject({ staffId: 's-verificado', availability: 'vacaciones', assignable: false });
    expect((await svc.getStaff(actor, 's-verificado')).availability).toBe('vacaciones');
    activeWork = true;
    await expect(svc.updateOwnAvailability(self, 'no_disponible')).rejects.toMatchObject({ httpStatus: 409, code: 'staff_on_duty' });
    await expect(svc.updateOwnAvailability(self, 'vacaciones')).rejects.toMatchObject({ httpStatus: 409, code: 'staff_on_duty' });
    expect((await svc.getStaff(actor, 's-verificado')).availability).toBe('vacaciones');
    expect(await svc.updateOwnAvailability(self, 'disponible')).toMatchObject({ availability: 'disponible', assignable: true });
    await expect(svc.updateOwnAvailability(actor, 'vacaciones')).rejects.toMatchObject({ httpStatus: 404 });
  });
});
