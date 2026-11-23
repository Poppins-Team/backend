import { beforeEach, describe, expect, it } from 'vitest';
import { createAccountService } from '../../../src/application/identity/accounts.js';
import type { AccountService } from '../../../src/application/identity/contract.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import { ServicioExternoNoDisponible } from '../../../src/shared/errors.js';
import { AdministradorAuthMemoria } from '../../support/doubles/in-memory-auth-admin.js';
import { auditSpy, FakeHistory, FakeUnitOfWork, InMemoryAccounts } from '../../support/doubles/in-memory-accounts.js';

/** Servicio de cuentas (CP2.3) con dobles: Auth en memoria, perfiles en memoria con rollback y bitácora espía. */
const CO = '00000000-0000-4000-8000-0000000000c1';
const OTHER_CO = '00000000-0000-4000-8000-0000000000c2';
const ZONE = '00000000-0000-4000-8000-0000000000z1'.replace('z', 'a');
const PASSWORD = 'Clave-Prueba-2026'; // gitleaks:allow (ficticia)
const OTHER_PASSWORD = 'Otra-Clave-2026'; // gitleaks:allow (ficticia)

let auth: AdministradorAuthMemoria;
let accounts: InMemoryAccounts;
let history: FakeHistory;
let audit: ReturnType<typeof auditSpy>;
let service: AccountService;
let ids: string[];

function newIdSequence(): () => string {
  let n = 0;
  return () => {
    const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
    ids.push(id);
    return id;
  };
}

/** Crea una cuenta directamente en los dobles (credencial + perfil) y devuelve su actor. */
async function seed(role: ActorContext['role'], extra: Partial<ActorContext> & { email?: string } = {}): Promise<ActorContext> {
  const profileId = `00000000-0000-4000-9000-${String(accounts.rows.size + 1).padStart(12, '0')}`;
  const email = extra.email ?? `${role}.${accounts.rows.size + 1}@x.invalid`;
  const { idAuth } = await auth.crear({ correo: email, contrasena: PASSWORD, correoConfirmado: true, appMetadata: { rol: role, id_perfil: profileId } });
  const actor: ActorContext = {
    authId: idAuth, role, profileId, aal: role === 'administrador' ? 'aal2' : 'aal1', accountStatus: 'active',
    ...(role === 'responsable' || role === 'personal' ? { companyId: CO, companyStatus: 'certified' as const } : {}),
    ...(role === 'administrador' ? { level: 'superadmin' as const } : {}),
    ...extra,
  };
  accounts.put({
    role, profileId, authId: idAuth, email, firstNames: 'N', lastNames: 'A', accountStatus: actor.accountStatus,
    ...(actor.level ? { level: actor.level } : {}),
    ...(actor.companyId ? { companyId: actor.companyId, companyStatus: actor.companyStatus ?? 'certified' } : {}),
  });
  return actor;
}

const live = () => auth.llamadas.filter((c) => c === 'crear').length - auth.llamadas.filter((c) => c === 'eliminar').length;

beforeEach(() => {
  auth = new AdministradorAuthMemoria();
  accounts = new InMemoryAccounts();
  history = new FakeHistory();
  audit = auditSpy();
  ids = [];
  service = createAccountService({
    auth, accounts, history, unitOfWork: new FakeUnitOfWork(accounts), audit: audit.record, confirmEmailOnCreate: true, newId: newIdSequence(),
  });
});

