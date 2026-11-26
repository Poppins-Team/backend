import { z } from 'zod';

/** Agenda y cupos (CP4.3). */
const iso = z.string().describe('Fecha ISO 8601');
const dateTime = z.iso.datetime({ offset: true, error: 'Fecha ISO 8601 con zona horaria' }).transform((s) => new Date(s));
const capacity = z.number().int().min(1).max(50);

export const esquemaNuevoCupo = z
  .strictObject({ inicio: dateTime, fin: dateTime, capacidad: capacity })
  .meta({ id: 'NuevoCupo' });

export const esquemaCambioCupo = z
  .strictObject({ inicio: dateTime.optional(), fin: dateTime.optional(), capacidad: capacity.optional() })
  .refine((b) => b.inicio !== undefined || b.fin !== undefined || b.capacidad !== undefined, { message: 'Indique algún cambio' })
  .meta({ id: 'CambioCupo' });

export const esquemaConsultaCuposEmpresa = z
  .strictObject({
    desde: dateTime.optional(), hasta: dateTime.optional(),
    pagina: z.coerce.number().int().min(1).max(10_000).optional(),
    limite: z.coerce.number().int().min(1).max(50).optional(),
  })
  .meta({ id: 'ConsultaCuposEmpresa' });

export const esquemaConsultaAgenda = z
  .strictObject({ desde: dateTime.optional(), hasta: dateTime.optional(), vista: z.enum(['dia', 'semana', 'mes']).optional() })
  .meta({ id: 'ConsultaAgenda' });

export const esquemaCupoEmpresa = z
  .object({
    idCupo: z.uuid(), inicio: iso, fin: iso, capacidad: z.number().int(), ocupados: z.number().int(), libres: z.number().int(),
    reservas: z.number().int().describe('Reservas que lo referencian: con alguna no se borra ni cambia de horario'),
  })
  .meta({ id: 'CupoEmpresa' });

export const esquemaPaginaCupos = z
  .object({ elementos: z.array(esquemaCupoEmpresa), pagina: z.number().int(), limite: z.number().int(), total: z.number().int(), desde: iso, hasta: iso })
  .meta({ id: 'PaginaCupos' });

const agendaBooking = z.object({
  idReserva: z.uuid(), codigo: z.string(), estado: z.enum(['confirmada', 'en_camino', 'en_ejecucion']), fechaHora: iso,
  categoria: z.string(), sector: z.string().describe('Solo el sector: la dirección completa está en el detalle de la reserva'),
  personal: z.object({ idPersonal: z.uuid(), nombres: z.string(), apellidos: z.string() }).nullable(),
});

export const esquemaAgenda = z
  .object({
    desde: iso, hasta: iso, vista: z.enum(['dia', 'semana', 'mes']),
    cupos: z.array(z.object({
      idCupo: z.uuid(), inicio: iso, fin: iso, capacidad: z.number().int(), ocupados: z.number().int(), libres: z.number().int(),
      reservas: z.array(agendaBooking),
    })),
    sinAsignar: z.array(agendaBooking).describe('Confirmadas sin personal asignado'),
  })
  .meta({ id: 'Agenda' });
