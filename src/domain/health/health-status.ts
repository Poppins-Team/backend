export type ComponentStatus = 'ok' | 'falla';
export type OverallStatus = 'ok' | 'degradado';

export interface HealthStatus {
  estado: OverallStatus;
  componentes: Record<string, ComponentStatus>;
  fecha: string; // ISO 8601
}

/** 'ok' si todos los componentes están 'ok' (también si no hay componentes); si no, 'degradado'. */
export function combineStatuses(components: Record<string, ComponentStatus>): OverallStatus {
  const statuses = Object.values(components);
  if (statuses.length === 0) return 'ok';
  return statuses.every((e) => e === 'ok') ? 'ok' : 'degradado';
}