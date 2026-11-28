import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { Unauthenticated, ExternalServiceUnavailable } from '../../shared/errors.js';
import type { VerifiedToken, TokenVerifier } from '../../domain/identity/ports.js';
import type { AppMetadata } from '../../domain/identity/roles.js';

export interface VerifierOptions {
  issuer: string;
  audience: string;
  /** Llaves públicas del proyecto (JWKS) o, solo si el proyecto usa HS256, el secreto compartido. */
  keys: { jwks: JWTVerifyGetKey } | { secret: Uint8Array };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** JWKS remoto con caché y tiempo límite (el proyecto firma con ES256, ver CP0). */
export function remoteJwks(url: string): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(url), { timeoutDuration: 3000, cooldownDuration: 30_000, cacheMaxAge: 10 * 60_000 });
}

/**
 * Verifica JWT de Supabase con `jose` (D-5, RS-01): firma, `exp`, `aud`, `iss` y algoritmo permitido. Con JWKS solo
 * se aceptan algoritmos asimétricos, así un token HS256 firmado con la llave pública no pasa (confusión de algoritmo).
 */
export class JoseTokenVerifier implements TokenVerifier {
  constructor(private readonly options: VerifierOptions) {}

  async verify(token: string): Promise<VerifiedToken> {
    let payload: JWTPayload;
    try {
      const jwtOptions = { issuer: this.options.issuer, audience: this.options.audience, clockTolerance: 5 };
      payload =
        'jwks' in this.options.keys
          ? (await jwtVerify(token, this.options.keys.jwks, { ...jwtOptions, algorithms: ['ES256', 'RS256', 'EdDSA'] })).payload
          : (await jwtVerify(token, this.options.keys.secret, { ...jwtOptions, algorithms: ['HS256'] })).payload;
    } catch (e) {
      if (e instanceof errors.JWKSTimeout || (e instanceof errors.JOSEError && e.code === 'ERR_JWKS_INVALID')) {
        throw new ExternalServiceUnavailable('No se pudieron obtener las llaves de verificación', 'jwks_unavailable', e);
      }
      if (e instanceof errors.JOSEError || e instanceof TypeError) throw new Unauthenticated('Token inválido o vencido', 'invalid_token');
      // Fallo de red al traer el JWKS: falla cerrada.
      throw new ExternalServiceUnavailable('No se pudieron obtener las llaves de verificación', 'jwks_unavailable', e);
    }

    if (typeof payload.sub !== 'string' || !UUID.test(payload.sub) || typeof payload.exp !== 'number') {
      throw new Unauthenticated('Token inválido o vencido', 'invalid_token');
    }
    const app = (payload.app_metadata ?? {}) as Record<string, unknown>;
    const appMetadata: AppMetadata = {};
    if (typeof app.rol === 'string') appMetadata.rol = app.rol as AppMetadata['rol'];
    if (typeof app.id_perfil === 'string') appMetadata.id_perfil = app.id_perfil;
    if (typeof app.prueba === 'string') appMetadata.prueba = app.prueba;

    return {
      idAuth: payload.sub,
      aal: payload.aal === 'aal2' ? 'aal2' : 'aal1',
      appMetadata,
      sessionId: typeof payload.session_id === 'string' ? payload.session_id : null,
      expiresAt: new Date(payload.exp * 1000),
    };
  }
}
