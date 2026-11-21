export type EstadoComponente = 'ok' | 'falla';
export type EstadoGeneral = 'ok' | 'degradado';

export interface EstadoSalud {
  estado: EstadoGeneral;
  componentes: Record<string, EstadoComponente>;
  fecha: string; // ISO 8601
}

/** 'ok' si todos los componentes están 'ok' (también si no hay componentes); si no, 'degradado'. */
export function combinarEstados(componentes: Record<string, EstadoComponente>): EstadoGeneral {
  const estados = Object.values(componentes);
  if (estados.length === 0) return 'ok';
  return estados.every((e) => e === 'ok') ? 'ok' : 'degradado';
}