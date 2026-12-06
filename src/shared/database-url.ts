/** Una base en este mismo equipo (la base local de pruebas con Supabase CLI) no usa TLS: no sale de la máquina. */
export function isLoopbackDatabaseUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}
