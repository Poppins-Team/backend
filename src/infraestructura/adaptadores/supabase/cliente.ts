import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface OpcionesClienteSupabase {
  url: string;
  /** Llave service_role (D-6). Solo vive en infraestructura; nunca se registra ni se devuelve. */
  llaveServiceRole: string;
  /** Tiempo máximo por llamada HTTP. Al vencer, la operación falla cerrada. */
  limiteMs?: number;
}

/** `fetch` con tiempo límite, combinado con la señal de cancelación que traiga la llamada. */
export function fetchConLimite(limiteMs: number): typeof fetch {
  return (entrada, init) => {
    const senales = [AbortSignal.timeout(limiteMs), ...(init?.signal ? [init.signal] : [])];
    return fetch(entrada, { ...init, signal: AbortSignal.any(senales) });
  };
}

/** Cliente de administración: sin sesión persistida ni renovación automática (es un servidor). */
export function crearClienteServicio(opciones: OpcionesClienteSupabase): SupabaseClient {
  return createClient(opciones.url, opciones.llaveServiceRole, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch: fetchConLimite(opciones.limiteMs ?? 5000) },
  });
}
