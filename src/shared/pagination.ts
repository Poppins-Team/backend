/** Paginación de listados (P6): 20 elementos por defecto y nunca más de 50. */
export const LIMITE_POR_DEFECTO = 20;
export const LIMITE_MAXIMO = 50;

export interface SolicitudPagina {
  pagina?: number;
  limite?: number;
}

export interface Pagina<T> {
  elementos: T[];
  pagina: number;
  limite: number;
  total: number;
}

export interface PaginacionNormalizada {
  pagina: number;
  limite: number;
  desplazamiento: number;
}

/** Valores fuera de rango se corrigen al rango válido (la validación estricta de la entrada se hace con zod). */
export function normalizarPaginacion(solicitud: SolicitudPagina = {}): PaginacionNormalizada {
  const pagina = Number.isInteger(solicitud.pagina) && (solicitud.pagina ?? 0) >= 1 ? (solicitud.pagina as number) : 1;
  const pedido = Number.isInteger(solicitud.limite) && (solicitud.limite ?? 0) >= 1 ? (solicitud.limite as number) : LIMITE_POR_DEFECTO;
  const limite = Math.min(pedido, LIMITE_MAXIMO);
  return { pagina, limite, desplazamiento: (pagina - 1) * limite };
}
