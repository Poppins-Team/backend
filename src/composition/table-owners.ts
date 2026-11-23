import type { Mandato } from '../shared/mandate.js';

/** Módulos de §5.1 (nombres en inglés: son las carpetas de src/application, src/domain y src/infrastructure/repositories). */
export const MODULOS = ['identity', 'catalog', 'bookings', 'payments', 'tracking', 'reviews', 'support',
  'company_operations', 'administration', 'notifications', 'reports', 'audit'] as const;
export type Modulo = (typeof MODULOS)[number];

export interface DuenoTabla { modulo: Modulo; mandato: Mandato; }

/** Anexo B. Clave: nombre de tabla sin esquema para `public`; con prefijo `interno.` para el esquema interno. */
export const DUENOS_TABLAS: Readonly<Record<string, DuenoTabla>> = {
  // identidad
  'usuario': { modulo: 'identity', mandato: 'LE' },
  'telefono_usuario': { modulo: 'identity', mandato: 'LE' },
  'direccion': { modulo: 'identity', mandato: 'LE' },
  'responsable_empresa': { modulo: 'identity', mandato: 'LE' },
  'personal': { modulo: 'identity', mandato: 'LE' },
  'telefono_personal': { modulo: 'identity', mandato: 'LE' },
  'administrador': { modulo: 'identity', mandato: 'LE' },
  'interno.consentimiento': { modulo: 'identity', mandato: 'LE' },
  // catalogo
  'empresa': { modulo: 'catalog', mandato: 'LE' },
  'zona_empresa': { modulo: 'catalog', mandato: 'LE' },
  'categoria_servicio': { modulo: 'catalog', mandato: 'LE' },
  'servicio_adicional': { modulo: 'catalog', mandato: 'LE' },
  'servicio_empresa': { modulo: 'catalog', mandato: 'LE' },
  'empresa_servicio_adicional': { modulo: 'catalog', mandato: 'LE' },
  'cupo': { modulo: 'catalog', mandato: 'LE' },
  'personal_categoria': { modulo: 'catalog', mandato: 'LE' },
  'horario_personal': { modulo: 'catalog', mandato: 'LE' },
  // reservas
  'reserva': { modulo: 'bookings', mandato: 'LE' },
  'reserva_servicio_adicional': { modulo: 'bookings', mandato: 'LE' },
  'evidencia_reserva': { modulo: 'bookings', mandato: 'LE' },
  'interno.idempotencia': { modulo: 'bookings', mandato: 'LE' },
  // pagos
  'pago': { modulo: 'payments', mandato: 'LE' },
  'metodo_pago': { modulo: 'payments', mandato: 'LE' },
  'interno.intento_pago': { modulo: 'payments', mandato: 'LE' },
  // seguimiento
  'seguimiento': { modulo: 'tracking', mandato: 'LE' },
  // resenas
  'resena': { modulo: 'reviews', mandato: 'LE' },
  'resena_etiqueta': { modulo: 'reviews', mandato: 'LE' },
  // soporte
  'incidencia': { modulo: 'support', mandato: 'LE' },
  'ticket_soporte': { modulo: 'support', mandato: 'LE' },
  'mensaje_ticket': { modulo: 'support', mandato: 'LE' },
  // notificaciones
  'notificacion': { modulo: 'notifications', mandato: 'LE' },
  'preferencia_notificacion': { modulo: 'notifications', mandato: 'LE' },
  // administracion
  'verificacion_empresa': { modulo: 'administration', mandato: 'LE' },
  'documento_verificacion_empresa': { modulo: 'administration', mandato: 'LE' },
  'verificacion_personal': { modulo: 'administration', mandato: 'LE' },
  'documento_verificacion_personal': { modulo: 'administration', mandato: 'LE' },
  // auditoria
  'bitacora_auditoria': { modulo: 'audit', mandato: 'I' },
  'interno.outbox': { modulo: 'audit', mandato: 'LE' },
};
