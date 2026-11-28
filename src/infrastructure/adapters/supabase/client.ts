import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseClientOptions {
  url: string;
  /** Llave service_role (D-6). Solo vive en infraestructura; nunca se registra ni se devuelve. */
  serviceRoleKey: string;
  /** Tiempo máximo por llamada HTTP. Al vencer, la operación falla cerrada. */
  timeoutMs?: number;
}

/** `fetch` con tiempo límite, combinado con la señal de cancelación que traiga la llamada. */
export function fetchWithTimeout(timeoutMs: number): typeof fetch {
  return (input, init) => {
    const signals = [AbortSignal.timeout(timeoutMs), ...(init?.signal ? [init.signal] : [])];
    return fetch(input, { ...init, signal: AbortSignal.any(signals) });
  };
}

/** Cliente de administración: sin sesión persistida ni renovación automática (es un servidor). */
export function createServiceClient(options: SupabaseClientOptions): SupabaseClient {
  return createClient(options.url, options.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch: fetchWithTimeout(options.timeoutMs ?? 5000) },
  });
}
