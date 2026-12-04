import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Clientes de Supabase Realtime autenticados como un actor (CP7.3): la misma llave pública y el mismo token que usan
 * las apps, para probar las políticas del canal `reserva:<id>` (M-003) tal como las ve un cliente real.
 */
export interface RealtimeConfig {
  supabaseUrl: string;
  anonKey: string;
}

export type JoinStatus = 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED';

export interface Joined {
  status: JoinStatus;
  error: string | null;
  channel: RealtimeChannel;
  /** Mensajes de broadcast recibidos (evento y carga). */
  received: { event: string; payload: Record<string, unknown> }[];
}

export class RealtimeActor {
  private readonly client: SupabaseClient;

  constructor(config: RealtimeConfig, accessToken: string | null) {
    this.client = createClient(config.supabaseUrl, config.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    if (accessToken) void this.client.realtime.setAuth(accessToken);
  }

  /** Se une a `topic` (privado por defecto) y espera el resultado de la suscripción. */
  async join(topic: string, options: { private?: boolean; timeoutMs?: number } = {}): Promise<Joined> {
    const received: Joined['received'] = [];
    const channel = this.client.channel(topic, { config: { private: options.private ?? true, broadcast: { self: false, ack: true } } });
    channel.on('broadcast', { event: '*' }, (m: { event: string; payload: Record<string, unknown> }) => { received.push({ event: m.event, payload: m.payload }); });
    const result = await new Promise<{ status: JoinStatus; error: string | null }>((resolve) => {
      const timer = setTimeout(() => resolve({ status: 'TIMED_OUT', error: null }), options.timeoutMs ?? 10_000);
      channel.subscribe((status, err) => {
        if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          clearTimeout(timer);
          resolve({ status, error: err ? String(err.message ?? err) : null });
        }
      });
    });
    return { ...result, channel, received };
  }

  async close(): Promise<void> {
    await this.client.removeAllChannels();
  }
}

/** Espera hasta `ms` a que se cumpla `check`. */
export async function waitFor(check: () => boolean, ms = 5_000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (check()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return check();
}
