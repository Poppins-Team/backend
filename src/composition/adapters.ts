import type { Logger } from '../shared/log.js';
import type { Clock } from '../shared/clock.js';
import type { Config } from '../config/config.js';
import type { SimulatedGatewayState } from '../domain/payments/repositories/simulated-gateway-state.js';
import type { FileStorage } from '../domain/common/file-storage.js';
import type { AuthAdmin, GeocodingService, TokenVerifier } from '../domain/identity/ports.js';
import type { EmailService, PushService, PushTransport } from '../domain/notifications/ports.js';
import type { RealtimePublisher, MapsService } from '../domain/tracking/ports.js';
import { GoogleGeocodingService, NoGeocodingService } from '../infrastructure/adapters/google-geocoding-service.js';
import { BrevoEmailService } from '../infrastructure/adapters/brevo-email-service.js';
import { CappedEmailService } from '../infrastructure/adapters/capped-email-service.js';
import { FcmPushTransport } from '../infrastructure/adapters/fcm-push-transport.js';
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
  /** Adaptador de registro: se usa cuando FCM no está configurado (los avisos quedan `sin_canal`). */
  push: PushService;
  /** Firebase Cloud Messaging, solo si `FCM_*` está en el `.env`. */
  pushTransport: PushTransport | null;
  email: EmailService;
  maps: MapsService;
  /** Google Geocoding con `GOOGLE_MAPS_SERVER_KEY`; sin ella, el adaptador falso (las direcciones quedan sin coordenadas). */
  geocoding: GeocodingService;
  clock: Clock;
}

export function createAdapters(config: Config, logger: Logger, clock: Clock, gatewayState?: SimulatedGatewayState): Adapters {
  const supabase = createServiceClient({ url: config.supabase.url, serviceRoleKey: config.supabase.serviceRoleKey });
  const keys = config.jwt.jwksUrl
    ? { jwks: remoteJwks(config.jwt.jwksUrl) }
    : { secret: new TextEncoder().encode(config.jwt.secret ?? '') };

  return {
    authAdmin: new SupabaseAuthAdmin(supabase),
    tokenVerifier: new JoseTokenVerifier({ issuer: config.jwt.issuer, audience: config.jwt.audience, keys }),
    storage: new SupabaseFileStorage(supabase),
    gateway: new SimulatedGateway({
      signatureSecret: config.payments.signatureSecret, urlBaseApi: config.publicApiUrl, clock,
      ...(gatewayState ? { state: gatewayState } : {}),
    }),
    publisher: new SupabaseRealtimePublisher(config.supabase.url, config.supabase.serviceRoleKey),
    push: new LoggingPush(logger),
    pushTransport: config.fcm
      ? new FcmPushTransport({ projectId: config.fcm.projectId, clientEmail: config.fcm.clientEmail, privateKey: config.fcm.privateKey, logger })
      : null,
    email: config.email
      ? new CappedEmailService(
        new BrevoEmailService({ apiKey: config.email.apiKey, senderEmail: config.email.senderEmail, senderName: config.email.senderName, ...(config.email.replyTo ? { replyTo: config.email.replyTo } : {}), logger }),
        config.email.dailyCap, clock, logger)
      : new LoggingEmail(logger),
    maps: new FakeMaps(),
    geocoding: config.maps ? new GoogleGeocodingService({ serverKey: config.maps.serverKey, logger }) : new NoGeocodingService(),
    clock,
  };
}