describe('servicio de cuentas: crear', () => {
  it('PR-23-006 · el superadmin crea un administrador: credencial con app_metadata, perfil, consentimiento y bitácora en la misma transacción [§6.3, D-20, RN-14]', async () => {
    const superadmin = await seed('administrador');
    const { authId, profileId } = await service.create(superadmin, {
      role: 'administrador', level: 'operaciones', email: ' Ops@X.Invalid ', password: PASSWORD, firstNames: 'Olga', lastNames: 'Ops', policyVersion: '1.0',
    });
    expect((await auth.obtener(authId))?.appMetadata).toEqual({ rol: 'administrador', id_perfil: profileId });
    expect(accounts.get('administrador', profileId)).toMatchObject({ email: 'ops@x.invalid', level: 'operaciones', authId });
    expect(accounts.consents).toEqual([{ authId, role: 'administrador', policyVersion: '1.0', channel: 'alta_por_administrador' }]);
    expect(audit.events.map((e) => [e.action, e.entity, e.entityId])).toEqual([['crear_cuenta', 'administrador', profileId]]);
    expect(audit.withTx).toEqual([true]);
  });

  it('PR-23-007 · si el perfil falla se borra la credencial creada; un correo repetido da el mismo error genérico en Auth o en la base [§6.3, RS-01]', async () => {
    const superadmin = await seed('administrador');
    const input = { role: 'administrador' as const, level: 'soporte' as const, email: 'nuevo@x.invalid', password: PASSWORD, firstNames: 'S', lastNames: 'P', policyVersion: '1.0' };

    accounts.failOn = { method: 'insertProfile', error: new ServicioExternoNoDisponible() };
    const before = live();
    await expect(service.create(superadmin, input)).rejects.toMatchObject({ estadoHttp: 503 });
    expect(live()).toBe(before);
    expect(accounts.consents).toEqual([]);

    accounts.failOn = { method: 'recordConsent', error: new ServicioExternoNoDisponible() };
    await expect(service.create(superadmin, input)).rejects.toMatchObject({ estadoHttp: 503 });
    expect(live()).toBe(before);
    expect([...accounts.rows.values()].some((r) => r.email === 'nuevo@x.invalid')).toBe(false);

    await seed('hogar', { email: 'repetido@x.invalid' });
    const authConflict = await service.create(superadmin, { ...input, email: 'repetido@x.invalid' }).catch((e: unknown) => e);
    expect(authConflict).toMatchObject({ estadoHttp: 409, codigo: 'cuenta_no_creada', message: 'No se pudo crear la cuenta con esos datos' });
  });

  it('PR-23-008 · crear respeta la jerarquía y valida antes de tocar Auth: contraseña débil, zona del personal, nivel no permitido [§6.2, RS-02]', async () => {
    const manager = await seed('responsable');
    const operations = await seed('administrador', { level: 'operaciones' });
    const before = live();

    await expect(service.create(manager, { role: 'personal', email: 'p@x.invalid', password: 'corta', firstNames: 'P', lastNames: 'P', policyVersion: '1.0', zoneId: ZONE }))
      .rejects.toMatchObject({ estadoHttp: 400, codigo: 'contrasena_debil' });
    await expect(service.create(manager, { role: 'personal', email: 'p@x.invalid', password: PASSWORD, firstNames: 'P', lastNames: 'P', policyVersion: '1.0' }))
      .rejects.toMatchObject({ estadoHttp: 400, codigo: 'zona_requerida' });
    await expect(service.create(operations, { role: 'administrador', level: 'soporte', email: 'a@x.invalid', password: PASSWORD, firstNames: 'A', lastNames: 'A', policyVersion: '1.0' }))
      .rejects.toMatchObject({ estadoHttp: 403, codigo: 'jerarquia' });
    await expect(service.create(manager, { role: 'hogar', email: 'h@x.invalid', password: PASSWORD, firstNames: 'H', lastNames: 'H', policyVersion: '1.0' }))
      .rejects.toMatchObject({ estadoHttp: 403 });
    expect(live()).toBe(before);

    const { profileId } = await service.create(manager, { role: 'personal', email: 'p@x.invalid', password: PASSWORD, firstNames: 'P', lastNames: 'P', policyVersion: '1.0', zoneId: ZONE });
    expect(accounts.get('personal', profileId)).toMatchObject({ companyId: CO, zoneId: ZONE });
    expect(accounts.consents.at(-1)?.channel).toBe('alta_por_empresa');
    const invited = await service.create(manager, { role: 'responsable', email: 'r2@x.invalid', password: PASSWORD, firstNames: 'R', lastNames: 'R', policyVersion: '1.0' });
    expect(accounts.get('responsable', invited.profileId)).toMatchObject({ companyId: CO, accountStatus: 'invited' });
  });
});

