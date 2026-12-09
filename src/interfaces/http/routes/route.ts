import type { RequestHandler } from 'express';
import type { AccessMethod, RouteGate, RouteRole } from '../../../application/identity/contract.js';
import type { AdminLevel } from '../../../domain/identity/roles.js';

/**
 * Declaración de rutas (CP2.1, punto 5). Toda ruta declara quién puede usarla; el router guarda estos metadatos
 * para que las baterías de seguridad (S1–S4) puedan enumerar todas las rutas. Los tipos de rol y puerta son los
 * de la política de acceso del dominio (`anonymous`: sin token; `unregistered`: credencial sin rol, D-33).
 */
export type { RouteGate, RouteRole };
export type HttpMethod = AccessMethod;

export interface RouteDefinition {
  method: HttpMethod;
  /** Camino relativo a /api/v1; empieza con '/'. */
  path: string;
  roles: readonly RouteRole[];
  levels?: readonly AdminLevel[];
  /** Consulta a Auth que la sesión siga activa antes de atender (RS-04). Siempre en las rutas aal2. */
  sensitive: boolean;
  aal2: boolean;
  gate: RouteGate;
  /** B5.11: sigue abierta con una política nueva sin aceptar. */
  skipConsent?: boolean;
  /** BACKEND-3 §3.4: escritura del administrador que exige `motivo` (5 a 500 caracteres) y lo lleva a la bitácora. */
  reason?: boolean;
  /** Middlewares propios de la ruta que corren primero (límite de uso, subida multipart). */
  before: readonly RequestHandler[];
  handler: RequestHandler;
}

export interface RouteInput {
  method: HttpMethod;
  path: string;
  roles: readonly RouteRole[];
  levels?: readonly AdminLevel[];
  sensitive?: boolean;
  aal2?: boolean;
  gate?: RouteGate;
  skipConsent?: boolean;
  reason?: boolean;
  before?: readonly RequestHandler[];
  handler: RequestHandler;
}

export type RouteSummary = Omit<RouteDefinition, 'handler' | 'before'>;

/** Valida la declaración (error de programación: se lanza al arrancar) y completa los valores por defecto. */
export function route(input: RouteInput): RouteDefinition {
  const where = `${input.method.toUpperCase()} ${input.path}`;
  const fail = (reason: string): never => {
    throw new Error(`Ruta mal declarada (${where}): ${reason}`);
  };
  if (!input.path.startsWith('/')) fail('el camino debe empezar con /');
  if (input.roles.length === 0) fail('debe declarar al menos un rol (lo no declarado se niega, RS-06)');
  const anonymous = input.roles.includes('anonymous');
  if (anonymous && input.roles.length > 1) fail('anonymous no se combina con otros roles');
  if (anonymous && (input.sensitive || input.aal2 || input.levels)) fail('una ruta anónima no puede ser sensible, aal2 ni tener niveles');
  if (input.levels && !input.roles.includes('administrador')) fail('levels solo aplica a rutas de administrador');
  if (/^\/admin(\/|$)/.test(input.path) && input.aal2 !== true) fail('todo /admin/* exige aal2 (D-34)');
  if (input.reason && (input.aal2 !== true || input.roles.join() !== 'administrador' || input.method === 'get')) {
    fail('el motivo solo aplica a escrituras del administrador con aal2 (BACKEND-3 §3.4)');
  }

  return {
    method: input.method,
    path: input.path,
    roles: [...input.roles],
    ...(input.levels ? { levels: [...input.levels] } : {}),
    // DEF-81-01: un administrador no tiene estado de cuenta en la base; su suspensión es solo el ban en Auth. Por eso
    // toda ruta aal2 (todo /admin/*) consulta la sesión en Auth: sin esto, su token seguía sirviendo hasta vencer.
    sensitive: input.sensitive === true || input.aal2 === true,
    aal2: input.aal2 ?? false,
    gate: input.gate ?? 'standard',
    ...(input.skipConsent ? { skipConsent: true } : {}),
    ...(input.reason ? { reason: true } : {}),
    before: [...(input.before ?? [])],
    handler: input.handler,
  };
}

/** Metadatos sin el handler, para enumerar las rutas en las pruebas de seguridad. */
export function summarizeRoutes(routes: readonly RouteDefinition[]): RouteSummary[] {
  return routes.map(({ handler: _handler, before: _before, ...summary }) => summary);
}

/** Lanza Error si dos rutas tienen el mismo método y camino. */
export function assertUniqueRoutes(routes: readonly RouteDefinition[]): void {
  const seen = new Set<string>();
  for (const r of routes) {
    const key = `${r.method} ${r.path}`;
    if (seen.has(key)) throw new Error(`Ruta duplicada: ${key.toUpperCase()}`);
    seen.add(key);
  }
}
