import { z } from 'zod';
import { adjustmentSchema } from './adjustments.schema.js';
import { sortDirection } from './list-filters.js';

/** Pagos, reembolsos, liquidaciones, conciliación y comisión (CP6.3). Los montos van en centavos. */
const iso = z.string().describe('Fecha ISO 8601');
const paymentStates = z.enum(['pendiente', 'aprobado', 'rechazado', 'reembolsado']);
const settlementStates = z.enum(['por_liquidar', 'liquidada']);
const page = {
  pagina: z.coerce.number().int().min(1).max(10_000).optional(),
  limite: z.coerce.number().int().min(1).max(50).optional(),
};

export const adminPaymentsQuerySchema = z
  .strictObject({
    estado: paymentStates.optional(), desde: z.coerce.date().optional(), hasta: z.coerce.date().optional(),
    idEmpresa: z.uuid().optional(), estadoLiquidacion: settlementStates.optional(),
    codigo: z.string().trim().min(3).max(50).optional().describe('Código de la reserva del pago (exacto, sin importar mayúsculas)'),
    orden: z.enum(['fechaTransaccion', 'monto']).optional(), direccion: sortDirection.optional(), ...page,
  })
  .meta({ id: 'ConsultaPagosAdmin' });

export const pageQuerySchema = z.strictObject({ ...page }).meta({ id: 'ConsultaPagina' });

export const reconciliationQuerySchema = z
  .strictObject({ fecha: z.iso.date().describe('Día (AAAA-MM-DD) en la zona del negocio') })
  .meta({ id: 'ConsultaConciliacion' });

export const refundSchema = z
  .strictObject({ montoCentavos: z.number().int().min(1).max(100_000_000), motivo: z.string().trim().min(3).max(500) })
  .meta({ id: 'Reembolso' });

export const settlementSchema = z
  .strictObject({
    idsPago: z.array(z.uuid()).min(1).max(100).optional().describe('Pagos a liquidar; con ellos, los ajustes pendientes de sus empresas'),
    idsEmpresa: z.array(z.uuid()).min(1).max(100).optional()
      .describe('BACKEND-3 G9: empresas cuyos ajustes pendientes se liquidan aunque no tengan pagos en esta liquidación'),
  })
  .refine((b) => b.idsPago !== undefined || b.idsEmpresa !== undefined, { message: 'Envíe idsPago, idsEmpresa o los dos', path: ['idsPago'] })
  .meta({ id: 'Liquidacion' });

export const commissionSchema = z
  .strictObject({ tasaComision: z.number().min(0).max(100).multipleOf(0.01).nullable().describe('Porcentaje; null vuelve a la comisión general') })
  .meta({ id: 'Comision' });

const summary = {
  idPago: z.uuid(), idReserva: z.uuid(), codigoReserva: z.string(), idEmpresa: z.uuid(), empresa: z.string(), estado: paymentStates,
  estadoLiquidacion: settlementStates, metodoPago: z.string(), montoCobradoCentavos: z.number().int(), comisionCentavos: z.number().int(),
  netoCentavos: z.number().int(), reembolsadoCentavos: z.number().int(), fechaTransaccion: iso.nullable(), fechaCreacion: iso,
};

const summaryTotals = {
  brutoCentavos: z.number().int(), comisionCentavos: z.number().int(), netoCentavos: z.number().int(), reembolsadoCentavos: z.number().int(), cantidad: z.number().int(),
};

export const adminPaymentsPageSchema = z
  .object({ elementos: z.array(z.object(summary)), pagina: z.number().int(), limite: z.number().int(), total: z.number().int(), resumen: z.object(summaryTotals) })
  .meta({ id: 'PaginaPagosAdmin' });

export const adminPaymentSchema = z
  .object({
    ...summary,
    referencia: z.string().nullable(), estadoReserva: z.string(), fechaLiquidacion: iso.nullable(),
    intentos: z.array(z.object({ referencia: z.string().nullable(), resultado: z.string(), motivo: z.string().nullable(), fecha: iso }))
      .describe('Sin tokens ni datos de tarjeta (RS-15)'),
  })
  .meta({ id: 'PagoAdmin' });

export const pendingRefundsPageSchema = z
  .object({
    elementos: z.array(z.object({
      idEvento: z.uuid(), idReserva: z.uuid(), codigoReserva: z.string(), idPago: z.uuid().nullable(), montoCentavos: z.number().int(),
      estadoEvento: z.string(), intentos: z.number().int(), ultimoError: z.string().nullable(), fechaCreacion: iso,
    })),
    pagina: z.number().int(), limite: z.number().int(), total: z.number().int(),
  })
  .meta({ id: 'PaginaReembolsosPendientes' });

export const settlementResultSchema = z
  .object({
    liquidados: z.number().int(),
    ajustes: z.array(adjustmentSchema).optional()
      .describe('BACKEND-3 G8: los ajustes pendientes (sin anular) de las empresas de esos pagos, liquidados con ellos'),
    empresas: z.array(z.object({
      idEmpresa: z.uuid(), pagos: z.number().int(), netoPagosCentavos: z.number().int(), cargosCentavos: z.number().int(),
      abonosCentavos: z.number().int(),
      totalCentavos: z.number().int().describe('Neto de los pagos − cargos + abonos. Puede ser negativo (los cargos superan lo que se le paga): '
        + 'se devuelve tal cual, la liquidación sigue y el saldo se cobra fuera del sistema'),
    })).optional().describe('BACKEND-3 G8: lo que se le paga a cada empresa en esta liquidación (el total puede ser negativo)'),
  })
  .meta({ id: 'ResultadoLiquidacion' });

export const reconciliationSchema = z
  .object({
    fecha: z.string(), revisados: z.number().int(), coincidencias: z.number().int(), truncado: z.boolean(),
    diferencias: z.array(z.object({
      idPago: z.uuid(), codigoReserva: z.string(), referencia: z.string().nullable(),
      tipo: z.enum(['desconocido_en_pasarela', 'estado_distinto', 'monto_distinto']),
      local: z.object({ estado: z.string(), montoCentavos: z.number().int() }),
      pasarela: z.object({ resultado: z.string(), montoCentavos: z.number().int().nullable() }).nullable(),
    })),
    ajustes: z.array(adjustmentSchema).optional()
      .describe('BACKEND-3 G8: los ajustes creados ese día, aparte; no pasan por la pasarela ni cuentan en revisados'),
  })
  .meta({ id: 'Conciliacion' });

export const companyCommissionSchema = z
  .object({ idEmpresa: z.uuid(), tasaComision: z.number().nullable() })
  .meta({ id: 'ComisionEmpresa' });

/** Sin más datos que el motivo: el middleware ya lo quitó del cuerpo (§3.1), el controlador rechaza cualquier otro campo. */
export const retryRefundSchema = z.strictObject({});

export const refundEnColaSchema = z
  .object({ estado: z.literal('en_cola') })
  .meta({ id: 'ReembolsoEnCola' });
