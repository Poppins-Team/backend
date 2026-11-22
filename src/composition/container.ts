import type { CasosDeUso } from '../application/use-cases.js';
import { crearConsultarSalud } from '../application/health/check-health.js';
import { createAuthenticate } from '../application/identity/authenticate.js';
import { createAuthorize } from '../application/identity/authorize.js';
import { createCheckActiveSession } from '../application/identity/check-active-session.js';
import { ActorProfilesPg } from '../infrastructure/repositories/identity/actor-profiles.pg.js';
import { ManagerActivationPg } from '../infrastructure/repositories/identity/manager-activation.pg.js';
import type { Logger } from '../shared/log.js';
import type { Configuracion } from '../config/config.js';
import { crearLoggerPino } from '../infrastructure/adapters/pino-logger.js';
import { crearPool } from '../infrastructure/db/pool.js';
import { SondaBaseDatos } from '../infrastructure/db/database-probe.js';
import { RelojSistema } from '../infrastructure/adapters/system-clock.js';
import { SondaAuthSupabase } from '../infrastructure/adapters/supabase-auth-probe.js';
import { SondaProceso } from '../infrastructure/adapters/process-probe.js';
import type { OpcionesHttp } from '../interfaces/http/options.js';
import { crearAdaptadores, type Adaptadores } from './adapters.js';

export interface Contenedor {
  casos: CasosDeUso;
  logger: Logger;
  http: OpcionesHttp;
  /** Puertos externos (§5.4). Los casos de uso los reciben inyectados desde aquí. */
  adaptadores: Adaptadores;
  /** Libera recursos (pool de conexiones). Lo llama el apagado ordenado. */
  cerrar: () => Promise<void>;
}

/** Único lugar que une puertos con implementaciones. */
export function crearContenedor(config: Configuracion): Contenedor {
  const reloj = new RelojSistema();
  const logger = crearLoggerPino({ nivel: config.nivelLog, base: { servicio: 'api' } });
  // El pool no conecta al crearse: la primera conexión ocurre en la primera consulta.
  const pool = crearPool({
    url: config.bd.url,
    caRuta: config.bd.caRuta,
    tamano: config.bd.tamanoPool,
    statementTimeoutMs: config.bd.statementTimeoutMs,
    logger,
  });

  const sondasPreparacion = [
    new SondaBaseDatos(pool),
    new SondaAuthSupabase(config.supabase.url, config.supabase.llaveAnonima),
  ];

  const adaptadores = crearAdaptadores(config, logger, reloj);
  const actorProfiles = new ActorProfilesPg(pool);

  return {
    logger,
    adaptadores,
    cerrar: async () => {
      await pool.end();
    },
    http: {
      corsOrigenes: config.http.corsOrigenes,
      limiteGlobalPorMinuto: config.http.limiteGlobalPorMinuto,
      confiarEnProxy: config.http.confiarEnProxy,
    },
    casos: {
      salud: {
        consultar: crearConsultarSalud({ sondas: [new SondaProceso()], reloj }),
        consultarPreparacion: crearConsultarSalud({ sondas: sondasPreparacion, reloj, limiteMs: 3000 }),
      },
      identity: {
        authenticate: createAuthenticate({ tokenVerifier: adaptadores.verificadorToken, profiles: actorProfiles }),
        authorize: createAuthorize({ managerActivation: new ManagerActivationPg(pool) }),
        checkActiveSession: createCheckActiveSession({ authAdmin: adaptadores.administradorAuth }),
      },
    },
  };
}
