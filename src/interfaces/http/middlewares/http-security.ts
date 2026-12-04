import helmet from 'helmet';
import cors from 'cors';
import type { RequestHandler } from 'express';
import { Forbidden } from '../../../shared/errors.js';
import { CORRELATION_HEADER } from './correlation.js';

/**
 * Cabeceras de seguridad (RS-11). La API solo sirve JSON, así que la CSP no permite cargar nada.
 * HSTS de un año con subdominios.
 */
export function securityHeaders(): RequestHandler {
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
export function corsAllowlist(origins: readonly string[]): RequestHandler {
  const allowed = new Set(origins);
  return cors({
    origin: (origin, ready) => {
      if (!origin || allowed.has(origin)) {
        ready(null, true);
        return;
      }
      ready(new Forbidden('Origen no permitido', 'origin_not_allowed'));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', CORRELATION_HEADER],
    exposedHeaders: [CORRELATION_HEADER, 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
    credentials: false,
    maxAge: 600,
  });
}
