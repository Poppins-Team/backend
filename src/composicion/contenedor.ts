import type { CasosDeUso } from '../aplicacion/casos-de-uso.js';
import { crearConsultarSalud } from '../aplicacion/salud/consultar-salud.js';
import type { Logger } from '../compartido/log.js';
import type { Configuracion } from '../configuracion/configuracion.js';
import { crearLoggerPino } from '../infraestructura/adaptadores/logger-pino.js';
import { crearPool } from '../infraestructura/bd/pool.js';
import { SondaBaseDatos } from '../infraestructura/bd/sonda-base-datos.js';
import { RelojSistema } from '../infraestructura/adaptadores/reloj-sistema.js';
import { SondaAuthSupabase } from '../infraestructura/adaptadores/sonda-auth-supabase.js';
import { SondaProceso } from '../infraestructura/adaptadores/sonda-proceso.js';
import type { OpcionesHttp } from '../interfaces/http/opciones.js';
import { crearAdaptadores, type Adaptadores } from './adaptadores.js';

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
    },
  };
}
