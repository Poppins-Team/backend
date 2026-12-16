import { fixedSettings } from '../../support/settings.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { VerificationDocument } from '../../../src/application/administration/contract.js';
import type { OutboxEvent } from '../../../src/application/audit/contract.js';
import type { NewCompany } from '../../../src/application/catalog/contract.js';
import type { CompanyRegistration, RegistrationService } from '../../../src/application/identity/contract.js';
import { createRegistrationService } from '../../../src/application/identity/registration.js';
import { createProfileService } from '../../../src/application/identity/profile.js';
import { createOpenTicket } from '../../../src/application/support/open-ticket.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import type { OwnProfileChanges, OwnProfiles } from '../../../src/domain/identity/repositories/own-profiles.js';
import type { NewTicket } from '../../../src/domain/support/repositories/tickets.js';
import { FileInspectorSharp } from '../../../src/infrastructure/adapters/file-inspector.js';
import { Conflict, ExternalServiceUnavailable, NotFound } from '../../../src/shared/errors.js';
import { InMemoryAuthAdmin } from '../../support/doubles/in-memory-auth-admin.js';
import { auditSpy, FakeUnitOfWork, InMemoryAccounts } from '../../support/doubles/in-memory-accounts.js';
import { InMemoryStorage } from '../../support/doubles/other-doubles.js';
import { fakeExecutable, jpegWithExif, minimalPdf, pngImage } from '../../support/files.js';

/** Registro y perfil propio (CP2.4) con dobles: Auth, perfiles, almacén y contratos de los otros módulos. */
const PASSWORD = 'Clave-Prueba-2026'; // gitleaks:allow (ficticia)

/** Auth en memoria donde algunas credenciales son de Google (el doble base solo tiene proveedor email). */
class AuthWithGoogle extends InMemoryAuthAdmin {
  readonly googleIds = new Set<string>();
  override async get(idAuth: string) {
    const c = await super.get(idAuth);
    return c && this.googleIds.has(idAuth) ? { ...c, providers: ['google'] } : c;
  }
}

let auth: AuthWithGoogle;
let accounts: InMemoryAccounts;
let storage: InMemoryStorage;
let companies: NewCompany[];
let verifications: { companyId: string; documents: readonly VerificationDocument[] }[];
let events: OutboxEvent[];
let failCompany: Error | null;
let service: RegistrationService;

const live = () => auth.calls.filter((c) => c === 'create').length - auth.calls.filter((c) => c === 'delete').length;

beforeEach(() => {
  auth = new AuthWithGoogle();
  accounts = new InMemoryAccounts();
  storage = new InMemoryStorage();
  companies = [];
  verifications = [];
  events = [];
  failCompany = null;
  service = createRegistrationService({
    auth, accounts, unitOfWork: new FakeUnitOfWork(accounts), storage, fileInspector: new FileInspectorSharp(),
    registerPendingCompany: async (c) => { if (failCompany) throw failCompany; companies.push(c); },
    openCompanyVerification: async (companyId, documents) => { verifications.push({ companyId, documents }); return 'verificacion-1'; },
    enqueueEvent: async (e) => { events.push(e); },
    confirmEmailOnCreate: true,
  });
});

async function companyInput(): Promise<{ input: CompanyRegistration; docs: { type: 'rnc' | 'poliza' | 'representante_legal'; content: Buffer }[] }> {
  return {
    input: {
      company: { legalName: 'Limpia SRL', tradeName: 'Limpia', rnc: '101234567', businessEmail: 'Info@Limpia.Invalid', phone: '809-555-0000', fiscalAddress: 'Calle 1' },
      zones: [{ zone: 'Piantini', province: 'Distrito Nacional' }],
      manager: { firstNames: 'Rosa', lastNames: 'Resp', email: 'rosa@limpia.invalid', password: PASSWORD, policyVersion: '1.0' },
    },
    docs: [
      { type: 'rnc', content: minimalPdf() },
      { type: 'poliza', content: await pngImage() },
      { type: 'representante_legal', content: await jpegWithExif() },
    ],
  };
}

