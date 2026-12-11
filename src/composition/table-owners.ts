import type { Mandate } from '../shared/mandate.js';

/** Módulos de §5.1 (nombres en inglés: son las carpetas de src/application, src/domain y src/infrastructure/repositories). */
export const MODULES = ['identity', 'catalog', 'bookings', 'payments', 'tracking', 'reviews', 'support',
  'company_operations', 'administration', 'notifications', 'reports', 'audit'] as const;
export type Module = (typeof MODULES)[number];

export interface TableOwner { module: Module; mandate: Mandate; }

/** Anexo B. Clave: nombre de tabla sin esquema para `public`; con prefijo `interno.` para el esquema interno. */
export const TABLE_OWNERS: Readonly<Record<string, TableOwner>> = {
  // identidad
  'usuario': { module: 'identity', mandate: 'LE' },
  'telefono_usuario': { module: 'identity', mandate: 'LE' },
  'direccion': { module: 'identity', mandate: 'LE' },
  'responsable_empresa': { module: 'identity', mandate: 'LE' },
  'personal': { module: 'identity', mandate: 'LE' },
  'telefono_personal': { module: 'identity', mandate: 'LE' },
  'administrador': { module: 'identity', mandate: 'LE' },
  'interno.consentimiento': { module: 'identity', mandate: 'LE' },
  // catalogo
  'empresa': { module: 'catalog', mandate: 'LE' },
  'zona_empresa': { module: 'catalog', mandate: 'LE' },
  'categoria_servicio': { module: 'catalog', mandate: 'LE' },
  'servicio_adicional': { module: 'catalog', mandate: 'LE' },
  'servicio_empresa': { module: 'catalog', mandate: 'LE' },
  'empresa_servicio_adicional': { module: 'catalog', mandate: 'LE' },
  'cupo': { module: 'catalog', mandate: 'LE' },
  'personal_categoria': { module: 'catalog', mandate: 'LE' },
  // BACKEND-3 G2 (M-022): catálogo global de sectores.
  'sector': { module: 'catalog', mandate: 'LE' },
  'horario_personal': { module: 'catalog', mandate: 'LE' },
  // reservas
  'reserva': { module: 'bookings', mandate: 'LE' },
  'reserva_servicio_adicional': { module: 'bookings', mandate: 'LE' },
  'evidencia_reserva': { module: 'bookings', mandate: 'LE' },
  'interno.idempotencia': { module: 'bookings', mandate: 'LE' },
  // pagos
  'pago': { module: 'payments', mandate: 'LE' },
  'metodo_pago': { module: 'payments', mandate: 'LE' },
  'interno.intento_pago': { module: 'payments', mandate: 'LE' },
  'interno.pasarela_simulada': { module: 'payments', mandate: 'LE' },
  // BACKEND-3 G8 (M-023): cargos y abonos a empresas.
  'ajuste_financiero': { module: 'payments', mandate: 'LE' },
  // seguimiento
  'seguimiento': { module: 'tracking', mandate: 'LE' },
  // resenas
  'resena': { module: 'reviews', mandate: 'LE' },
  'resena_etiqueta': { module: 'reviews', mandate: 'LE' },
  // soporte
  'incidencia': { module: 'support', mandate: 'LE' },
  'ticket_soporte': { module: 'support', mandate: 'LE' },
  'mensaje_ticket': { module: 'support', mandate: 'LE' },
  // notificaciones
  'notificacion': { module: 'notifications', mandate: 'LE' },
  'preferencia_notificacion': { module: 'notifications', mandate: 'LE' },
  // administracion
  'verificacion_empresa': { module: 'administration', mandate: 'LE' },
  'documento_verificacion_empresa': { module: 'administration', mandate: 'LE' },
  'verificacion_personal': { module: 'administration', mandate: 'LE' },
  'documento_verificacion_personal': { module: 'administration', mandate: 'LE' },
  // auditoria
  'bitacora_auditoria': { module: 'audit', mandate: 'I' },
  'interno.outbox': { module: 'audit', mandate: 'LE' },
  'interno.parametro': { module: 'administration', mandate: 'LE' },
  'interno.dispositivo': { module: 'notifications', mandate: 'LE' },
};
