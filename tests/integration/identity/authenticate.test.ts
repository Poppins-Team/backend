import { beforeAll, afterAll, it, expect } from 'vitest';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';
import { ActorProfilesPg } from '../../../src/infrastructure/repositories/identity/actor-profiles.pg.js';
import { createAuthenticate } from '../../../src/application/identity/authenticate.js';
import { createCheckActiveSession } from '../../../src/application/identity/check-active-session.js';
import { randomUUID } from 'node:crypto';

let run: TestRunContext;
beforeAll(async () => {
  run = await startTestRun();
}, 60_000);
afterAll(async () => {
  await run.finish();
}, 120_000);

it('PR-21-012 · con tokens reales arma el contexto correcto para hogar, responsable, personal y administrador [CP2.1, RS-01]', async () => {
  const householdAccount = await run.factory.household();
  const certifiedComp = await run.factory.certifiedCompany();
  const staffAccount = await run.factory.verifiedStaff(certifiedComp);
  const adminAccount = await run.factory.admin('operaciones');

  const authenticate = createAuthenticate({
    tokenVerifier: run.adapters.verificadorToken,
    profiles: new ActorProfilesPg(run.pool),
  });

  const sessionHousehold = await run.factory.session(householdAccount);
  const resultHousehold = await authenticate(sessionHousehold.accessToken);
  expect(resultHousehold).toEqual({
    kind: 'actor',
    actor: {
      authId: householdAccount.authId,
      role: 'hogar',
      profileId: householdAccount.profileId,
      aal: 'aal1',
      accountStatus: 'active',
    },
  });

  const sessionManager = await run.factory.session(certifiedComp.manager);
  const resultManager = await authenticate(sessionManager.accessToken);
  expect(resultManager).toEqual({
    kind: 'actor',
    actor: {
      authId: certifiedComp.manager.authId,
      role: 'responsable',
      profileId: certifiedComp.manager.profileId,
      aal: 'aal1',
      accountStatus: 'active',
      companyId: certifiedComp.companyId,
      companyStatus: 'certified',
    },
  });

  const sessionStaff = await run.factory.session(staffAccount);
  const resultStaff = await authenticate(sessionStaff.accessToken);
  expect(resultStaff).toEqual({
    kind: 'actor',
    actor: {
      authId: staffAccount.authId,
      role: 'personal',
      profileId: staffAccount.profileId,
      aal: 'aal1',
      accountStatus: 'active',
      companyId: certifiedComp.companyId,
      companyStatus: 'certified',
      verificationStatus: 'verified',
    },
  });

  const sessionAdmin = await run.factory.session(adminAccount);
  const resultAdmin = await authenticate(sessionAdmin.accessToken);
  expect(resultAdmin).toEqual({
    kind: 'actor',
    actor: {
      authId: adminAccount.authId,
      role: 'administrador',
      profileId: adminAccount.profileId,
      aal: 'aal2',
      accountStatus: 'active',
      level: 'operaciones',
    },
  });
}, 120_000);

it('PR-21-013 · un hogar suspendido en la base recibe 403 cuenta_suspendida y uno cuyo perfil ya no existe recibe 401 [CP2.1]', async () => {
  const householdA = await run.factory.household();
  const householdB = await run.factory.household();

  const authenticate = createAuthenticate({
    tokenVerifier: run.adapters.verificadorToken,
    profiles: new ActorProfilesPg(run.pool),
  });

  const sessionA = await run.factory.session(householdA);
  await run.pool.query("update public.usuario set estado_cuenta = 'suspendida' where id_usuario = $1", [householdA.profileId]);

  await expect(authenticate(sessionA.accessToken)).rejects.toMatchObject({
    estadoHttp: 403,
    codigo: 'cuenta_suspendida',
  });

  const sessionB = await run.factory.session(householdB);
  await run.pool.query('delete from public.usuario where id_usuario = $1', [householdB.profileId]);

  await expect(authenticate(sessionB.accessToken)).rejects.toMatchObject({
    estadoHttp: 401,
    codigo: 'no_autenticado',
  });
}, 120_000);

it('PR-21-014 · un token emitido antes de suspender la credencial en Auth deja de pasar checkActiveSession [RS-04, S18]', async () => {
  const certifiedComp = await run.factory.certifiedCompany();
  const staffAccount = await run.factory.verifiedStaff(certifiedComp);
  const sessionStaff = await run.factory.session(staffAccount);

  const checkActiveSession = createCheckActiveSession({
    authAdmin: run.adapters.administradorAuth,
  });

  await expect(checkActiveSession(sessionStaff.accessToken)).resolves.toBeUndefined();

  await run.adapters.administradorAuth.suspender(staffAccount.authId);

  await expect(checkActiveSession(sessionStaff.accessToken)).rejects.toMatchObject({
    estadoHttp: 401,
    codigo: 'sesion_revocada',
  });
}, 120_000);

it('PR-21-015 · el repositorio de perfiles devuelve null para ids que no existen en los 4 roles [CP2.1, A4]', async () => {
  const profilesRepo = new ActorProfilesPg(run.pool);
  const nonExistentId = randomUUID();

  expect(await profilesRepo.find('hogar', nonExistentId)).toBeNull();
  expect(await profilesRepo.find('responsable', nonExistentId)).toBeNull();
  expect(await profilesRepo.find('personal', nonExistentId)).toBeNull();
  expect(await profilesRepo.find('administrador', nonExistentId)).toBeNull();
}, 120_000);
