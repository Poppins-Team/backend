import { createLocalJWKSet, errors, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { NoAutenticado, ServicioExternoNoDisponible } from '../../../src/compartido/errores.js';
import { VerificadorTokenJose } from '../../../src/infraestructura/adaptadores/verificador-token.jose.js';

const EMISOR = 'https://proyecto.supabase.co/auth/v1';
const AUDIENCIA = 'authenticated';
const SUB = '6f1c2b3a-1111-4222-8333-444455556666';

let privada: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
let jwkPublica: JWK;
let verificador: VerificadorTokenJose;

beforeAll(async () => {
  const par = await generateKeyPair('ES256', { extractable: true });
  privada = par.privateKey;
  jwkPublica = { ...(await exportJWK(par.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
  verificador = new VerificadorTokenJose({
    emisor: EMISOR, audiencia: AUDIENCIA, llaves: { jwks: createLocalJWKSet({ keys: [jwkPublica] }) },
  });
});

function firmar(cambios: { iss?: string; aud?: string; exp?: number; aal?: string } = {}) {
  return new SignJWT({ aal: cambios.aal ?? 'aal1', session_id: 'ses-1', app_metadata: { rol: 'hogar', id_perfil: 'u-1', provider: 'email' } })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject(SUB)
    .setIssuer(cambios.iss ?? EMISOR)
    .setAudience(cambios.aud ?? AUDIENCIA)
    .setIssuedAt()
    .setExpirationTime(cambios.exp ?? Math.floor(Date.now() / 1000) + 3600)
    .sign(privada);
}

async function esperarNoAutenticado(token: string): Promise<void> {
  await expect(verificador.verificar(token)).rejects.toBeInstanceOf(NoAutenticado);
}

describe('verificador de tokens (jose)', () => {
  it('PR-14-001 · un token válido devuelve id, aal, sesión y solo las claves propias de app_metadata [RS-01, D-20]', async () => {
    const r = await verificador.verificar(await firmar({ aal: 'aal2' }));
    expect(r.idAuth).toBe(SUB);
    expect(r.aal).toBe('aal2');
    expect(r.idSesion).toBe('ses-1');
    expect(r.appMetadata).toEqual({ rol: 'hogar', id_perfil: 'u-1' });
  });

  it('PR-14-002 · firma alterada, otro emisor, otra audiencia o token vencido → 401 [RS-01, S1]', async () => {
    const valido = await firmar();
    const [h, p, s] = valido.split('.');
    const firmaAlterada = `${h}.${p}.${(s ?? '').slice(0, -2)}${(s ?? '').endsWith('AA') ? 'BB' : 'AA'}`;
    const cargaAlterada = `${h}.${Buffer.from(JSON.stringify({ sub: SUB, aud: AUDIENCIA, iss: EMISOR, exp: 9999999999, app_metadata: { rol: 'administrador' } })).toString('base64url')}.${s}`;
    await esperarNoAutenticado(firmaAlterada);
    await esperarNoAutenticado(cargaAlterada);
    await esperarNoAutenticado(await firmar({ iss: 'https://otro.supabase.co/auth/v1' }));
    await esperarNoAutenticado(await firmar({ aud: 'anon' }));
    await esperarNoAutenticado(await firmar({ exp: Math.floor(Date.now() / 1000) - 60 }));
    await esperarNoAutenticado('no-es-un-jwt');
  });

  it('PR-14-003 · alg none y HS256 firmado con la llave pública (confusión de algoritmo) → 401 [RS-01]', async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const carga = { sub: SUB, aud: AUDIENCIA, iss: EMISOR, exp: Math.floor(Date.now() / 1000) + 3600 };
    await esperarNoAutenticado(`${b64({ alg: 'none', typ: 'JWT' })}.${b64(carga)}.`);
    const confusion = await new SignJWT(carga)
      .setProtectedHeader({ alg: 'HS256', kid: 'k1' })
      .sign(new TextEncoder().encode(JSON.stringify(jwkPublica)));
    await esperarNoAutenticado(confusion);
  });

  it('PR-14-004 · si las llaves públicas no se pueden obtener responde 503 (falla cerrada) [RS-22, RS-01]', async () => {
    const caido = new VerificadorTokenJose({
      emisor: EMISOR, audiencia: AUDIENCIA, llaves: { jwks: async () => { throw new errors.JWKSTimeout(); } },
    });
    await expect(caido.verificar(await firmar())).rejects.toBeInstanceOf(ServicioExternoNoDisponible);
  });

  it('PR-14-005 · con HS256 configurado se acepta su secreto y se rechaza un token asimétrico [RS-01, D-5]', async () => {
    const secreto = new TextEncoder().encode('secreto-compartido-de-al-menos-32-caracteres');
    const hs = new VerificadorTokenJose({ emisor: EMISOR, audiencia: AUDIENCIA, llaves: { secreto } });
    const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(SUB).setIssuer(EMISOR)
      .setAudience(AUDIENCIA).setExpirationTime('1h').sign(secreto);
    expect((await hs.verificar(token)).idAuth).toBe(SUB);
    await expect(hs.verificar(await firmar())).rejects.toBeInstanceOf(NoAutenticado);
  });
});
