import { z } from 'zod';
import { dateRange } from '../admin/list-filters.js';

/** Métricas, pagos y reseñas de la empresa (CP4.5). */
const iso = z.string().describe('Fecha ISO 8601');
const dateTime = z.iso.datetime({ offset: true, error: 'Fecha ISO 8601 con zona horaria' }).transform((s) => new Date(s));
const page = {
  pagina: z.coerce.number().int().min(1).max(10_000).optional(),
  limite: z.coerce.number().int().min(1).max(50).optional(),
};

export const metricsQuerySchema = z
  .strictObject({
    desde: dateTime.optional(), hasta: dateTime.optional(),
    formato: z.enum(['json', 'csv']).optional().describe('csv descarga las mismas métricas como archivo'),
  })
  .meta({ id: 'ConsultaMetricas' });

export const metricsSchema = z
  .object({
    desde: iso, hasta: iso, toleranciaPuntualidadMinutos: z.number().int(),
    serviciosPorCategoria: z.array(z.object({ idCategoria: z.uuid(), nombre: z.string(), completados: z.number().int() })),
    ingresosBrutosCentavos: z.number().int().describe('Cobrado menos reembolsado'),
    ingresosNetosCentavos: z.number().int(), comisionCentavos: z.number().int(), reembolsadoCentavos: z.number().int(),
    reservasPagadas: z.number().int(), ticketPromedioCentavos: z.number().int(),
    tendenciaCalificacion: z.array(z.object({ semana: z.string(), promedio: z.number(), resenas: z.number().int() })),
    puntualidad: z.object({ medidas: z.number().int(), aTiempo: z.number().int(), tasa: z.number().nullable() }),
    recompra: z.object({ hogares: z.number().int(), hogaresQueRepiten: z.number().int(), tasa: z.number().nullable() }),
  })
  .meta({ id: 'MetricasEmpresa' });

export const companyPaymentsQuerySchema = z
  .strictObject({
    estadoLiquidacion: z.enum(['por_liquidar', 'liquidada']).optional(),
    q: z.string().trim().min(2).max(100).optional(),
    desde: dateRange.desde, hasta: dateRange.hasta,
    ...page,
  })
  .meta({ id: 'ConsultaPagosEmpresa' });

export const companyPaymentsPageSchema = z
  .object({
    elementos: z.array(z.object({
      idPago: z.uuid(), idReserva: z.uuid(), codigoReserva: z.string(), fechaReserva: iso, estado: z.string(),
      montoCobradoCentavos: z.number().int(), comisionCentavos: z.number().int(), netoCentavos: z.number().int(), reembolsadoCentavos: z.number().int(),
      estadoLiquidacion: z.enum(['por_liquidar', 'liquidada']), fechaLiquidacion: iso.nullable(), fechaTransaccion: iso.nullable(),
    })),
    resumen: z.object({ netoPorLiquidarCentavos: z.number().int() }),
    pagina: z.number().int(), limite: z.number().int(), total: z.number().int(),
  })
  .meta({ id: 'PaginaPagosEmpresa' });

/** B5.1 (M-017): el motivo del reporte es opcional para no romper a los portales que aún no lo envían. */
export const reportReviewBodySchema = z.strictObject({ motivo: z.string().trim().min(3).max(500).optional() }).meta({ id: 'ReportarResena' });

const ratingValue = z.coerce.number().int().min(1).max(5);
const ratings = z.preprocess((v) => {
  if (v === undefined) return undefined;
  const arr = Array.isArray(v) ? v : [v];
  return [...new Set(arr.map((x) => Number(x)))];
}, z.array(ratingValue).max(5));

export const companyReviewsQuerySchema = z
  .strictObject({
    calificacion: ratings.optional(),
    orden: z.enum(['fecha', 'calificacion']).optional(),
    direccion: z.enum(['asc', 'desc']).optional(),
    ...page,
  })
  .meta({ id: 'ConsultaResenasEmpresa' });

export const companyReviewsPageSchema = z
  .object({
    elementos: z.array(z.object({
      idResena: z.uuid(), idReserva: z.uuid(), codigoReserva: z.string(), calificacion: z.number().int(), comentario: z.string().nullable(),
      etiquetas: z.array(z.string()), estadoModeracion: z.enum(['visible', 'reportada', 'oculta']), fecha: iso,
    })),
    resumen: z.object({
      promedio: z.number(),
      total: z.number().int(),
      porEstrellas: z.object({
        '1': z.number().int(), '2': z.number().int(), '3': z.number().int(), '4': z.number().int(), '5': z.number().int(),
      }),
    }),
    pagina: z.number().int(), limite: z.number().int(), total: z.number().int(),
  })
  .meta({ id: 'PaginaResenasEmpresa' });