describe('servicio de cuentas: credenciales', () => {
  it('PR-23-009 · cambiar el propio correo lo sincroniza en Auth y en el perfil; si la base falla, Auth vuelve al correo anterior [§6.3, D-21]', async () => {
    const household = await seed('hogar', { email: 'antes@x.invalid' });
    const token = await auth.iniciarSesion('antes@x.invalid', PASSWORD);
    await service.updateOwnCredentials(household, token, { email: 'Despues@X.invalid' });
    expect((await auth.obtener(household.authId))?.correo).toBe('despues@x.invalid');
    expect(accounts.get('hogar', household.profileId)?.email).toBe('despues@x.invalid');

    accounts.failOn = { method: 'updateEmail', error: new ServicioExternoNoDisponible() };
    await expect(service.updateOwnCredentials(household, token, { email: 'otro@x.invalid' })).rejects.toMatchObject({ estadoHttp: 503 });
    expect((await auth.obtener(household.authId))?.correo).toBe('despues@x.invalid');
    expect(accounts.get('hogar', household.profileId)?.email).toBe('despues@x.invalid');

    await expect(service.updateOwnCredentials(household, token, {})).rejects.toMatchObject({ estadoHttp: 400, codigo: 'sin_cambios' });
  });

  it('PR-23-010 · cambiar la propia contraseña cierra las demás sesiones y conserva la actual [RS-03]', async () => {
    const staff = await seed('personal', { email: 'staff@x.invalid' });
    const current = await auth.iniciarSesion('staff@x.invalid', PASSWORD);
    const other = await auth.iniciarSesion('staff@x.invalid', PASSWORD);
    await service.updateOwnCredentials(staff, current, { password: 'Nueva-Clave-2027' });
    expect(await auth.sesionActiva(current)).toBe(true);
    expect(await auth.sesionActiva(other)).toBe(false);
    await expect(auth.iniciarSesion('staff@x.invalid', 'Nueva-Clave-2027')).resolves.toMatch(/^sesion-/);
    expect(audit.events.at(-1)?.action).toBe('actualizar_credenciales_propias');
  });

  it('PR-23-011 · editar credenciales de otro aplica la jerarquía contra el objetivo leído de la base: ajeno de otra empresa 404, superior 403 [§6.2, RS-07]', async () => {
    const superadmin = await seed('administrador');
    const operations = await seed('administrador', { level: 'operaciones' });
    const household = await seed('hogar');
    const manager = await seed('responsable');
    const foreignStaff = await seed('personal', { companyId: OTHER_CO });

    await service.editCredentials(operations, { role: 'hogar', profileId: household.profileId }, { email: 'cambiado@x.invalid' });
    expect(accounts.get('hogar', household.profileId)?.email).toBe('cambiado@x.invalid');
    await expect(service.editCredentials(operations, { role: 'administrador', profileId: superadmin.profileId }, { password: OTHER_PASSWORD }))
      .rejects.toMatchObject({ estadoHttp: 403, codigo: 'jerarquia' });
    await expect(service.editCredentials(manager, { role: 'personal', profileId: foreignStaff.profileId }, { password: OTHER_PASSWORD }))
      .rejects.toMatchObject({ estadoHttp: 404 });
    await expect(service.editCredentials(operations, { role: 'hogar', profileId: '00000000-0000-4000-8000-0000000000ff' }, { password: OTHER_PASSWORD }))
      .rejects.toMatchObject({ estadoHttp: 404 });
    // El superadmin puede editarse a sí mismo por esta vía; operaciones no.
    await service.editCredentials(superadmin, { role: 'administrador', profileId: superadmin.profileId }, { password: OTHER_PASSWORD });
    await expect(service.editCredentials(operations, { role: 'administrador', profileId: operations.profileId }, { password: OTHER_PASSWORD }))
      .rejects.toMatchObject({ estadoHttp: 403 });
  });
});

