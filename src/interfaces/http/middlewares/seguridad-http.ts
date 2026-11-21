import helmet from 'helmet';
import cors from 'cors';
import type { RequestHandler } from 'express';
import { Prohibido } from '../../../compartido/errores.js';
import { CABECERA_CORRELACION } from './correlacion.js';

/**
 * Cabeceras de seguridad (RS-11). La API solo sirve JSON, así que la CSP no permite cargar nada.
 * HSTS de un año con subdominios.
 */
export function cabecerasSeguridad(): RequestHandler {
  return helmet({
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: true },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'no-referrer' },
  });
}

/**
 * CORS con lista blanca exacta (D-8). Las peticiones sin cabecera `Origin` (apps móviles, servidor a servidor,
 * herramientas) no son de navegador y pasan; un origen de navegador fuera de la lista recibe 403.
 */
export function corsListaBlanca(origenes: readonly string[]): RequestHandler {
  const permitidos = new Set(origenes);
  return cors({
    origin: (origen, listo) => {
      if (!origen || permitidos.has(origen)) {
        listo(null, true);
        return;
      }
      listo(new Prohibido('Origen no permitido', 'origen_no_permitido'));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', CABECERA_CORRELACION],
    exposedHeaders: [CABECERA_CORRELACION, 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
    credentials: false,
    maxAge: 600,
  });
}
