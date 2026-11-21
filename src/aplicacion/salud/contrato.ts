import type { EstadoSalud } from '../../dominio/salud/estado-salud.js';
export type { EstadoSalud };

/** Vivacidad: el proceso responde. */
export type ConsultarSalud = () => Promise<EstadoSalud>;

/** Preparación: las dependencias (base de datos, Auth) responden. 'degradado' → la API no está lista. */
export type ConsultarPreparacion = () => Promise<EstadoSalud>;
