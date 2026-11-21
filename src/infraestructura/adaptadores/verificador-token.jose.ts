import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { NoAutenticado, ServicioExternoNoDisponible } from '../../compartido/errores.js';
import type { TokenVerificado, VerificadorToken } from '../../dominio/identidad/puertos.js';
import type { MetadatosApp } from '../../dominio/identidad/roles.js';

export interface OpcionesVerificador {
  emisor: string;
  audiencia: string;
  /** Llaves públicas del proyecto (JWKS) o, solo si el proyecto usa HS256, el secreto compartido. */
  llaves: { jwks: JWTVerifyGetKey } | { secreto: Uint8Array };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** JWKS remoto con caché y tiempo límite (el proyecto firma con ES256, ver CP0). */
export function jwksRemoto(url: string): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(url), { timeoutDuration: 3000, cooldownDuration: 30_000, cacheMaxAge: 10 * 60_000 });
}

/**
 * Verifica JWT de Supabase con `jose` (D-5, RS-01): firma, `exp`, `aud`, `iss` y algoritmo permitido. Con JWKS solo
 * se aceptan algoritmos asimétricos, así un token HS256 firmado con la llave pública no pasa (confusión de algoritmo).
 */
export class VerificadorTokenJose implements VerificadorToken {
  constructor(private readonly opciones: OpcionesVerificador) {}

  async verificar(token: string): Promise<TokenVerificado> {
    let payload: JWTPayload;
    try {
      const opcionesJwt = { issuer: this.opciones.emisor, audience: this.opciones.audiencia, clockTolerance: 5 };
      payload =
        'jwks' in this.opciones.llaves
          ? (await jwtVerify(token, this.opciones.llaves.jwks, { ...opcionesJwt, algorithms: ['ES256', 'RS256', 'EdDSA'] })).payload
          : (await jwtVerify(token, this.opciones.llaves.secreto, { ...opcionesJwt, algorithms: ['HS256'] })).payload;
    } catch (e) {
      if (e instanceof errors.JWKSTimeout || (e instanceof errors.JOSEError && e.code === 'ERR_JWKS_INVALID')) {
        throw new ServicioExternoNoDisponible('No se pudieron obtener las llaves de verificación', 'jwks_no_disponible', e);
      }
      if (e instanceof errors.JOSEError || e instanceof TypeError) throw new NoAutenticado('Token inválido o vencido', 'token_invalido');
      // Fallo de red al traer el JWKS: falla cerrada.
      throw new ServicioExternoNoDisponible('No se pudieron obtener las llaves de verificación', 'jwks_no_disponible', e);
    }

    if (typeof payload.sub !== 'string' || !UUID.test(payload.sub) || typeof payload.exp !== 'number') {
      throw new NoAutenticado('Token inválido o vencido', 'token_invalido');
    }
    const app = (payload.app_metadata ?? {}) as Record<string, unknown>;
    const appMetadata: MetadatosApp = {};
    if (typeof app.rol === 'string') appMetadata.rol = app.rol as MetadatosApp['rol'];
    if (typeof app.id_perfil === 'string') appMetadata.id_perfil = app.id_perfil;
    if (typeof app.prueba === 'string') appMetadata.prueba = app.prueba;

    return {
      idAuth: payload.sub,
      aal: payload.aal === 'aal2' ? 'aal2' : 'aal1',
      appMetadata,
      idSesion: typeof payload.session_id === 'string' ? payload.session_id : null,
      expira: new Date(payload.exp * 1000),
    };
  }
}
