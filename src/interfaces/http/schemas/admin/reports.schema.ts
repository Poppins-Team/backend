import { z } from 'zod';

/** Reportes, catálogo y bitácora (CP6.5). */
const iso = z.string().describe('Fecha ISO 8601');
const page = {
  pagina: z.coerce.number().int().min(1).max(10_000).optional(),
  limite: z.coerce.number().int().min(1).max(50).optional(),
};

export const esquemaConsultaReporte = z
  .strictObject({
    desde: z.coerce.date().optional(), hasta: z.coerce.date().optional(),
    formato: z.enum(['json', 'csv']).optional().describe('csv: text/csv con las celdas protegidas contra fórmulas'),
  })
  .meta({ id: 'ConsultaReporte' });

const incomeRow = z.object({
  clave: z.string(), pagos: z.number().int(), brutoCentavos: z.number().int(), reembolsadoCentavos: z.number().int(),
  comisionCentavos: z.number().int(), netoCentavos: z.number().int(),
});
const countRow = z.object({ clave: z.string(), cantidad: z.number().int() });

export const esquemaReporte = z
  .object({
    tipo: z.enum(['ingresos', 'reservas', 'calificaciones', 'empresas']), desde: iso, hasta: iso,
    porCategoria: z.array(incomeRow).optional().describe('ingresos'),
    porMetodoPago: z.array(incomeRow).optional().describe('ingresos'),
    totales: incomeRow.omit({ clave: true }).optional().describe('ingresos'),
    filas: z.array(countRow).optional().describe('reservas (por estado) y empresas (por estado)'),
    tendencia: z.array(z.object({ mes: z.string(), resenas: z.number().int(), promedio: z.number() })).optional().describe('calificaciones'),
  })
  .meta({ id: 'Reporte' });

const name = z.string().trim().min(1).max(100);
export const esquemaNuevaCategoria = z
  .strictObject({
    nombre: name, descripcion: z.string().trim().max(1000).nullable().optional(),
    precioReferencialCentavos: z.number().int().min(0).max(100_000_000).nullable().optional(),
    duracionReferencialMinutos: z.number().int().min(1).max(24 * 60).nullable().optional(),
  })
  .meta({ id: 'NuevaCategoria' });
export const esquemaCambioCategoria = esquemaNuevaCategoria.partial()
  .refine((b) => Object.keys(b).length > 0, { message: 'Indique al menos un campo' })
  .meta({ id: 'CambioCategoria' });

export const esquemaCategoriaAdmin = z
  .object({
    idCategoria: z.uuid(), nombre: z.string(), descripcion: z.string().nullable(), precioReferencialCentavos: z.number().int().nullable(),
    duracionReferencialMinutos: z.number().int().nullable(), fechaCreacion: iso,
  })
  .meta({ id: 'CategoriaAdmin' });
export const esquemaListaCategoriasAdmin = z.array(esquemaCategoriaAdmin).meta({ id: 'ListaCategoriasAdmin' });

export const esquemaAdicional = z.strictObject({ nombre: name }).meta({ id: 'Adicional' });
export const esquemaAdicionalAdmin = z.object({ idServicioAdicional: z.uuid(), nombre: z.string() }).meta({ id: 'AdicionalAdmin' });
export const esquemaListaAdicionalesAdmin = z.array(esquemaAdicionalAdmin).meta({ id: 'ListaAdicionalesAdmin' });

export const esquemaConsultaBitacora = z
  .strictObject({
    desde: z.coerce.date().optional(), hasta: z.coerce.date().optional(), idAdministrador: z.uuid().optional(),
    accion: z.string().trim().min(1).max(100).optional(), ...page,
  })
  .meta({ id: 'ConsultaBitacora' });

export const esquemaPaginaBitacora = z
  .object({
    elementos: z.array(z.object({
      idBitacora: z.uuid(), idAdministrador: z.uuid(), administrador: z.string(), accion: z.string(), entidad: z.string(),
      idEntidad: z.uuid().nullable(), fecha: iso,
    })),
    pagina: z.number().int(), limite: z.number().int(), total: z.number().int(),
  })
  .meta({ id: 'PaginaBitacora' });
