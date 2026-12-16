import type { TicketType } from './repositories/tickets.js';

/** Nombres legibles de los tipos de ticket, los mismos que muestra el portal (copiados del prototipo aprobado). */
export const TICKET_TYPE_LABELS: Record<TicketType, string> = {
  problema_servicio: 'Problema con el servicio',
  cobro_incorrecto: 'Cobro incorrecto',
  cancelacion: 'Cancelación',
  calidad: 'Calidad',
  otro: 'Otro',
  solicitud_categoria: 'Solicitud de categoría',
};

const plain = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Los tipos cuyo nombre legible contiene `text`, sin distinguir mayúsculas ni tildes. Texto vacío o sin coincidencias → []. */
export function ticketTypesMatching(text: string): TicketType[] {
  const needle = plain(text.trim());
  if (needle === '') return [];
  return (Object.keys(TICKET_TYPE_LABELS) as TicketType[]).filter((type) => plain(TICKET_TYPE_LABELS[type]).includes(needle));
}