describe('servicio de cuentas: suspender, reactivar y eliminar', () => {
  it('PR-23-012 · suspender pone el estado, banea en Auth y deja bitácora; reactivar lo deshace; si la base falla, Auth se revierte [§6.3, S18]', async () => {
    const operations = await seed('administrador', { level: 'operaciones' });
    const household = await seed('hogar');
    const ref = { role: 'hogar' as const, profileId: household.profileId };

    await service.suspend(operations, ref);
    expect(accounts.get('hogar', household.profileId)?.accountStatus).toBe('suspended');
    expect((await auth.obtener(household.authId))?.suspendidaHasta).not.toBeNull();
    await service.reactivate(operations, ref);
    expect(accounts.get('hogar', household.profileId)?.accountStatus).toBe('active');
    expect((await auth.obtener(household.authId))?.suspendidaHasta).toBeNull();
    expect(audit.events.map((e) => e.action)).toEqual(['suspender_cuenta', 'reactivar_cuenta']);

    accounts.failOn = { method: 'setAccountStatus', error: new ServicioExternoNoDisponible() };
    await expect(service.suspend(operations, ref)).rejects.toMatchObject({ estadoHttp: 503 });
    expect((await auth.obtener(household.authId))?.suspendidaHasta).toBeNull();
    expect(accounts.get('hogar', household.profileId)?.accountStatus).toBe('active');
  });

  it('PR-23-013 · no se suspende ni elimina al último responsable activo de una empresa certificada (409) [§6.2]', async () => {
    const operations = await seed('administrador', { level: 'operaciones' });
    const only = await seed('responsable');
    const ref = { role: 'responsable' as const, profileId: only.profileId };
    await expect(service.suspend(operations, ref)).rejects.toMatchObject({ estadoHttp: 409, codigo: 'ultimo_responsable' });
    await expect(service.remove(operations, ref)).rejects.toMatchObject({ estadoHttp: 409, codigo: 'ultimo_responsable' });
    expect((await auth.obtener(only.authId))?.suspendidaHasta).toBeNull();

    await seed('responsable');
    await service.suspend(operations, ref);
    expect(accounts.get('responsable', only.profileId)?.accountStatus).toBe('suspended');
  });

  it('PR-23-014 · eliminar sin historial borra perfil y credencial; con historial anonimiza, suspende y borra la credencial [D-22, RS-17]', async () => {
    const operations = await seed('administrador', { level: 'operaciones' });
    const fresh = await seed('hogar');
    const withHistory = await seed('hogar', { email: 'con.historial@x.invalid' });
    history.withHistory.add(`hogar:${withHistory.profileId}`);

    expect(await service.remove(operations, { role: 'hogar', profileId: fresh.profileId })).toEqual({ outcome: 'deleted' });
    expect(accounts.get('hogar', fresh.profileId)).toBeUndefined();
    expect(await auth.obtener(fresh.authId)).toBeNull();

    expect(await service.remove(operations, { role: 'hogar', profileId: withHistory.profileId })).toEqual({ outcome: 'anonymized' });
    expect(accounts.get('hogar', withHistory.profileId)).toMatchObject({
      firstNames: 'Usuario eliminado', email: `eliminado+${withHistory.profileId}@poppins.invalid`, accountStatus: 'suspended',
    });
    expect(await auth.obtener(withHistory.authId)).toBeNull();
    expect(audit.events.map((e) => e.action)).toEqual(['eliminar_cuenta', 'anonimizar_cuenta']);
  });

  it('PR-23-015 · cerrar sesiones: global cierra todas; otras conserva la actual; queda registro de auditoría [RS-03, D-24]', async () => {
    const household = await seed('hogar', { email: 'h@x.invalid' });
    const a = await auth.iniciarSesion('h@x.invalid', PASSWORD);
    const b = await auth.iniciarSesion('h@x.invalid', PASSWORD);
    await service.closeSessions(household, a, 'otras');
    expect([await auth.sesionActiva(a), await auth.sesionActiva(b)]).toEqual([true, false]);
    await service.closeSessions(household, a, 'global');
    expect(await auth.sesionActiva(a)).toBe(false);
    expect(audit.events.map((e) => e.action)).toEqual(['cerrar_otras_sesiones', 'cerrar_todas_las_sesiones']);
  });
});

describe('servicio de cuentas: nivel de administrador (CP6.2)', () => {
  it('PR-62-001 · el superadmin cambia el nivel de un administrador y deja la bitácora; nadie más puede y nadie sube a superadmin [§6.2, §6.4, S2, S15]', async () => {
    const superadmin = await seed('administrador');
    const support = await seed('administrador', { level: 'soporte' });
    await service.changeAdminLevel(superadmin, support.profileId, 'finanzas');
    expect(accounts.get('administrador', support.profileId)!.level).toBe('finanzas');
    expect(audit.events).toEqual([expect.objectContaining({ action: 'cambiar_nivel_administrador', entity: 'administrador', entityId: support.profileId, detail: { nivel: 'finanzas' } })]);

    const operations = await seed('administrador', { level: 'operaciones' });
    await expect(service.changeAdminLevel(operations, support.profileId, 'soporte')).rejects.toMatchObject({ estadoHttp: 403, codigo: 'jerarquia' });
    await expect(service.changeAdminLevel(superadmin, support.profileId, 'superadmin' as never)).rejects.toMatchObject({ estadoHttp: 403, codigo: 'jerarquia' });
    await expect(service.changeAdminLevel(superadmin, '00000000-0000-4000-9000-000000000999', 'soporte')).rejects.toMatchObject({ estadoHttp: 404 });
    expect(audit.events).toHaveLength(1);
  });

  it('PR-62-002 · un superadmin solo se degrada a sí mismo y nunca si es el último (409); no degrada a otro superadmin (403) [§6.2, CP6.2]', async () => {
    const first = await seed('administrador');
    await expect(service.changeAdminLevel(first, first.profileId, 'operaciones')).rejects.toMatchObject({ estadoHttp: 409, codigo: 'ultimo_superadmin' });
    expect(accounts.get('administrador', first.profileId)!.level).toBe('superadmin');
    const second = await seed('administrador');
    await expect(service.changeAdminLevel(first, second.profileId, 'operaciones')).rejects.toMatchObject({ estadoHttp: 403, codigo: 'jerarquia' });
    await service.changeAdminLevel(first, first.profileId, 'operaciones');
    expect(accounts.get('administrador', first.profileId)!.level).toBe('operaciones');
    await expect(service.changeAdminLevel(second, second.profileId, 'soporte')).rejects.toMatchObject({ estadoHttp: 409, codigo: 'ultimo_superadmin' });
  });
});