describe('registro', () => {
  it('PR-24-003 · registrar un hogar crea credencial con rol, perfil, teléfono y consentimiento con la IP; si la base falla no queda credencial [RN-14, §6.3]', async () => {
    const { profileId } = await service.registerHousehold(
      { firstNames: 'Ana', lastNames: 'Hogar', email: ' Ana@X.Invalid ', password: PASSWORD, phone: '809-555-1234', policyVersion: '2.0' }, { ip: '203.0.113.7' });
    const stored = accounts.get('hogar', profileId)!;
    expect(stored).toMatchObject({ email: 'ana@x.invalid', firstNames: 'Ana' });
    expect((await auth.get(stored.authId!))?.appMetadata).toEqual({ rol: 'hogar', id_perfil: profileId });
    expect(accounts.consents).toEqual([{ authId: stored.authId, role: 'hogar', policyVersion: '2.0', channel: 'app', ip: '203.0.113.7' }]);

    accounts.failOn = { method: 'recordConsent', error: new ExternalServiceUnavailable() };
    const before = live();
    await expect(service.registerHousehold({ firstNames: 'B', lastNames: 'B', email: 'b@x.invalid', password: PASSWORD, policyVersion: '2.0' }, { ip: null }))
      .rejects.toMatchObject({ httpStatus: 503 });
    expect(live()).toBe(before);
    expect([...accounts.rows.values()].some((r) => r.email === 'b@x.invalid')).toBe(false);

    await expect(service.registerHousehold({ firstNames: 'C', lastNames: 'C', email: 'ana@x.invalid', password: PASSWORD, policyVersion: '2.0' }, { ip: null }))
      .rejects.toMatchObject({ httpStatus: 409, code: 'registration_not_completed' });
    await expect(service.registerHousehold({ firstNames: 'D', lastNames: 'D', email: 'd@x.invalid', password: 'solo-letras', policyVersion: '2.0' }, { ip: null }))
      .rejects.toMatchObject({ httpStatus: 400, code: 'weak_password' });
  });

  it('PR-24-004 · registrar una empresa: credencial, documentos sin EXIF en rutas aleatorias, empresa pendiente, responsable invitado, verificación y evento [D-30, RS-16]', async () => {
    const { input, docs } = await companyInput();
    const { companyId, managerId } = await service.registerCompany(input, docs, { ip: '198.51.100.2' });

    expect(companies).toHaveLength(1);
    expect(companies[0]).toMatchObject({ companyId, rnc: '101234567', businessEmail: 'info@limpia.invalid', zones: [{ zone: 'Piantini', province: 'Distrito Nacional' }] });
    expect(accounts.get('responsable', managerId)).toMatchObject({ companyId, accountStatus: 'invited', email: 'rosa@limpia.invalid' });
    expect(verifications[0]?.companyId).toBe(companyId);
    const paths = verifications[0]!.documents.map((d) => d.storagePath);
    for (const p of paths) expect(p).toMatch(new RegExp(`^empresas/${companyId}/[0-9a-f-]{36}\\.(pdf|png|jpg)$`));
    expect([...storage.files.keys()].sort()).toEqual(paths.map((p) => `documentos-verificacion/${p}`).sort());
    const photo = storage.files.get(`documentos-verificacion/${verifications[0]!.documents.find((d) => d.type === 'representante_legal')!.storagePath}`)!;
    expect(photo.tipo).toBe('image/jpeg');
    expect(photo.contenido.includes(Buffer.from('CamaraDePrueba'))).toBe(false);
    expect(events).toEqual([{ eventType: 'verificacion_pendiente', aggregate: 'empresa', aggregateId: companyId }]);
    expect(accounts.consents.at(-1)).toMatchObject({ role: 'responsable', channel: 'web', ip: '198.51.100.2' });
  });

  it('PR-142-003 · PB-34 · registrar una empresa con zonas por idSector: la zona y la provincia salen del catálogo; un sector inexistente o inactivo es 404 antes de crear la credencial [BACKEND-3 G2, D-4]', async () => {
    const SECTOR = '00000000-0000-4000-8000-0000000000aa';
    const withSectors = createRegistrationService({
      auth, accounts, unitOfWork: new FakeUnitOfWork(accounts), storage, fileInspector: new FileInspectorSharp(),
      registerPendingCompany: async (c) => { companies.push(c); },
      openCompanyVerification: async () => 'verificacion-1', enqueueEvent: async () => undefined, confirmEmailOnCreate: true,
      resolveSector: async (id) => {
        if (id !== SECTOR) throw new NotFound('Sector no encontrado', 'sector_not_found');
        return { sectorId: SECTOR, name: 'Naco', province: 'Distrito Nacional' };
      },
    });
    const { input, docs } = await companyInput();
    await withSectors.registerCompany({ ...input, zones: [{ sectorId: SECTOR }, { zone: ' Gazcue ', province: 'Distrito Nacional' }] }, docs, { ip: null });
    expect(companies[0]?.zones).toEqual([
      { zone: 'Naco', province: 'Distrito Nacional', sectorId: SECTOR },
      { zone: 'Gazcue', province: 'Distrito Nacional', sectorId: null },
    ]);

    const before = live();
    const other = { ...input, manager: { ...input.manager, email: 'otra@limpia.invalid' }, zones: [{ sectorId: '00000000-0000-4000-8000-0000000000bb' }] };
    await expect(withSectors.registerCompany(other, docs, { ip: null })).rejects.toMatchObject({ httpStatus: 404, code: 'sector_not_found' });
    expect(live()).toBe(before);
  });

  it('PR-24-005 · un RNC repetido (o cualquier falla de la base) no deja credencial ni archivos [CP2.4, §6.3]', async () => {
    const { input, docs } = await companyInput();
    failCompany = new Conflict('Ya existe una empresa registrada con ese RNC o correo empresarial', 'duplicate_company');
    const before = live();
    await expect(service.registerCompany(input, docs, { ip: null })).rejects.toMatchObject({ httpStatus: 409, code: 'duplicate_company' });
    expect(live()).toBe(before);
    expect(storage.files.size).toBe(0);
    expect(accounts.rows.size).toBe(0);
  });

  it('PR-24-006 · documentos incompletos, repetidos o un ejecutable renombrado se rechazan antes de crear la credencial [S11, CP2.4]', async () => {
    const { input, docs } = await companyInput();
    const before = live();
    await expect(service.registerCompany(input, docs.slice(0, 2), { ip: null })).rejects.toMatchObject({ code: 'incomplete_documents' });
    await expect(service.registerCompany(input, [...docs.slice(0, 2), { type: 'rnc', content: minimalPdf() }], { ip: null }))
      .rejects.toMatchObject({ code: 'incomplete_documents' });
    await expect(service.registerCompany(input, [{ type: 'rnc', content: fakeExecutable() }, ...docs.slice(1)], { ip: null }))
      .rejects.toMatchObject({ httpStatus: 400, code: 'file_type_not_allowed' });
    expect(live()).toBe(before);
    expect(storage.files.size).toBe(0);
  });

  it('PR-24-007 · completar con Google: solo una credencial de Google sin rol; queda hogar con su perfil; si la base falla se restaura el app_metadata [D-33]', async () => {
    const { idAuth } = await auth.create({ email: 'g@x.invalid', password: PASSWORD, confirmedEmail: true, appMetadata: { prueba: 'p' } });
    await expect(service.completeGoogleHousehold(idAuth, { firstNames: 'G', lastNames: 'G', policyVersion: '1.0' }, { ip: null }))
      .rejects.toMatchObject({ httpStatus: 403, code: 'provider_not_allowed' });

    // El doble nace con proveedor email: se marca la credencial como de Google.
    auth.googleIds.add(idAuth);

    accounts.failOn = { method: 'insertProfile', error: new ExternalServiceUnavailable() };
    await expect(service.completeGoogleHousehold(idAuth, { firstNames: 'G', lastNames: 'G', policyVersion: '1.0' }, { ip: null })).rejects.toMatchObject({ httpStatus: 503 });
    expect((await auth.get(idAuth))?.appMetadata).toEqual({ prueba: 'p' });

    const { profileId } = await service.completeGoogleHousehold(idAuth, { firstNames: 'G', lastNames: 'H', policyVersion: '1.0' }, { ip: null });
    expect((await auth.get(idAuth))?.appMetadata).toEqual({ prueba: 'p', rol: 'hogar', id_perfil: profileId });
    expect(accounts.get('hogar', profileId)).toMatchObject({ email: 'g@x.invalid', lastNames: 'H' });
    await expect(service.completeGoogleHousehold(idAuth, { firstNames: 'G', lastNames: 'G', policyVersion: '1.0' }, { ip: null }))
      .rejects.toMatchObject({ httpStatus: 409, code: 'registration_already_complete' });
  });
});

