import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { generate } from 'otplib';

/**
 * Sesiones reales de Supabase Auth para las pruebas (§8.1, CP1.5). El inicio de sesión va con la llave pública,
 * igual que en las apps (D-33). Para administradores, el segundo factor TOTP se enrola y verifica solo con
 * `otplib`, así la sesión queda en `aal2` (D-34) sin intervención manual.
 */

export interface SessionConfig {
  supabaseUrl: string;
  anonKey: string;
}

export interface Session {
  accessToken: string;
  aal: 'aal1' | 'aal2';
}

function publicClient(config: SessionConfig): SupabaseClient {
  return createClient(config.supabaseUrl, config.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function signInClient(config: SessionConfig, email: string, password: string): Promise<{ client: SupabaseClient; token: string }> {
  const client = publicClient(config);
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(`no se pudo iniciar sesión (${error?.code ?? 'sin sesión'})`);
  return { client, token: data.session.access_token };
}

/** Sesión `aal1` con correo y contraseña. */
export async function signIn(config: SessionConfig, email: string, password: string): Promise<Session> {
  // Sin signOut: cerraría la sesión en el servidor y el token dejaría de estar respaldado (RS-04).
  const { token } = await signInClient(config, email, password);
  return { accessToken: token, aal: 'aal1' };
}

/**
 * Sesión `aal2`: inicia sesión, enrola un factor TOTP nuevo, lo verifica con un código de `otplib` y devuelve el
 * token elevado. El factor se va con la credencial cuando la limpieza la borra.
 */
export async function signInWithTotp(config: SessionConfig, email: string, password: string): Promise<Session> {
  const { client } = await signInClient(config, email, password);
  const enrolled = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: `prueba-${Date.now()}` });
  if (enrolled.error || !enrolled.data) throw new Error(`no se pudo enrolar TOTP (${enrolled.error?.code ?? 'sin datos'})`);
  const code = await generate({ secret: enrolled.data.totp.secret });
  const verified = await client.auth.mfa.challengeAndVerify({ factorId: enrolled.data.id, code });
  if (verified.error || !verified.data) throw new Error(`no se pudo verificar TOTP (${verified.error?.code ?? 'sin datos'})`);
  return { accessToken: verified.data.access_token, aal: 'aal2' };
}
