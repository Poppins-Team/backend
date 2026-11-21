import type { EstadoSalud } from '../../dominio/salud/estado-salud.js';
export type { EstadoSalud };
export type ConsultarSalud = () => Promise<EstadoSalud>;