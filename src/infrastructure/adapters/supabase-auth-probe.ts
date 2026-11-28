import type { ComponentProbe } from '../../domain/health/ports.js';

/**
 * Comprueba que Supabase Auth responde (`GET /auth/v1/health` con la llave pública). No envía la llave service_role.
 */
export class SupabaseAuthProbe implements ComponentProbe {
  readonly name = 'auth';

  constructor(
    private readonly urlSupabase: string,
    private readonly anonKey: string,
    private readonly timeoutMs = 2000,
  ) {}

  async check(): Promise<boolean> {
    const response = await fetch(`${this.urlSupabase}/auth/v1/health`, {
      headers: { apikey: this.anonKey },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return response.ok;
  }
}
