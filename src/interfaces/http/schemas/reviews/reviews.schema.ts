import { z } from 'zod';

const tags = z.enum(['puntual', 'detallista', 'amable', 'eficiente']);

/** RF-07: calificación 1–5, comentario opcional y etiquetas del enum (sin repetir). */
export const newReviewSchema = z
  .strictObject({
    calificacion: z.number().int().min(1).max(5),
    comentario: z.string().trim().min(1).max(1000).optional(),
    etiquetas: z.array(tags).max(4).refine((a) => new Set(a).size === a.length, { message: 'Etiqueta repetida' }).default([]),
  })
  .meta({ id: 'NuevaResena' });

export const reviewsQuerySchema = z
  .strictObject({
    pagina: z.coerce.number().int().min(1).max(10_000).optional(),
    limite: z.coerce.number().int().min(1).max(50).optional(),
  })
  .meta({ id: 'ConsultaResenas' });

export const reviewSchema = z
  .object({
    idResena: z.uuid(),
    idReserva: z.uuid(),
    empresa: z.object({ idEmpresa: z.uuid(), nombreComercial: z.string() }),
    calificacion: z.number().int(),
    comentario: z.string().nullable(),
    etiquetas: z.array(tags),
    estadoModeracion: z.enum(['visible', 'reportada', 'oculta']),
    fecha: z.string().describe('Fecha ISO 8601'),
  })
  .meta({ id: 'Resena' });

export const companyReviewsPublicPageSchema = z
  .object({
    elementos: z.array(z.object({
      idResena: z.uuid(), calificacion: z.number().int(), comentario: z.string().nullable(), etiquetas: z.array(tags),
      estadoModeracion: z.enum(['visible', 'reportada']), fecha: z.string(),
    }).meta({ id: 'ResenaPublica' })),
    pagina: z.number().int(), limite: z.number().int(), total: z.number().int(),
  })
  .meta({ id: 'PaginaResenasPublicas' });

export const reviewsPageSchema = z
  .object({ elementos: z.array(reviewSchema), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaResenas' });
