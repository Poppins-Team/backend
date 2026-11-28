import type { HealthStatus } from '../../domain/health/health-status.js';
export type { HealthStatus as EstadoSalud };

/** Vivacidad: el proceso responde. */
export type HealthQuery = () => Promise<HealthStatus>;

/** Preparación: las dependencias (base de datos, Auth) responden. 'degradado' → la API no está lista. */
export type ReadinessQuery = () => Promise<HealthStatus>;
