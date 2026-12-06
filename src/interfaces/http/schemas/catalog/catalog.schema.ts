import { z } from 'zod';

/**
 * Catálogo y comparación (CP3.1). Los parámetros de consulta son estrictos: uno no previsto, un uuid mal formado o
 * un orden fuera de la lista blanca → 400 (S6, RS-08, RS-09, D-37). Montos en centavos (D-18).
 */
const page = z.coerce.number().int().min(1).max(10_000).optional();
const limit = z.coerce.number().int().min(1).max(50).optional();

export const comparisonQuerySchema = z
  .strictObject({
    categoria: z.uuid(),
    id_direccion: z.uuid(),
    fecha_desde: z.coerce.date().optional(),
    fecha_hasta: z.coerce.date().optional(),
    precio_max: z.coerce.number().int().min(0).max(100_000_000).optional(),
    calificacion_min: z.coerce.number().min(0).max(5).optional(),
    solo_disponibles: z.enum(['true', 'false']).optional(),
    orden: z.enum(['recomendado', 'precio', 'calificacion']).optional(),
    pagina: page,
    limite: limit,
  })
  .meta({ id: 'ConsultaComparacion' });

export const profileQuerySchema = z.strictObject({ pagina: page, limite: limit }).meta({ id: 'ConsultaFicha' });

export const slotsQuerySchema = z
  .strictObject({ categoria: z.uuid(), desde: z.coerce.date().optional(), hasta: z.coerce.date().optional() })
  .meta({ id: 'ConsultaCupos' });

const iso = z.string().describe('Fecha ISO 8601');

export const categoriesSchema = z
  .object({
    elementos: z.array(z.object({
      idCategoria: z.uuid(), nombre: z.string(), descripcion: z.string().nullable(), codigo: z.string().optional(),
      precioReferencialCentavos: z.number().int().nullable().optional(), duracionReferencialMinutos: z.number().int().nullable().optional(),
    })),
  })
  .meta({ id: 'Categorias' });

export const addonServicesSchema = z
  .object({ elementos: z.array(z.object({ idServicioAdicional: z.uuid(), nombre: z.string() })) })
  .meta({ id: 'ServiciosAdicionales' });

const companyCard = z.object({
  idEmpresa: z.uuid(), nombreComercial: z.string(), descripcion: z.string().nullable(), logoUrl: z.string().nullable(),
  precioCentavos: z.number().int(), duracionMinutos: z.number().int(), calificacion: z.number(), totalResenas: z.number().int(),
  tieneCupos: z.boolean(), proximoCupo: iso.nullable(),
}).meta({ id: 'TarjetaEmpresa' });

export const companiesPageSchema = z
  .object({ elementos: z.array(companyCard), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaEmpresas' });

export const featuredCompaniesSchema = z
  .object({
    elementos: z.array(z.object({
      idEmpresa: z.uuid(), nombreComercial: z.string(), descripcion: z.string().nullable(), logoUrl: z.string().nullable(),
      calificacion: z.number(), totalResenas: z.number().int(), precioDesdeCentavos: z.number().int().describe('El precio más bajo entre sus servicios'),
    }).meta({ id: 'EmpresaDestacada' })).describe('Hasta 6, por calificación y total de reseñas'),
  })
  .meta({ id: 'EmpresasDestacadas' });

export const companyDetailSchema = z
  .object({
    idEmpresa: z.uuid(), nombreComercial: z.string(), descripcion: z.string().nullable(), logoUrl: z.string().nullable(),
    calificacion: z.number(), totalResenas: z.number().int(),
    servicios: z.array(z.object({ idCategoria: z.uuid(), categoria: z.string(), descripcion: z.string().nullable().optional(), precioCentavos: z.number().int(), duracionMinutos: z.number().int() })),
    adicionales: z.array(z.object({ idServicioAdicional: z.uuid(), nombre: z.string(), precioCentavos: z.number().int() })),
    zonas: z.array(z.object({ zona: z.string(), provincia: z.string() })),
    distribucionCalificaciones: z.object({ 1: z.number().int(), 2: z.number().int(), 3: z.number().int(), 4: z.number().int(), 5: z.number().int() }),
    resenas: z.object({
      elementos: z.array(z.object({ idResena: z.uuid(), calificacion: z.number().int(), comentario: z.string().nullable(), etiquetas: z.array(z.string()), fecha: iso })),
      pagina: z.number().int(), limite: z.number().int(), total: z.number().int(),
    }),
  })
  .meta({ id: 'FichaEmpresa' });

export const slotsSchema = z
  .object({ elementos: z.array(z.object({ idCupo: z.uuid(), inicio: iso, fin: iso, capacidadLibre: z.number().int() })) })
  .meta({ id: 'Cupos' });
