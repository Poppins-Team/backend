import { describe, expect, it } from 'vitest';
import { createAuthenticate } from '../../../src/application/identity/authenticate.js';
import { createCheckActiveSession } from '../../../src/application/identity/check-active-session.js';
import type { TokenVerificado } from '../../../src/domain/identity/ports.js';
import type { Rol } from '../../../src/domain/identity/roles.js';
import { ServicioExternoNoDisponible } from '../../../src/shared/errors.js';
import { InMemoryActorProfiles } from '../../support/doubles/in-memory-actor-profiles.js';
import { VerificadorTokenFalso } from '../../support/doubles/other-doubles.js';

const AUTH_ID_1 = '11111111-1111-1111-1111-111111111111';
const PROFILE_ID_1 = '22222222-2222-2222-2222-222222222222';
const COMPANY_ID_1 = '33333333-3333-3333-3333-333333333333';

function crearTokenBase(overrides?: Partial<TokenVerificado>): TokenVerificado {
  return {
    idAuth: AUTH_ID_1,
    aal: 'aal1',
    appMetadata: { rol: 'hogar', id_perfil: PROFILE_ID_1 },
    idSesion: 'sesion-1',
    expira: new Date(Date.now() + 3600 * 1000),
    ...overrides,
  };
}

describe('authenticate use case', () => {
  it('PR-21-001 · un token inválido o vencido se rechaza con 401 y no se consulta ningún perfil [RS-01, S1]', async () => {
    const tokenVerifier = new VerificadorTokenFalso();
    const profiles = new InMemoryActorProfiles();
    const authenticate = createAuthenticate({ tokenVerifier, profiles });

    await expect(authenticate('token-invalido')).rejects.toMatchObject({
      estadoHttp: 401,
      codigo: 'token_invalido',
      message: 'Token inválido o vencido',
    });

    expect(profiles.calls).toHaveLength(0);
  });

  it('PR-21-002 · si no hay llaves de verificación falla cerrado con 503 [RS-22]', async () => {
    const tokenVerifier = new VerificadorTokenFalso();
    tokenVerifier.disponible = false;
    const profiles = new InMemoryActorProfiles();
    const authenticate = createAuthenticate({ tokenVerifier, profiles });

    await expect(authenticate('token-cualquiera')).rejects.toBeInstanceOf(ServicioExternoNoDisponible);
    await expect(authenticate('token-cualquiera')).rejects.toMatchObject({
      estadoHttp: 503,
      codigo: 'jwks_no_disponible',
    });

    expect(profiles.calls).toHaveLength(0);
  });

  it('PR-21-003 · arma el contexto del hogar con su estado de cuenta [CP2.1]', async () => {
    const tokenVerifier = new VerificadorTokenFalso();
    const profiles = new InMemoryActorProfiles();
    tokenVerifier.registrar('token-hogar', crearTokenBase({ appMetadata: { rol: 'hogar', id_perfil: PROFILE_ID_1 } }));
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
    const tokenVerifier = new VerificadorTokenFalso();
    const profiles = new InMemoryActorProfiles();
    tokenVerifier.registrar('token-resp', crearTokenBase({ appMetadata: { rol: 'responsable', id_perfil: PROFILE_ID_1 } }));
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
    const tokenVerifier = new VerificadorTokenFalso();
    const profiles = new InMemoryActorProfiles();
    tokenVerifier.registrar('token-personal', crearTokenBase({ appMetadata: { rol: 'personal', id_perfil: PROFILE_ID_1 } }));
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
    const tokenVerifier = new VerificadorTokenFalso();
    const profiles = new InMemoryActorProfiles();
    tokenVerifier.registrar(
      'token-admin',
      crearTokenBase({ aal: 'aal2', appMetadata: { rol: 'administrador', id_perfil: PROFILE_ID_1 } }),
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
    const tokenVerifier = new VerificadorTokenFalso();
    const profiles = new InMemoryActorProfiles();
    tokenVerifier.registrar('token-google', crearTokenBase({ appMetadata: {} }));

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
    const tokenVerifier = new VerificadorTokenFalso();
    const profiles = new InMemoryActorProfiles();
    const authenticate = createAuthenticate({ tokenVerifier, profiles });

    const invalidMetadatas = [
      { rol: 'desconocido' as Rol, id_perfil: PROFILE_ID_1 },
      { rol: 'hogar' as Rol, id_perfil: 'no-es-uuid' },
      { rol: 'hogar' as Rol },
      { id_perfil: PROFILE_ID_1 },
    ];

    for (let i = 0; i < invalidMetadatas.length; i++) {
      const token = `token-invalido-${i}`;
      tokenVerifier.registrar(token, crearTokenBase({ appMetadata: invalidMetadatas[i]! }));

      await expect(authenticate(token)).rejects.toMatchObject({
        estadoHttp: 401,
        codigo: 'no_autenticado',
        message: 'Se requiere autenticación',
      });
    }

    expect(profiles.calls).toHaveLength(0);
  });

  it('PR-21-009 · perfil inexistente o de otra credencial (id_auth distinto) → 401 genérico [RS-07]', async () => {
    const tokenVerifier = new VerificadorTokenFalso();
    const profiles = new InMemoryActorProfiles();

    // Caso 1: Perfil inexistente
    tokenVerifier.registrar('token-inexistente', crearTokenBase());

    // Caso 2: Perfil con idAuth distinto
    const PROFILE_ID_OTRO = '44444444-4444-4444-4444-444444444444';
    tokenVerifier.registrar('token-otro-auth', crearTokenBase({ appMetadata: { rol: 'hogar', id_perfil: PROFILE_ID_OTRO } }));
    profiles.add('hogar', {
      profileId: PROFILE_ID_OTRO,
      authId: '99999999-9999-9999-9999-999999999999',
      accountStatus: 'active',
    });

    const authenticate = createAuthenticate({ tokenVerifier, profiles });

    await expect(authenticate('token-inexistente')).rejects.toMatchObject({
      estadoHttp: 401,
      codigo: 'no_autenticado',
      message: 'Se requiere autenticación',
    });

    await expect(authenticate('token-otro-auth')).rejects.toMatchObject({
      estadoHttp: 401,
      codigo: 'no_autenticado',
      message: 'Se requiere autenticación',
    });
  });

  it('PR-21-010 · una cuenta suspendida → 403 cuenta_suspendida; una invitada sí se autentica [CP2.1, D-30]', async () => {
    const tokenVerifier = new VerificadorTokenFalso();
    const profiles = new InMemoryActorProfiles();

    // Cuenta suspendida
    const PROFILE_SUSPENDIDO = '55555555-5555-5555-5555-555555555555';
    tokenVerifier.registrar('token-suspendido', crearTokenBase({ appMetadata: { rol: 'hogar', id_perfil: PROFILE_SUSPENDIDO } }));
    profiles.add('hogar', {
      profileId: PROFILE_SUSPENDIDO,
      authId: AUTH_ID_1,
      accountStatus: 'suspended',
    });

    // Cuenta invitada
    const PROFILE_INVITADO = '66666666-6666-6666-6666-666666666666';
    tokenVerifier.registrar('token-invitado', crearTokenBase({ appMetadata: { rol: 'personal', id_perfil: PROFILE_INVITADO } }));
    profiles.add('personal', {
      profileId: PROFILE_INVITADO,
      authId: AUTH_ID_1,
      accountStatus: 'invited',
    });

    const authenticate = createAuthenticate({ tokenVerifier, profiles });

    await expect(authenticate('token-suspendido')).rejects.toMatchObject({
      estadoHttp: 403,
      codigo: 'cuenta_suspendida',
      message: 'No tiene acceso con esta cuenta',
    });

    const resultInvitado = await authenticate('token-invitado');
    expect(resultInvitado).toEqual({
      kind: 'actor',
      actor: {
        authId: AUTH_ID_1,
        role: 'personal',
        profileId: PROFILE_INVITADO,
        aal: 'aal1',
        accountStatus: 'invited',
      },
    });
  });

  it('PR-21-011 · checkActiveSession lanza 401 sesion_revocada si Auth dice que la sesión no está activa y no lanza si sí [RS-04, S18]', async () => {
    const authAdmin = {
      sesionActiva: async (jwt: string) => jwt === 'token-activo',
    };

    const checkActiveSession = createCheckActiveSession({ authAdmin });

    await expect(checkActiveSession('token-activo')).resolves.toBeUndefined();

    await expect(checkActiveSession('token-revocado')).rejects.toMatchObject({
      estadoHttp: 401,
      codigo: 'sesion_revocada',
      message: 'La sesión ya no es válida',
    });
  });
});
