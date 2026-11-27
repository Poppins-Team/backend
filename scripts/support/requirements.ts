/**
 * Catálogo de requisitos de la SRS que traza la matriz de TESTS-PERFORMED.md (CP9.1, Q5). Los nombres son un resumen
 * de cómo los usa ORDEN-CC-BACKEND-1. La orden no dice cuáles RS son "Must": Q5 exige prueba a TODO requisito que
 * aplica al backend, que es más estricto.
 *
 * - `backend`: necesita al menos una prueba que pase (su ID en el título, entre corchetes).
 * - `metrica`: lo mide `verificar` sin una prueba propia (por ejemplo `npm audit`, S20).
 * - `fuera`: no es de esta orden; la matriz muestra el motivo.
 */
export type Alcance =
  | { tipo: 'backend' }
  | { tipo: 'metrica'; metrica: string; detalle: string }
  | { tipo: 'fuera'; motivo: string };

export interface Requisito {
  id: string;
  nombre: string;
  alcance: Alcance;
}

const backend: Alcance = { tipo: 'backend' };

export const REQUISITOS: readonly Requisito[] = [
  { id: 'RF-01', nombre: 'Registro y cuentas (hogar, empresa y perfil propio)', alcance: backend },
  { id: 'RF-02', nombre: 'Comparar empresas', alcance: backend },
  { id: 'RF-03', nombre: 'Ficha de la empresa', alcance: backend },
  { id: 'RF-04', nombre: 'Agendar', alcance: backend },
  { id: 'RF-05', nombre: 'Pagar', alcance: backend },
  { id: 'RF-06', nombre: 'Seguimiento de la reserva', alcance: backend },
  { id: 'RF-07', nombre: 'Reseñas', alcance: backend },
  { id: 'RF-08', nombre: 'Gestión de la empresa (perfil, servicios, agenda y reservas)', alcance: backend },
  { id: 'RF-09', nombre: 'Notificaciones', alcance: backend },
  { id: 'RF-10', nombre: 'Ubicación del personal en tiempo real (parte del backend)', alcance: backend },
  { id: 'RF-11', nombre: 'Asignaciones y operación del personal en campo', alcance: backend },
  { id: 'RF-12', nombre: 'Certificación de empresas y verificación del personal', alcance: backend },
  { id: 'RF-13', nombre: 'Soporte, tickets, disputas e incidencias', alcance: backend },
  { id: 'RNF-01', nombre: 'Pantallas clave en 3 s o menos', alcance: backend },
  { id: 'RD-03', nombre: '40 usuarios concurrentes', alcance: backend },
  { id: 'RS-01', nombre: 'Autenticación con JWT verificado; mensajes que no revelan cuentas', alcance: backend },
  { id: 'RS-02', nombre: 'Política de contraseñas', alcance: backend },
  { id: 'RS-03', nombre: 'Cambio de credenciales y cierre de sesiones', alcance: backend },
  { id: 'RS-04', nombre: 'Sesión real en rutas sensibles y revocación', alcance: backend },
  { id: 'RS-05', nombre: 'MFA (aal2) para administradores', alcance: backend },
  { id: 'RS-06', nombre: 'Autorización por rol y nivel con negación por defecto', alcance: backend },
  { id: 'RS-07', nombre: 'Propiedad del recurso', alcance: backend },
  { id: 'RS-08', nombre: 'Validación estricta de entradas', alcance: backend },
  { id: 'RS-09', nombre: 'SQL parametrizado', alcance: backend },
  { id: 'RS-10', nombre: 'Texto del usuario sin interpretar', alcance: backend },
  { id: 'RS-11', nombre: 'Cabeceras HTTP, CORS y errores controlados', alcance: backend },
  { id: 'RS-12', nombre: 'Límites de uso', alcance: backend },
  { id: 'RS-13', nombre: 'Integridad transaccional y de estados', alcance: backend },
  { id: 'RS-14', nombre: 'Conexión segura a la base', alcance: backend },
  { id: 'RS-15', nombre: 'Cifrado de los datos sensibles', alcance: backend },
  { id: 'RS-16', nombre: 'Archivos seguros', alcance: backend },
  { id: 'RS-17', nombre: 'Consentimiento y datos mínimos en notificaciones', alcance: backend },
  { id: 'RS-18', nombre: 'Dirección completa solo desde confirmada', alcance: backend },
  { id: 'RS-19', nombre: 'Canal de tiempo real restringido', alcance: backend },
  { id: 'RS-20', nombre: 'Pagos íntegros', alcance: backend },
  { id: 'RS-21', nombre: 'Bitácora de solo inserción', alcance: backend },
  { id: 'RS-22', nombre: 'Errores y logs sin datos sensibles; falla cerrada', alcance: backend },
  { id: 'RS-23', nombre: 'Secretos fuera del código', alcance: backend },
  { id: 'RS-24', nombre: 'Mínimo privilegio en la base', alcance: backend },
  { id: 'RS-25', nombre: 'Respaldos diarios cifrados', alcance: { tipo: 'fuera', motivo: 'operación del proyecto (§13): otra orden' } },
  { id: 'RS-26', nombre: 'Dependencias sin vulnerabilidades críticas ni altas', alcance: { tipo: 'metrica', metrica: 'S20', detalle: '`npm audit` en `npm run verificar -- --completo`' } },
  { id: 'RS-27', nombre: 'Monitoreo con alertas', alcance: { tipo: 'fuera', motivo: 'operación del proyecto (§13): otra orden' } },
  { id: 'RS-28', nombre: 'Seguridad de la app móvil', alcance: { tipo: 'fuera', motivo: 'no aplica al backend: app móvil (frontend)' } },
];

export interface PruebaConEtiquetas {
  id: string;
  etiquetas: readonly string[];
  estado: string;
}

export interface ResultadoTrazabilidad {
  /** Requisitos con prueba o con su métrica (de los que la necesitan). */
  cubiertos: string[];
  /** Requisitos `backend` sin ninguna prueba que pase. */
  faltantes: string[];
  /** Requisitos `metrica` cuya métrica no está en verde. */
  metricasPendientes: string[];
}

/** Q5: cada requisito `backend` tiene al menos una prueba que pasa; cada `metrica`, su métrica en verde. */
export function trazabilidad(pruebas: readonly PruebaConEtiquetas[], metricasOk: ReadonlySet<string>): ResultadoTrazabilidad {
  const conPrueba = new Set(pruebas.filter((p) => p.estado === 'passed').flatMap((p) => p.etiquetas));
  const out: ResultadoTrazabilidad = { cubiertos: [], faltantes: [], metricasPendientes: [] };
  for (const r of REQUISITOS) {
    if (r.alcance.tipo === 'backend') (conPrueba.has(r.id) ? out.cubiertos : out.faltantes).push(r.id);
    else if (r.alcance.tipo === 'metrica') (metricasOk.has(r.alcance.metrica) ? out.cubiertos : out.metricasPendientes).push(r.id);
  }
  return out;
}
