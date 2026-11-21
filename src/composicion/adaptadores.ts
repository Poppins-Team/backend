import type { Logger } from '../compartido/log.js';
import type { Reloj } from '../compartido/reloj.js';
import type { Configuracion } from '../configuracion/configuracion.js';
import type { AlmacenArchivos } from '../dominio/comun/almacen-archivos.js';
import type { AdministradorAuth, VerificadorToken } from '../dominio/identidad/puertos.js';
import type { ServicioCorreo, ServicioPush } from '../dominio/notificaciones/puertos.js';
import type { PublicadorTiempoReal, ServicioMapas } from '../dominio/seguimiento/puertos.js';
import { PasarelaSimulada } from '../infraestructura/adaptadores/pasarela-simulada.js';
import { CorreoRegistro, MapasFalso, PushRegistro } from '../infraestructura/adaptadores/registro-y-falsos.js';
import { AdministradorAuthSupabase } from '../infraestructura/adaptadores/supabase/administrador-auth.supabase.js';
import { AlmacenArchivosSupabase } from '../infraestructura/adaptadores/supabase/almacen-archivos.supabase.js';
import { crearClienteServicio } from '../infraestructura/adaptadores/supabase/cliente.js';
import { PublicadorTiempoRealSupabase } from '../infraestructura/adaptadores/supabase/publicador-tiempo-real.supabase.js';
import { jwksRemoto, VerificadorTokenJose } from '../infraestructura/adaptadores/verificador-token.jose.js';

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
