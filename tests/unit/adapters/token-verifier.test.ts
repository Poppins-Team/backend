import { createLocalJWKSet, errors, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { Unauthenticated, ExternalServiceUnavailable } from '../../../src/shared/errors.js';
import { JoseTokenVerifier } from '../../../src/infrastructure/adapters/token-verifier.jose.js';

const ISSUER = 'https://proyecto.supabase.co/auth/v1';
const AUDIENCE = 'authenticated';
const SUB = '6f1c2b3a-1111-4222-8333-444455556666';

let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
let publicJwk: JWK;
let verifier: JoseTokenVerifier;

beforeAll(async () => {
  const par = await generateKeyPair('ES256', { extractable: true });
  privateKey = par.privateKey;
  publicJwk = { ...(await exportJWK(par.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
  verifier = new JoseTokenVerifier({
    issuer: ISSUER, audience: AUDIENCE, keys: { jwks: createLocalJWKSet({ keys: [publicJwk] }) },
  });
});

function sign(changes: { iss?: string; aud?: string; exp?: number; aal?: string } = {}) {
  return new SignJWT({ aal: changes.aal ?? 'aal1', session_id: 'ses-1', app_metadata: { rol: 'hogar', id_perfil: 'u-1', provider: 'email' } })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject(SUB)
    .setIssuer(changes.iss ?? ISSUER)
    .setAudience(changes.aud ?? AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(changes.exp ?? Math.floor(Date.now() / 1000) + 3600)
    .sign(privateKey);
}

async function expectUnauthenticated(token: string): Promise<void> {
  await expect(verifier.verify(token)).rejects.toBeInstanceOf(Unauthenticated);
}

describe('verificador de tokens (jose)', () => {
  it('PR-14-001 · un token válido devuelve id, aal, sesión y solo las claves propias de app_metadata [RS-01, D-20]', async () => {
    const r = await verifier.verify(await sign({ aal: 'aal2' }));
    expect(r.idAuth).toBe(SUB);
    expect(r.aal).toBe('aal2');
    expect(r.sessionId).toBe('ses-1');
    expect(r.appMetadata).toEqual({ rol: 'hogar', id_perfil: 'u-1' });
  });

  it('PR-14-002 · firma alterada, otro emisor, otra audiencia o token vencido → 401 [RS-01, S1]', async () => {
    const valid = await sign();
    const [h, p, s] = valid.split('.');
    const tamperedSignature = `${h}.${p}.${(s ?? '').slice(0, -2)}${(s ?? '').endsWith('AA') ? 'BB' : 'AA'}`;
    const tamperedPayload = `${h}.${Buffer.from(JSON.stringify({ sub: SUB, aud: AUDIENCE, iss: ISSUER, exp: 9999999999, app_metadata: { rol: 'administrador' } })).toString('base64url')}.${s}`;
    await expectUnauthenticated(tamperedSignature);
    await expectUnauthenticated(tamperedPayload);
    await expectUnauthenticated(await sign({ iss: 'https://otro.supabase.co/auth/v1' }));
    await expectUnauthenticated(await sign({ aud: 'anon' }));
    await expectUnauthenticated(await sign({ exp: Math.floor(Date.now() / 1000) - 60 }));
    await expectUnauthenticated('no-es-un-jwt');
  });

  it('PR-14-003 · alg none y HS256 firmado con la llave pública (confusión de algoritmo) → 401 [RS-01]', async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const load = { sub: SUB, aud: AUDIENCE, iss: ISSUER, exp: Math.floor(Date.now() / 1000) + 3600 };
    await expectUnauthenticated(`${b64({ alg: 'none', typ: 'JWT' })}.${b64(load)}.`);
    const confusion = await new SignJWT(load)
      .setProtectedHeader({ alg: 'HS256', kid: 'k1' })
      .sign(new TextEncoder().encode(JSON.stringify(publicJwk)));
    await expectUnauthenticated(confusion);
  });

  it('PR-14-004 · si las llaves públicas no se pueden obtener responde 503 (falla cerrada) [RS-22, RS-01]', async () => {
    const down = new JoseTokenVerifier({
      issuer: ISSUER, audience: AUDIENCE, keys: { jwks: async () => { throw new errors.JWKSTimeout(); } },
    });
    await expect(down.verify(await sign())).rejects.toBeInstanceOf(ExternalServiceUnavailable);
  });

  it('PR-14-005 · con HS256 configurado se acepta su secreto y se rechaza un token asimétrico [RS-01, D-5]', async () => {
    const secret = new TextEncoder().encode('secreto-compartido-de-al-menos-32-caracteres');
    const hs = new JoseTokenVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: { secret: secret } });
    const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(SUB).setIssuer(ISSUER)
      .setAudience(AUDIENCE).setExpirationTime('1h').sign(secret);
    expect((await hs.verify(token)).idAuth).toBe(SUB);
    await expect(hs.verify(await sign())).rejects.toBeInstanceOf(Unauthenticated);
  });
});
