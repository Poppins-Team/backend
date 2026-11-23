import type { Logger } from '../shared/log.js';
import type { Reloj } from '../shared/clock.js';
import type { Configuracion } from '../config/config.js';
import type { AlmacenArchivos } from '../domain/common/file-storage.js';
import type { AdministradorAuth, VerificadorToken } from '../domain/identity/ports.js';
import type { ServicioCorreo, ServicioPush } from '../domain/notifications/ports.js';
import type { PublicadorTiempoReal, ServicioMapas } from '../domain/tracking/ports.js';
import { PasarelaSimulada } from '../infrastructure/adapters/simulated-gateway.js';
import { CorreoRegistro, MapasFalso, PushRegistro } from '../infrastructure/adapters/logging-and-fakes.js';
import { AdministradorAuthSupabase } from '../infrastructure/adapters/supabase/auth-admin.supabase.js';
import { AlmacenArchivosSupabase } from '../infrastructure/adapters/supabase/file-storage.supabase.js';
import { crearClienteServicio } from '../infrastructure/adapters/supabase/client.js';
import { PublicadorTiempoRealSupabase } from '../infrastructure/adapters/supabase/realtime-publisher.supabase.js';
import { jwksRemoto, VerificadorTokenJose } from '../infrastructure/adapters/token-verifier.jose.js';

/** Todos los puertos externos de §5.4 con su adaptador de esta orden. */
export interface Adaptadores {
  administradorAuth: AdministradorAuth;
  verificadorToken: VerificadorToken;
  almacen: AlmacenArchivos;
  /** Tipo concreto: la página simulada (CP3.4) usa también sus controles. */
  pasarela: PasarelaSimulada;
  publicador: PublicadorTiempoReal;
  push: ServicioPush;
  correo: ServicioCorreo;
  mapas: ServicioMapas;
  reloj: Reloj;
}

export function crearAdaptadores(config: Configuracion, logger: Logger, reloj: Reloj): Adaptadores {
  const supabase = crearClienteServicio({ url: config.supabase.url, llaveServiceRole: config.supabase.llaveServiceRole });
  const llaves = config.jwt.jwksUrl
    ? { jwks: jwksRemoto(config.jwt.jwksUrl) }
    : { secreto: new TextEncoder().encode(config.jwt.secreto ?? '') };

  return {
    administradorAuth: new AdministradorAuthSupabase(supabase),
    verificadorToken: new VerificadorTokenJose({ emisor: config.jwt.emisor, audiencia: config.jwt.audiencia, llaves }),
    almacen: new AlmacenArchivosSupabase(supabase),
    pasarela: new PasarelaSimulada({ secretoFirma: config.pagos.secretoFirma, urlBaseApi: config.apiUrlPublica, reloj }),
    publicador: new PublicadorTiempoRealSupabase(config.supabase.url, config.supabase.llaveServiceRole),
    push: new PushRegistro(logger),
    correo: new CorreoRegistro(logger),
    mapas: new MapasFalso(),
    reloj,
  };
}
