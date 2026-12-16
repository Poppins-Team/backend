import { z } from 'zod';

/** Reportes, catálogo y bitácora (CP6.5). */
const iso = z.string().describe('Fecha ISO 8601');
const page = {
  pagina: z.coerce.number().int().min(1).max(10_000).optional(),
  limite: z.coerce.number().int().min(1).max(50).optional(),
};

export const reportQuerySchema = z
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

export const reportSchema = z
  .object({
    tipo: z.enum(['ingresos', 'reservas', 'calificaciones', 'empresas']), desde: iso, hasta: iso,
    porCategoria: z.array(incomeRow).optional().describe('ingresos'),
    porMetodoPago: z.array(incomeRow).optional().describe('ingresos'),
    totales: incomeRow.omit({ clave: true }).optional().describe('ingresos'),
    ajustes: z.object({
      cargos: z.object({ cantidad: z.number().int(), montoCentavos: z.number().int() }),
      abonos: z.object({ cantidad: z.number().int(), montoCentavos: z.number().int() }),
    }).optional().describe('ingresos (BACKEND-3 G8): cargos y abonos sin anular creados en el rango, aparte; no entran en totales'),
    filas: z.array(countRow).optional().describe('reservas (por estado) y empresas (por estado)'),
    tendencia: z.array(z.object({ mes: z.string(), resenas: z.number().int(), promedio: z.number() })).optional().describe('calificaciones'),
  })
  .meta({ id: 'Reporte' });

const name = z.string().trim().min(1).max(100);
export const newCategorySchema = z
  .strictObject({
    nombre: name,
    codigo: z.string().trim().regex(/^[a-z0-9_]{2,40}$/, 'Use de 2 a 40 caracteres: minúsculas, dígitos y guion bajo')
      .describe('Identificador estable de la categoría; no se puede cambiar después'),
    activa: z.boolean().optional(), orden: z.number().int().min(0).max(100_000).optional(), descripcion: z.string().trim().max(1000).nullable().optional(),
    precioReferencialCentavos: z.number().int().min(0).max(100_000_000).nullable().optional(),
    duracionReferencialMinutos: z.number().int().min(1).max(24 * 60).nullable().optional(),
  })
  .meta({ id: 'NuevaCategoria' });
export const categoryChangeSchema = newCategorySchema.omit({ codigo: true }).partial()
  .refine((b) => Object.keys(b).length > 0, { message: 'Indique al menos un campo' })
  .meta({ id: 'CambioCategoria' });

export const adminCategorySchema = z
  .object({
    idCategoria: z.uuid(), nombre: z.string(), descripcion: z.string().nullable(), precioReferencialCentavos: z.number().int().nullable(),
    duracionReferencialMinutos: z.number().int().nullable(), fechaCreacion: iso,
    codigo: z.string().optional(), activa: z.boolean().optional(), orden: z.number().int().optional(),
  })
  .meta({ id: 'CategoriaAdmin' });
export const adminCategoriesListSchema = z.array(adminCategorySchema).meta({ id: 'ListaCategoriasAdmin' });

export const addonSchema = z.strictObject({ nombre: name }).meta({ id: 'Adicional' });
export const adminAddonSchema = z.object({ idServicioAdicional: z.uuid(), nombre: z.string() }).meta({ id: 'AdicionalAdmin' });
export const adminAddonsListSchema = z.array(adminAddonSchema).meta({ id: 'ListaAdicionalesAdmin' });

export const auditLogQuerySchema = z
  .strictObject({
    desde: z.coerce.date().optional(), hasta: z.coerce.date().optional(), idAdministrador: z.uuid().optional(),
    accion: z.string().trim().min(1).max(100).optional(),
    entidad: z.string().trim().min(1).max(100).optional().describe('La entidad afectada, por ejemplo categoria_servicio'),
    idEntidad: z.uuid().optional().describe('El registro afectado: con `entidad`, su historial'),
    orden: z.enum(['fechaCreacion']).optional(), direccion: z.enum(['asc', 'desc']).optional(), ...page,
  })
  .meta({ id: 'ConsultaBitacora' });

export const auditLogPageSchema = z
  .object({
    elementos: z.array(z.object({
      idBitacora: z.uuid(), idAdministrador: z.uuid(), administrador: z.string(), accion: z.string(), entidad: z.string(),
      idEntidad: z.uuid().nullable(), etiqueta: z.string().nullable(), fecha: iso,
      valorAnterior: z.string().nullable().describe('Valor de configuración antes del cambio (nulo si la acción no cambia un valor)'),
      valorNuevo: z.string().nullable().describe('Valor de configuración después del cambio'),
      motivo: z.string().nullable().optional().describe('BACKEND-3: el motivo que escribió el administrador (nulo en las acciones que no lo piden)'),
    })),
    pagina: z.number().int(), limite: z.number().int(), total: z.number().int(),
  })
  .meta({ id: 'PaginaBitacora' });
