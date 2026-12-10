import { z } from 'zod';
import { adminReasonSchema } from './admin-reason.schema.js';
import { booleanFlag, pagination, searchText } from './list-filters.js';

/** Catálogo de sectores (BACKEND-3 G2, DEC-08). */
const name = z.string().trim().min(2).max(100);
const iso = z.string().describe('Fecha ISO 8601');

export const publicSectorsQuerySchema = z
  .strictObject({
    provincia: name.optional().describe('Solo los de esta provincia (sin importar mayúsculas)'),
    q: searchText.optional().describe('Parte del nombre, sin importar mayúsculas, acentos ni el prefijo (Ensanche, Urbanización…)'),
  })
  .meta({ id: 'ConsultaSectores' });

export const publicSectorsSchema = z
  .object({ elementos: z.array(z.object({ idSector: z.uuid(), nombre: z.string(), provincia: z.string() })) })
  .meta({ id: 'Sectores' });

export const adminSectorsQuerySchema = z
  .strictObject({
    provincia: name.optional(), q: searchText.optional(),
    activo: booleanFlag.optional().describe('true: solo activos; false: solo desactivados; sin valor: todos'), ...pagination,
  })
  .meta({ id: 'ConsultaSectoresAdmin' });

export const sectorSchema = z
  .object({ idSector: z.uuid(), nombre: z.string(), provincia: z.string(), activo: z.boolean(), fechaCreacion: iso })
  .meta({ id: 'SectorAdmin' });

export const sectorsPageSchema = z
  .object({ elementos: z.array(sectorSchema), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaSectores' });

const sectorShape = { nombre: name, provincia: name };
const changeShape = { nombre: name.optional(), provincia: name.optional(), activo: z.boolean().optional().describe('false: deja de salir en la lista pública') };
const someChange = (b: { nombre?: string; provincia?: string; activo?: boolean }) => b.nombre !== undefined || b.provincia !== undefined || b.activo !== undefined;

/** Lo que valida el controlador (el middleware ya quitó `motivo`). */
export const newSectorSchema = z.strictObject(sectorShape);
export const sectorChangeSchema = z.strictObject(changeShape).refine(someChange, { message: 'Indique el nombre, la provincia o activo' });

/** Lo que documenta OpenAPI: el mismo cuerpo con `motivo`. */
export const newSectorBodySchema = z.strictObject({ ...sectorShape, motivo: adminReasonSchema }).meta({ id: 'NuevoSector' });
export const sectorChangeBodySchema = z.strictObject({ ...changeShape, motivo: adminReasonSchema })
  .refine(someChange, { message: 'Indique el nombre, la provincia o activo' }).meta({ id: 'CambioSector' });