describe('perfil propio', () => {
  const household: ActorContext = { authId: '00000000-0000-4000-8000-000000000001', role: 'hogar', profileId: '00000000-0000-4000-8000-000000000002', aal: 'aal1', accountStatus: 'active' };
  const admin: ActorContext = { ...household, role: 'administrador', level: 'soporte', aal: 'aal2' };

  function profileService() {
    const updates: { role: string; changes: OwnProfileChanges }[] = [];
    const tickets: NewTicket[] = [];
    const profiles: OwnProfiles = {
      get: async (role, profileId) => ({ role, profileId, firstNames: 'N', lastNames: 'A', email: 'e@x.invalid', accountStatus: 'active', phone: null, createdAt: new Date() }),
      update: async (role, _id, changes) => { updates.push({ role, changes }); },
    };
    const consentAccounts = new InMemoryAccounts();
    const audit = auditSpy();
    const svc = createProfileService({
      profiles, accounts: consentAccounts, unitOfWork: new FakeUnitOfWork(consentAccounts), audit: audit.record,
      openTicket: createOpenTicket({
        tickets: {
          open: async (t) => { tickets.push(t); return { ticketId: 't-1', code: 'TCK-PRUEBA0001' }; },
          listForHousehold: async () => ({ items: [], total: 0 }),
          getForHousehold: async () => null,
          addHouseholdMessage: async () => ({ messageId: 'm-1', author: 'hogar', content: '', createdAt: new Date() }),
          listForCompany: async () => ({ items: [], total: 0 }),
          getForCompany: async () => null,
          addManagerMessage: async () => ({ messageId: 'm-1', author: 'empresa', content: '', createdAt: new Date() }),
        },
        clock: { now: () => new Date('2026-11-22T12:00:00Z') }, settings: fixedSettings({ slaHours: { baja: 72 } }),
      }),
    });
    return { svc, updates, tickets, consents: consentAccounts.consents, audit };
  }

  it('PR-24-008 · actualizar el perfil propio aplica los cambios; el administrador no tiene teléfono; sin cambios es 400 [CP2.4, RS-08]', async () => {
    const { svc, updates, audit } = profileService();
    expect((await svc.updateOwn(household, { phone: '809-555-0101' })).profileId).toBe(household.profileId);
    expect(updates).toEqual([{ role: 'hogar', changes: { phone: '809-555-0101' } }]);
    await expect(svc.updateOwn(admin, { phone: '809-555-0101' })).rejects.toMatchObject({ httpStatus: 400, code: 'field_not_editable' });
    await expect(svc.updateOwn(household, {})).rejects.toMatchObject({ httpStatus: 400, code: 'no_changes' });
    expect(audit.events.map((e) => e.action)).toEqual(['actualizar_perfil_propio']);
  });

  it('PR-24-009 · aceptar una política nueva deja su consentimiento; la supresión abre un ticket "otro" de prioridad baja con SLA y solo la pide un hogar [RN-14, D-39, D-38]', async () => {
    const { svc, tickets, consents } = profileService();
    await svc.acceptPolicy(household, '3.0', { ip: '192.0.2.1' });
    expect(consents).toEqual([{ authId: household.authId, role: 'hogar', policyVersion: '3.0', channel: 'app', ip: '192.0.2.1' }]);

    expect(await svc.requestErasure(household, 'Ya no uso la app')).toEqual({ ticketCode: 'TCK-PRUEBA0001' });
    expect(tickets).toEqual([{
      householdId: household.profileId, type: 'otro', priority: 'baja', slaDue: new Date('2026-11-25T12:00:00Z'),
      firstMessage: 'Solicitud de supresión de datos del titular (D-39).\n\nMotivo: Ya no uso la app',
    }]);
    await expect(svc.requestErasure(admin, undefined)).rejects.toMatchObject({ httpStatus: 403 });
  });
});
