import type { ConsultarSalud } from './salud/contrato.js';

export interface CasosDeUso {
  salud: { consultar: ConsultarSalud };
}