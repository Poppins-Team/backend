import type { Mandato } from '../compartido/mandato.js';

export const MODULOS = ['identidad', 'catalogo', 'reservas', 'pagos', 'seguimiento', 'resenas', 'soporte',
  'operacion_empresa', 'administracion', 'notificaciones', 'reportes', 'auditoria'] as const;
export type Modulo = (typeof MODULOS)[number];

export interface DuenoTabla { modulo: Modulo; mandato: Mandato; }

/** Anexo B. Clave: nombre de tabla sin esquema para `public`; con prefijo `interno.` para el esquema interno. */
export const DUENOS_TABLAS: Readonly<Record<string, DuenoTabla>> = {
  // identidad
  'usuario': { modulo: 'identidad', mandato: 'LE' },
  'telefono_usuario': { modulo: 'identidad', mandato: 'LE' },
  'direccion': { modulo: 'identidad', mandato: 'LE' },
  'responsable_empresa': { modulo: 'identidad', mandato: 'LE' },
  'personal': { modulo: 'identidad', mandato: 'LE' },
  'telefono_personal': { modulo: 'identidad', mandato: 'LE' },
  'administrador': { modulo: 'identidad', mandato: 'LE' },
  'interno.consentimiento': { modulo: 'identidad', mandato: 'LE' },
  // catalogo
  'empresa': { modulo: 'catalogo', mandato: 'LE' },
  'zona_empresa': { modulo: 'catalogo', mandato: 'LE' },
  'categoria_servicio': { modulo: 'catalogo', mandato: 'LE' },
  'servicio_adicional': { modulo: 'catalogo', mandato: 'LE' },
  'servicio_empresa': { modulo: 'catalogo', mandato: 'LE' },
  'empresa_servicio_adicional': { modulo: 'catalogo', mandato: 'LE' },
  'cupo': { modulo: 'catalogo', mandato: 'LE' },
  'personal_categoria': { modulo: 'catalogo', mandato: 'LE' },
  'horario_personal': { modulo: 'catalogo', mandato: 'LE' },
  // reservas
  'reserva': { modulo: 'reservas', mandato: 'LE' },
  'reserva_servicio_adicional': { modulo: 'reservas', mandato: 'LE' },
  'evidencia_reserva': { modulo: 'reservas', mandato: 'LE' },
  'interno.idempotencia': { modulo: 'reservas', mandato: 'LE' },
  // pagos
  'pago': { modulo: 'pagos', mandato: 'LE' },
  'metodo_pago': { modulo: 'pagos', mandato: 'LE' },
  'interno.intento_pago': { modulo: 'pagos', mandato: 'LE' },
  // seguimiento
  'seguimiento': { modulo: 'seguimiento', mandato: 'LE' },
  // resenas
  'resena': { modulo: 'resenas', mandato: 'LE' },
  'resena_etiqueta': { modulo: 'resenas', mandato: 'LE' },
  // soporte
  'incidencia': { modulo: 'soporte', mandato: 'LE' },
  'ticket_soporte': { modulo: 'soporte', mandato: 'LE' },
  'mensaje_ticket': { modulo: 'soporte', mandato: 'LE' },
  // notificaciones
  'notificacion': { modulo: 'notificaciones', mandato: 'LE' },
  'preferencia_notificacion': { modulo: 'notificaciones', mandato: 'LE' },
  // administracion
  'verificacion_empresa': { modulo: 'administracion', mandato: 'LE' },
  'documento_verificacion_empresa': { modulo: 'administracion', mandato: 'LE' },
  'verificacion_personal': { modulo: 'administracion', mandato: 'LE' },
  'documento_verificacion_personal': { modulo: 'administracion', mandato: 'LE' },
  // auditoria
  'bitacora_auditoria': { modulo: 'auditoria', mandato: 'I' },
  'interno.outbox': { modulo: 'auditoria', mandato: 'LE' },
};
