import type { CasosDeUso } from '../aplicacion/casos-de-uso.js';
import { RelojSistema } from '../infraestructura/adaptadores/reloj-sistema.js';
import { SondaProceso } from '../infraestructura/adaptadores/sonda-proceso.js';
import { crearConsultarSalud } from '../aplicacion/salud/consultar-salud.js';

export interface Contenedor { casos: CasosDeUso; }

export function crearContenedor(): Contenedor {
  return {
    casos: {
      salud: {
        consultar: crearConsultarSalud({
          sondas: [new SondaProceso()],
          reloj: new RelojSistema(),
        }),
      },
    },
  };
}