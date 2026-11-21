import type { ConsultarPreparacion, ConsultarSalud } from './salud/contrato.js';

/** Agregado de contratos que recibe la capa de interfaces (lo arma `composicion/contenedor.ts`). */
export interface CasosDeUso {
  salud: { consultar: ConsultarSalud; consultarPreparacion: ConsultarPreparacion };
}
