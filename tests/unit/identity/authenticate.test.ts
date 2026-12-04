import { describe, expect, it } from 'vitest';
import { createAuthenticate } from '../../../src/application/identity/authenticate.js';
import { createCheckActiveSession } from '../../../src/application/identity/check-active-session.js';
import type { VerifiedToken } from '../../../src/domain/identity/ports.js';
import type { Role } from '../../../src/domain/identity/roles.js';
import { ExternalServiceUnavailable } from '../../../src/shared/errors.js';
import { InMemoryActorProfiles } from '../../support/doubles/in-memory-actor-profiles.js';
import { FakeTokenVerifier } from '../../support/doubles/other-doubles.js';

const AUTH_ID_1 = '11111111-1111-1111-1111-111111111111';
const PROFILE_ID_1 = '22222222-2222-2222-2222-222222222222';
const COMPANY_ID_1 = '33333333-3333-3333-3333-333333333333';

function createBaseToken(overrides?: Partial<VerifiedToken>): VerifiedToken {
  return {
    idAuth: AUTH_ID_1,
    aal: 'aal1',
    appMetadata: { rol: 'hogar', id_perfil: PROFILE_ID_1 },
    sessionId: 'sesion-1',
    expiresAt: new Date(Date.now() + 3600 * 1000),
    ...overrides,
  };
}

