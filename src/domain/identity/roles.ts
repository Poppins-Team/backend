/** Roles del sistema (D-20, §6.1). Un correo equivale a una cuenta y a un rol. */
export const ROLES = ['hogar', 'responsable', 'personal', 'administrador'] as const;
export type Rol = (typeof ROLES)[number];

/** Niveles de administrador (D-20). `superadmin` llega con la migración M-002. */
export const NIVELES_ADMIN = ['superadmin', 'operaciones', 'soporte', 'finanzas'] as const;
export type NivelAdmin = (typeof NIVELES_ADMIN)[number];

/**
 * `app_metadata` de Supabase Auth (D-20): solo lo escribe el backend con la llave de administración; nunca se usa `user_metadata`.
 * `prueba` marca las cuentas creadas por una corrida de pruebas (§8.1).
 */
export interface MetadatosApp {
  rol?: Rol;
  id_perfil?: string;
  prueba?: string;
}
