import { z } from 'zod';
import { addressSchema, phoneSchema } from '../household/household.schema.js';
import { dateRange, pagination, searchText, sortDirection } from './list-filters.js';

/** Cuentas y administradores (CP6.2). Ningún esquema permite el nivel superadmin (§6.2). */
const iso = z.string().describe('Fecha ISO 8601');
const roles = z.enum(['hogar', 'responsable', 'personal', 'administrador']);
const states = z.enum(['activa', 'suspendida', 'invitada']);
const levels = z.enum(['superadmin', 'operaciones', 'soporte', 'finanzas']);
const assignableLevels = z.enum(['operaciones', 'soporte', 'finanzas']).describe('Nunca superadmin: ese nivel solo lo da scripts/create-superadmin');
const email = z.email().max(254);
const password = z.string().min(8).max(72);
const name = z.string().trim().min(1).max(100);

export const accountsQuerySchema = z
  .strictObject({
    rol: roles.optional(), estado: states.optional(), q: searchText.optional().describe('Nombre o correo (texto literal)'),
    idEmpresa: z.uuid().optional().describe('Responsables y personal de esa empresa'), nivel: levels.optional().describe('Solo administradores'),
    ...dateRange, orden: z.enum(['fechaCreacion', 'nombre']).optional(), direccion: sortDirection.optional(), ...pagination,
  })
  .meta({ id: 'ConsultaCuentas' });

export const accountCredentialsSchema = z
  .strictObject({ correo: email.optional(), contrasena: password.optional() })
  .meta({ id: 'CredencialesCuenta' });

export const newAdminSchema = z
  .strictObject({ nombres: name, apellidos: name, correo: email, contrasena: password, nivel: assignableLevels, versionPolitica: z.string().trim().min(1).max(50) })
  .meta({ id: 'NuevoAdministrador' });

const forceDescription = 'Solo para personal con reservas confirmadas, en camino o en ejecución: suspende de todos modos, deja las confirmadas marcadas para revisión y avisa al responsable (DEC-05)';
export const suspendAccountSchema = z
  .strictObject({ forzar: z.boolean().optional().describe(forceDescription) })
  .meta({ id: 'SuspenderCuenta' });
export const removeAccountQuerySchema = z
  .strictObject({ forzar: z.enum(['true', 'false']).optional().describe(forceDescription) })
  .meta({ id: 'ConsultaEliminarCuenta' });

export const adminLevelSchema = z.strictObject({ nivel: assignableLevels }).meta({ id: 'NivelAdministrador' });

const summary = {
  rol: roles, id: z.uuid(), nombres: z.string(), apellidos: z.string(), correo: z.string(),
  estado: states.nullable().describe('null para administradores (su suspensión vive en Auth)'), nivel: levels.nullable(),
  idEmpresa: z.uuid().nullable(), empresa: z.string().nullable(), fechaCreacion: iso,
};

export const accountsPageSchema = z
  .object({ elementos: z.array(z.object(summary)), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaCuentas' });

export const accountSchema = z
  .object({
    ...summary,
    telefono: z.string().nullable(),
    totalReservas: z.number().int(),
    tickets: z.array(z.object({
      idTicket: z.uuid(), codigo: z.string(), tipo: z.string().describe('cobro_incorrecto = disputa de cobro'), prioridad: z.string(), estado: z.string(),
      idReserva: z.uuid().nullable(), fechaCreacion: iso,
    })),
    incidencias: z.array(z.object({ idIncidencia: z.uuid(), idReserva: z.uuid(), tipo: z.string(), estado: z.string(), fechaCreacion: iso })),
    direcciones: z.array(addressSchema).optional().describe('Solo hogar (BACKEND-3 G3.6)'),
    telefonos: z.array(phoneSchema).optional().describe('Solo hogar (BACKEND-3 G3.6)'),
  })
  .meta({ id: 'Cuenta' });

export const accountDeletionResultSchema = z
  .object({ resultado: z.enum(['eliminado', 'anonimizado']) })
  .meta({ id: 'ResultadoEliminacionCuenta' });
