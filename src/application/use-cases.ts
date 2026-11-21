import type { ConsultarPreparacion, ConsultarSalud } from './health/contract.js';

/** Agregado de contratos que recibe la capa de interfaces (lo arma `composition/container.ts`). */
export interface CasosDeUso {
  salud: { consultar: ConsultarSalud; consultarPreparacion: ConsultarPreparacion };
}
