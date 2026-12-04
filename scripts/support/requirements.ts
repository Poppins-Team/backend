/**
 * Catálogo de requisitos de la SRS que traza la matriz de TESTS-PERFORMED.md (CP9.1, Q5). Los nombres son un resumen
 * de cómo los usa ORDEN-CC-BACKEND-1. La orden no dice cuáles RS son "Must": Q5 exige prueba a TODO requisito que
 * aplica al backend, que es más estricto.
 *
 * - `backend`: necesita al menos una prueba que pase (su ID en el título, entre corchetes).
 * - `metric`: lo mide `verify` sin una prueba propia (por ejemplo `npm audit`, S20).
 * - `out_of_scope`: no es de esta orden; la matriz muestra el motivo.
 */
export type Scope =
  | { type: 'backend' }
  | { type: 'metric'; metric: string; detail: string }
  | { type: 'out_of_scope'; reason: string };

export interface Requirement {
  id: string;
  name: string;
  scope: Scope;
}

const backend: Scope = { type: 'backend' };

export const REQUIREMENTS: readonly Requirement[] = [
  { id: 'RF-01', name: 'Registro y cuentas (hogar, empresa y perfil propio)', scope: backend },
  { id: 'RF-02', name: 'Comparar empresas', scope: backend },
  { id: 'RF-03', name: 'Ficha de la empresa', scope: backend },
  { id: 'RF-04', name: 'Agendar', scope: backend },
  { id: 'RF-05', name: 'Pagar', scope: backend },
  { id: 'RF-06', name: 'Seguimiento de la reserva', scope: backend },
  { id: 'RF-07', name: 'Reseñas', scope: backend },
  { id: 'RF-08', name: 'Gestión de la empresa (perfil, servicios, agenda y reservas)', scope: backend },
  { id: 'RF-09', name: 'Notificaciones', scope: backend },
  { id: 'RF-10', name: 'Ubicación del personal en tiempo real (parte del backend)', scope: backend },
  { id: 'RF-11', name: 'Asignaciones y operación del personal en campo', scope: backend },
  { id: 'RF-12', name: 'Certificación de empresas y verificación del personal', scope: backend },
  { id: 'RF-13', name: 'Soporte, tickets, disputas e incidencias', scope: backend },
  { id: 'RNF-01', name: 'Pantallas clave en 3 s o menos', scope: backend },
  { id: 'RD-03', name: '40 usuarios concurrentes', scope: backend },
  { id: 'RS-01', name: 'Autenticación con JWT verificado; mensajes que no revelan cuentas', scope: backend },
  { id: 'RS-02', name: 'Política de contraseñas', scope: backend },
  { id: 'RS-03', name: 'Cambio de credenciales y cierre de sesiones', scope: backend },
  { id: 'RS-04', name: 'Sesión real en rutas sensibles y revocación', scope: backend },
  { id: 'RS-05', name: 'MFA (aal2) para administradores', scope: backend },
  { id: 'RS-06', name: 'Autorización por rol y nivel con negación por defecto', scope: backend },
  { id: 'RS-07', name: 'Propiedad del recurso', scope: backend },
  { id: 'RS-08', name: 'Validación estricta de entradas', scope: backend },
  { id: 'RS-09', name: 'SQL parametrizado', scope: backend },
  { id: 'RS-10', name: 'Texto del usuario sin interpretar', scope: backend },
  { id: 'RS-11', name: 'Cabeceras HTTP, CORS y errores controlados', scope: backend },
  { id: 'RS-12', name: 'Límites de uso', scope: backend },
  { id: 'RS-13', name: 'Integridad transaccional y de estados', scope: backend },
  { id: 'RS-14', name: 'Conexión segura a la base', scope: backend },
  { id: 'RS-15', name: 'Cifrado de los datos sensibles', scope: backend },
  { id: 'RS-16', name: 'Archivos seguros', scope: backend },
  { id: 'RS-17', name: 'Consentimiento y datos mínimos en notificaciones', scope: backend },
  { id: 'RS-18', name: 'Dirección completa solo desde confirmada', scope: backend },
  { id: 'RS-19', name: 'Canal de tiempo real restringido', scope: backend },
  { id: 'RS-20', name: 'Pagos íntegros', scope: backend },
  { id: 'RS-21', name: 'Bitácora de solo inserción', scope: backend },
  { id: 'RS-22', name: 'Errores y logs sin datos sensibles; falla cerrada', scope: backend },
  { id: 'RS-23', name: 'Secretos fuera del código', scope: backend },
  { id: 'RS-24', name: 'Mínimo privilegio en la base', scope: backend },
  { id: 'RS-25', name: 'Respaldos diarios cifrados', scope: { type: 'out_of_scope', reason: 'operación del proyecto (§13): otra orden' } },
  { id: 'RS-26', name: 'Dependencias sin vulnerabilidades críticas ni altas', scope: { type: 'metric', metric: 'S20', detail: '`npm audit` en `npm run verify -- --full`' } },
  { id: 'RS-27', name: 'Monitoreo con alertas', scope: { type: 'out_of_scope', reason: 'operación del proyecto (§13): otra orden' } },
  { id: 'RS-28', name: 'Seguridad de la app móvil', scope: { type: 'out_of_scope', reason: 'no aplica al backend: app móvil (frontend)' } },
];

export interface TaggedTest {
  id: string;
  tags: readonly string[];
  status: string;
}

export interface TraceabilityResult {
  /** Requisitos con prueba o con su métrica (de los que la necesitan). */
  covered: string[];
  /** Requisitos `backend` sin ninguna prueba que pase. */
  missing: string[];
  /** Requisitos `metric` cuya métrica no está en verde. */
  pendingMetrics: string[];
}

/** Q5: cada requisito `backend` tiene al menos una prueba que pasa; cada `metric`, su métrica en verde. */
export function traceability(tests: readonly TaggedTest[], metricsOk: ReadonlySet<string>): TraceabilityResult {
  const withTest = new Set(tests.filter((p) => p.status === 'passed').flatMap((p) => p.tags));
  const out: TraceabilityResult = { covered: [], missing: [], pendingMetrics: [] };
  for (const r of REQUIREMENTS) {
    if (r.scope.type === 'backend') (withTest.has(r.id) ? out.covered : out.missing).push(r.id);
    else if (r.scope.type === 'metric') (metricsOk.has(r.scope.metric) ? out.covered : out.pendingMetrics).push(r.id);
  }
  return out;
}