describe('authenticate use case', () => {
  it('PR-21-001 · un token inválido o vencido se rechaza con 401 y no se consulta ningún perfil [RS-01, S1]', async () => {
    const tokenVerifier = new FakeTokenVerifier();
    const profiles = new InMemoryActorProfiles();
    const authenticate = createAuthenticate({ tokenVerifier, profiles });

    await expect(authenticate('token-invalido')).rejects.toMatchObject({
      httpStatus: 401,
      code: 'invalid_token',
      message: 'Token inválido o vencido',
    });

    expect(profiles.calls).toHaveLength(0);
  });

  it('PR-21-002 · si no hay llaves de verificación falla cerrado con 503 [RS-22]', async () => {
    const tokenVerifier = new FakeTokenVerifier();
    tokenVerifier.available = false;
    const profiles = new InMemoryActorProfiles();
    const authenticate = createAuthenticate({ tokenVerifier, profiles });

    await expect(authenticate('token-cualquiera')).rejects.toBeInstanceOf(ExternalServiceUnavailable);
    await expect(authenticate('token-cualquiera')).rejects.toMatchObject({
      httpStatus: 503,
      code: 'jwks_unavailable',
    });

    expect(profiles.calls).toHaveLength(0);
  });

  it('PR-21-003 · arma el contexto del hogar con su estado de cuenta [CP2.1]', async () => {
    const tokenVerifier = new FakeTokenVerifier();
    const profiles = new InMemoryActorProfiles();
    tokenVerifier.record('token-hogar', createBaseToken({ appMetadata: { rol: 'hogar', id_perfil: PROFILE_ID_1 } }));
    profiles.add('hogar', {
      profileId: PROFILE_ID_1,
      authId: AUTH_ID_1,
      accountStatus: 'active',
    });

    const authenticate = createAuthenticate({ tokenVerifier, profiles });
    const result = await authenticate('token-hogar');

    expect(result).toEqual({
      kind: 'actor',
      actor: {
        authId: AUTH_ID_1,
        role: 'hogar',
        profileId: PROFILE_ID_1,
        aal: 'aal1',
        accountStatus: 'active',
      },
    });
  });

  it('PR-21-004 · arma el contexto del responsable con su empresa y el estado de la empresa [CP2.1, D-30]', async () => {
    const tokenVerifier = new FakeTokenVerifier();
    const profiles = new InMemoryActorProfiles();
    tokenVerifier.record('token-resp', createBaseToken({ appMetadata: { rol: 'responsable', id_perfil: PROFILE_ID_1 } }));
    profiles.add('responsable', {
      profileId: PROFILE_ID_1,
      authId: AUTH_ID_1,
      accountStatus: 'active',
      companyId: COMPANY_ID_1,
      companyStatus: 'certified',
    });

    const authenticate = createAuthenticate({ tokenVerifier, profiles });
    const result = await authenticate('token-resp');

    expect(result).toEqual({
      kind: 'actor',
      actor: {
        authId: AUTH_ID_1,
        role: 'responsable',
        profileId: PROFILE_ID_1,
        aal: 'aal1',
        accountStatus: 'active',
        companyId: COMPANY_ID_1,
        companyStatus: 'certified',
      },
    });
  });

  it('PR-21-005 · arma el contexto del personal con su empresa y su estado de verificación [CP2.1, RN-04]', async () => {
    const tokenVerifier = new FakeTokenVerifier();
    const profiles = new InMemoryActorProfiles();
    tokenVerifier.record('token-personal', createBaseToken({ appMetadata: { rol: 'personal', id_perfil: PROFILE_ID_1 } }));
    profiles.add('personal', {
      profileId: PROFILE_ID_1,
      authId: AUTH_ID_1,
      accountStatus: 'active',
      companyId: COMPANY_ID_1,
      verificationStatus: 'verified',
    });

    const authenticate = createAuthenticate({ tokenVerifier, profiles });
    const result = await authenticate('token-personal');

    expect(result).toEqual({
      kind: 'actor',
      actor: {
        authId: AUTH_ID_1,
        role: 'personal',
        profileId: PROFILE_ID_1,
        aal: 'aal1',
        accountStatus: 'active',
        companyId: COMPANY_ID_1,
        verificationStatus: 'verified',
      },
    });
  });

  it('PR-21-006 · arma el contexto del administrador con su nivel y su aal [CP2.1, D-34]', async () => {
    const tokenVerifier = new FakeTokenVerifier();
    const profiles = new InMemoryActorProfiles();
    tokenVerifier.record(
      'token-admin',
      createBaseToken({ aal: 'aal2', appMetadata: { rol: 'administrador', id_perfil: PROFILE_ID_1 } }),
    );
    profiles.add('administrador', {
      profileId: PROFILE_ID_1,
      authId: AUTH_ID_1,
      accountStatus: 'active',
      level: 'superadmin',
    });

    const authenticate = createAuthenticate({ tokenVerifier, profiles });
    const result = await authenticate('token-admin');

    expect(result).toEqual({
      kind: 'actor',
      actor: {
        authId: AUTH_ID_1,
        role: 'administrador',
        profileId: PROFILE_ID_1,
        aal: 'aal2',
        accountStatus: 'active',
        level: 'superadmin',
      },
    });
  });

  it('PR-21-007 · un token válido sin rol ni perfil queda como unregistered (Google sin completar) [D-33]', async () => {
    const tokenVerifier = new FakeTokenVerifier();
    const profiles = new InMemoryActorProfiles();
    tokenVerifier.record('token-google', createBaseToken({ appMetadata: {} }));

    const authenticate = createAuthenticate({ tokenVerifier, profiles });
    const result = await authenticate('token-google');

    expect(result).toEqual({
      kind: 'unregistered',
      authId: AUTH_ID_1,
      aal: 'aal1',
    });
    expect(profiles.calls).toHaveLength(0);
  });

  it('PR-21-008 · rol desconocido, id_perfil que no es uuid, o solo uno de los dos → 401 genérico [RS-06]', async () => {
    const tokenVerifier = new FakeTokenVerifier();
    const profiles = new InMemoryActorProfiles();
    const authenticate = createAuthenticate({ tokenVerifier, profiles });

    const invalidMetadatas = [
      { rol: 'desconocido' as Role, id_perfil: PROFILE_ID_1 },
      { rol: 'hogar' as Role, id_perfil: 'no-es-uuid' },
      { rol: 'hogar' as Role },
      { id_perfil: PROFILE_ID_1 },
    ];

    for (let i = 0; i < invalidMetadatas.length; i++) {
      const token = `token-invalido-${i}`;
      tokenVerifier.record(token, createBaseToken({ appMetadata: invalidMetadatas[i]! }));

      await expect(authenticate(token)).rejects.toMatchObject({
        httpStatus: 401,
        code: 'unauthenticated',
        message: 'Se requiere autenticación',
      });
    }

    expect(profiles.calls).toHaveLength(0);
  });

  it('PR-21-009 · perfil inexistente o de otra credencial (id_auth distinto) → 401 genérico [RS-07]', async () => {
    const tokenVerifier = new FakeTokenVerifier();
    const profiles = new InMemoryActorProfiles();

    // Caso 1: Perfil inexistente
    tokenVerifier.record('token-inexistente', createBaseToken());

    // Caso 2: Perfil con idAuth distinto
    const OTHER_PROFILE_ID = '44444444-4444-4444-4444-444444444444';
    tokenVerifier.record('token-otro-auth', createBaseToken({ appMetadata: { rol: 'hogar', id_perfil: OTHER_PROFILE_ID } }));
    profiles.add('hogar', {
      profileId: OTHER_PROFILE_ID,
      authId: '99999999-9999-9999-9999-999999999999',
      accountStatus: 'active',
    });

    const authenticate = createAuthenticate({ tokenVerifier, profiles });

    await expect(authenticate('token-inexistente')).rejects.toMatchObject({
      httpStatus: 401,
      code: 'unauthenticated',
      message: 'Se requiere autenticación',
    });

    await expect(authenticate('token-otro-auth')).rejects.toMatchObject({
      httpStatus: 401,
      code: 'unauthenticated',
      message: 'Se requiere autenticación',
    });
  });

  it('PR-21-010 · una cuenta suspendida → 403 cuenta_suspendida; una invitada sí se autentica [CP2.1, D-30]', async () => {
    const tokenVerifier = new FakeTokenVerifier();
    const profiles = new InMemoryActorProfiles();

    // Cuenta suspendida
    const SUSPENDED_PROFILE = '55555555-5555-5555-5555-555555555555';
    tokenVerifier.record('token-suspendido', createBaseToken({ appMetadata: { rol: 'hogar', id_perfil: SUSPENDED_PROFILE } }));
    profiles.add('hogar', {
      profileId: SUSPENDED_PROFILE,
      authId: AUTH_ID_1,
      accountStatus: 'suspended',
    });

    // Cuenta invitada
    const INVITED_PROFILE = '66666666-6666-6666-6666-666666666666';
    tokenVerifier.record('token-invitado', createBaseToken({ appMetadata: { rol: 'personal', id_perfil: INVITED_PROFILE } }));
    profiles.add('personal', {
      profileId: INVITED_PROFILE,
      authId: AUTH_ID_1,
      accountStatus: 'invited',
    });

    const authenticate = createAuthenticate({ tokenVerifier, profiles });

    await expect(authenticate('token-suspendido')).rejects.toMatchObject({
      httpStatus: 403,
      code: 'account_suspended',
      message: 'No tiene acceso con esta cuenta',
    });

    const resultInvited = await authenticate('token-invitado');
    expect(resultInvited).toEqual({
      kind: 'actor',
      actor: {
        authId: AUTH_ID_1,
        role: 'personal',
        profileId: INVITED_PROFILE,
        aal: 'aal1',
        accountStatus: 'invited',
      },
    });
  });

  it('PR-21-011 · checkActiveSession lanza 401 sesion_revocada si Auth dice que la sesión no está activa y no lanza si sí [RS-04, S18]', async () => {
    const authAdmin = {
      activeSession: async (jwt: string) => jwt === 'token-activo',
    };

    const checkActiveSession = createCheckActiveSession({ authAdmin });

    await expect(checkActiveSession('token-activo')).resolves.toBeUndefined();

    await expect(checkActiveSession('token-revocado')).rejects.toMatchObject({
      httpStatus: 401,
      code: 'session_revoked',
      message: 'La sesión ya no es válida',
    });
  });
});
