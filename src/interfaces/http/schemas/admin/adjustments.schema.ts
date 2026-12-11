import { z } from 'zod';
import { adminReasonSchema } from './admin-reason.schema.js';
import { booleanFlag } from './list-filters.js';

/**
 * BACKEND-3 G8 (`finance_adjustments`: superadmin y finanzas): cargos y abonos a una empresa. El `motivo` del
 * administrador es el motivo del ajuste. Los montos van en centavos.
 */
const iso = z.string().describe('Fecha ISO 8601');
const kinds = z.enum(['cargo', 'abono']).describe('cargo: descuenta del neto que se le paga a la empresa; abono: lo suma');
const settlementStates = z.enum(['por_liquidar', 'liquidada']);

const newAdjustmentShape = {
  idEmpresa: z.uuid(),
  idReserva: z.uuid().optional().describe('Opcional; debe ser una reserva de esa empresa'),
  tipo: kinds,
  montoCentavos: z.number().int().min(1).max(100_000_000),
};
export const newAdjustmentSchema = z.strictObject(newAdjustmentShape);
export const newAdjustmentBodySchema = z.strictObject({ ...newAdjustmentShape, motivo: adminReasonSchema }).meta({ id: 'NuevoAjuste' });

/** Anular solo lleva el motivo. */
export const voidAdjustmentSchema = z.strictObject({});

export const adjustmentsQuerySchema = z
  .strictObject({
    idEmpresa: z.uuid().optional(), idReserva: z.uuid().optional(), tipo: kinds.optional(), estadoLiquidacion: settlementStates.optional(),
    anulado: booleanFlag.optional(), desde: z.coerce.date().optional(), hasta: z.coerce.date().optional(),
    pagina: z.coerce.number().int().min(1).max(10_000).optional(),
    limite: z.coerce.number().int().min(1).max(50).optional(),
  })
  .meta({ id: 'ConsultaAjustes' });

const adjustmentShape = {
  idAjuste: z.uuid(), idEmpresa: z.uuid(), empresa: z.string(), idReserva: z.uuid().nullable(), codigoReserva: z.string().nullable(),
  tipo: kinds, montoCentavos: z.number().int(), motivo: z.string(), idAdministrador: z.uuid(), estadoLiquidacion: settlementStates,
  fechaLiquidacion: iso.nullable(), anulado: z.boolean(), fechaCreacion: iso,
};
export const adjustmentSchema = z.object(adjustmentShape).meta({ id: 'AjusteFinanciero' });

export const adjustmentsPageSchema = z
  .object({ elementos: z.array(adjustmentSchema), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaAjustes' });
