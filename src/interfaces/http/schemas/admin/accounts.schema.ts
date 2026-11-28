import { z } from 'zod';

/** Cuentas y administradores (CP6.2). Ningún esquema permite el nivel superadmin (§6.2). */
const iso = z.string().describe('Fecha ISO 8601');
const roles = z.enum(['hogar', 'responsable', 'personal', 'administrador']);
const states = z.enum(['activa', 'suspendida', 'invitada']);
const levels = z.enum(['superadmin', 'operaciones', 'soporte', 'finanzas']);
const assignableLevels = z.enum(['operaciones', 'soporte', 'finanzas']).describe('Nunca superadmin: ese nivel solo lo da scripts/create-superadmin');
const email = z.email().max(254);
const password = z.string().min(8).max(72);
const name = z.string().trim().min(1).max(100);

export const esquemaConsultaCuentas = z
  .strictObject({
    rol: roles.optional(), estado: states.optional(), q: z.string().trim().min(1).max(100).optional().describe('Nombre o correo (texto literal)'),
    pagina: z.coerce.number().int().min(1).max(10_000).optional(),
    limite: z.coerce.number().int().min(1).max(50).optional(),
  })
  .meta({ id: 'ConsultaCuentas' });

export const esquemaCredencialesCuenta = z
  .strictObject({ correo: email.optional(), contrasena: password.optional() })
  .meta({ id: 'CredencialesCuenta' });

export const esquemaNuevoAdministrador = z
  .strictObject({ nombres: name, apellidos: name, correo: email, contrasena: password, nivel: assignableLevels, versionPolitica: z.string().trim().min(1).max(50) })
  .meta({ id: 'NuevoAdministrador' });

export const esquemaNivelAdministrador = z.strictObject({ nivel: assignableLevels }).meta({ id: 'NivelAdministrador' });

const summary = {
  rol: roles, id: z.uuid(), nombres: z.string(), apellidos: z.string(), correo: z.string(),
  estado: states.nullable().describe('null para administradores (su suspensión vive en Auth)'), nivel: levels.nullable(),
  idEmpresa: z.uuid().nullable(), empresa: z.string().nullable(), fechaCreacion: iso,
};

export const esquemaPaginaCuentas = z
  .object({ elementos: z.array(z.object(summary)), pagina: z.number().int(), limite: z.number().int(), total: z.number().int() })
  .meta({ id: 'PaginaCuentas' });

export const esquemaCuenta = z
  .object({
    ...summary,
    telefono: z.string().nullable(),
    totalReservas: z.number().int(),
    tickets: z.array(z.object({
      idTicket: z.uuid(), codigo: z.string(), tipo: z.string().describe('cobro_incorrecto = disputa de cobro'), prioridad: z.string(), estado: z.string(),
      idReserva: z.uuid().nullable(), fechaCreacion: iso,
    })),
    incidencias: z.array(z.object({ idIncidencia: z.uuid(), idReserva: z.uuid(), tipo: z.string(), estado: z.string(), fechaCreacion: iso })),
  })
  .meta({ id: 'Cuenta' });

export const esquemaResultadoEliminacionCuenta = z
  .object({ resultado: z.enum(['eliminado', 'anonimizado']) })
  .meta({ id: 'ResultadoEliminacionCuenta' });
