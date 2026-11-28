import type { Logger } from '../shared/log.js';
import type { Clock } from '../shared/clock.js';
import type { Config } from '../config/config.js';
import type { FileStorage } from '../domain/common/file-storage.js';
import type { AuthAdmin, TokenVerifier } from '../domain/identity/ports.js';
import type { EmailService, PushService } from '../domain/notifications/ports.js';
import type { RealtimePublisher, MapsService } from '../domain/tracking/ports.js';
import { SimulatedGateway } from '../infrastructure/adapters/simulated-gateway.js';
import { LoggingEmail, FakeMaps, LoggingPush } from '../infrastructure/adapters/logging-and-fakes.js';
import { SupabaseAuthAdmin } from '../infrastructure/adapters/supabase/auth-admin.supabase.js';
import { SupabaseFileStorage } from '../infrastructure/adapters/supabase/file-storage.supabase.js';
import { createServiceClient } from '../infrastructure/adapters/supabase/client.js';
import { SupabaseRealtimePublisher } from '../infrastructure/adapters/supabase/realtime-publisher.supabase.js';
import { remoteJwks, JoseTokenVerifier } from '../infrastructure/adapters/token-verifier.jose.js';

/** Todos los puertos externos de §5.4 con su adaptador de esta orden. */
export interface Adapters {
  authAdmin: AuthAdmin;
  tokenVerifier: TokenVerifier;
  storage: FileStorage;
  /** Tipo concreto: la página simulada (CP3.4) usa también sus controles. */
  gateway: SimulatedGateway;
  publisher: RealtimePublisher;
  push: PushService;
  email: EmailService;
  maps: MapsService;
  clock: Clock;
}

export function createAdapters(config: Config, logger: Logger, clock: Clock): Adapters {
  const supabase = createServiceClient({ url: config.supabase.url, serviceRoleKey: config.supabase.serviceRoleKey });
  const keys = config.jwt.jwksUrl
    ? { jwks: remoteJwks(config.jwt.jwksUrl) }
    : { secret: new TextEncoder().encode(config.jwt.secret ?? '') };

  return {
    authAdmin: new SupabaseAuthAdmin(supabase),
    tokenVerifier: new JoseTokenVerifier({ issuer: config.jwt.issuer, audience: config.jwt.audience, keys }),
    storage: new SupabaseFileStorage(supabase),
    gateway: new SimulatedGateway({ signatureSecret: config.payments.signatureSecret, urlBaseApi: config.publicApiUrl, clock }),
    publisher: new SupabaseRealtimePublisher(config.supabase.url, config.supabase.serviceRoleKey),
    push: new LoggingPush(logger),
    email: new LoggingEmail(logger),
    maps: new FakeMaps(),
    clock,
  };
}
