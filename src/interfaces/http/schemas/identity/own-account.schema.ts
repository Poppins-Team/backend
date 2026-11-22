import { z } from 'zod';

/** `PATCH /yo/credenciales`: correo y/o contraseña nuevos. Ningún otro campo (RS-08). */
export const esquemaCredencialesPropias = z
  .strictObject({
    correo: z.email('Correo inválido').max(254).optional(),
    contrasena: z.string().min(8, 'Mínimo 8 caracteres').max(72, 'Máximo 72 caracteres').optional(),
  })
  .refine((b) => b.correo !== undefined || b.contrasena !== undefined, { message: 'Indique el correo o la contraseña nuevos' })
  .meta({ id: 'CredencialesPropias' });

/** `POST /yo/cerrar-sesiones`: `global` cierra todas (también esta); `otras`, todas menos esta (RS-03). */
export const esquemaCerrarSesiones = z
  .strictObject({ alcance: z.enum(['global', 'otras']) })
  .meta({ id: 'CerrarSesiones' });
