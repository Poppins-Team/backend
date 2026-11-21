import type { SondaComponente } from '../../dominio/salud/puertos.js';

/**
 * Comprueba que Supabase Auth responde (`GET /auth/v1/health` con la llave pública). No envía la llave service_role.
 */
export class SondaAuthSupabase implements SondaComponente {
  readonly nombre = 'auth';

  constructor(
    private readonly urlSupabase: string,
    private readonly llaveAnonima: string,
    private readonly limiteMs = 2000,
  ) {}

  async comprobar(): Promise<boolean> {
    const respuesta = await fetch(`${this.urlSupabase}/auth/v1/health`, {
      headers: { apikey: this.llaveAnonima },
      signal: AbortSignal.timeout(this.limiteMs),
    });
    return respuesta.ok;
  }
}
