import { isLoopbackDatabaseUrl } from '../../src/shared/database-url.js';

/**
 * Salvaguarda de las pruebas de integración y de API (ORDEN-CC-BACKEND-2, B1.1, DEC-14): ninguna prueba automática
 * puede escribir en "Database", el único proyecto del producto. Compara `SUPABASE_URL` y `DATABASE_URL` con la
 * referencia del proyecto principal (`POPPINS_MAIN_PROJECT_REF`, o su nombre en español
 * `POPPINS_PROYECTO_PRINCIPAL_REF`), que vive en el entorno de cada equipo y nunca en el repositorio.
 *
 * Sin la variable no se puede comparar, así que solo se admite una base local (loopback): falla cerrada.
 */
export const MAIN_PROJECT_REF_VARIABLES = ['POPPINS_MAIN_PROJECT_REF', 'POPPINS_PROYECTO_PRINCIPAL_REF'] as const;

export class MainProjectGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MainProjectGuardError';
  }
}

export function mainProjectRef(env: Record<string, string | undefined>): string | undefined {
  for (const name of MAIN_PROJECT_REF_VARIABLES) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

/** Lanza `MainProjectGuardError` si las URLs apuntan al proyecto principal o no se puede descartar que lo hagan. */
export function assertNotMainProject(env: Record<string, string | undefined>): void {
  const ref = mainProjectRef(env);
  if (ref) {
    const needle = ref.toLowerCase();
    for (const [name, value] of [['SUPABASE_URL', env.SUPABASE_URL], ['DATABASE_URL', env.DATABASE_URL]] as const) {
      if (value && value.toLowerCase().includes(needle)) {
        throw new MainProjectGuardError(
          `Prueba abortada: ${name} apunta al proyecto principal "Database". Las pruebas de integración y de API corren `
          + 'solo en la base local (npm run test:base-local, .env.test.example).');
      }
    }
    return;
  }
  const local = [env.SUPABASE_URL, env.DATABASE_URL].every((u) => u !== undefined && isLoopbackDatabaseUrl(u));
  if (!local) {
    throw new MainProjectGuardError(
      `Prueba abortada: no se puede comprobar que el entorno no sea "Database". Defina ${MAIN_PROJECT_REF_VARIABLES[0]} `
      + '(la referencia del proyecto principal, solo en su entorno) o apunte SUPABASE_URL y DATABASE_URL a la base local.');
  }
}
