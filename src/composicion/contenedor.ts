import type { CasosDeUso } from '../aplicacion/casos-de-uso.js';
import { crearConsultarSalud } from '../aplicacion/salud/consultar-salud.js';
import type { Logger } from '../compartido/log.js';
import type { Configuracion } from '../configuracion/configuracion.js';
import { crearLoggerPino } from '../infraestructura/adaptadores/logger-pino.js';
import { RelojSistema } from '../infraestructura/adaptadores/reloj-sistema.js';
import { SondaAuthSupabase } from '../infraestructura/adaptadores/sonda-auth-supabase.js';
import { SondaProceso } from '../infraestructura/adaptadores/sonda-proceso.js';
import type { OpcionesHttp } from '../interfaces/http/opciones.js';

export interface Contenedor {
  casos: CasosDeUso;
  logger: Logger;
  http: OpcionesHttp;
}

/** Único lugar que une puertos con implementaciones. */
export function crearContenedor(config: Configuracion): Contenedor {
  const reloj = new RelojSistema();
  const logger = crearLoggerPino({ nivel: config.nivelLog, base: { servicio: 'api' } });

  // La sonda de base de datos se añade en CP1.3, cuando exista el pool.
  const sondasPreparacion = [new SondaAuthSupabase(config.supabase.url, config.supabase.llaveAnonima)];

  return {
    logger,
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
