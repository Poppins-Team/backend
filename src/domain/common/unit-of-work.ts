/**
 * Puerto de la Unidad de Trabajo (§5.3, regla 4). Un caso de uso que toca varias tablas a la vez lo hace dentro de
 * `ejecutar`, que entrega a todos los repositorios la misma transacción. Los repositorios nunca abren
 * transacciones por su cuenta.
 */

/** Asa opaca de una transacción abierta. Solo la infraestructura sabe qué hay dentro. */
export interface Transaccion {
  readonly tipo: 'transaccion';
}

export type NivelAislamiento = 'read committed' | 'repeatable read' | 'serializable';

export interface OpcionesTransaccion {
  aislamiento?: NivelAislamiento;
}

export interface UnidadDeTrabajo {
  /**
   * Ejecuta `trabajo` en una transacción: commit si termina bien, rollback si lanza. Ante un conflicto de
   * serialización o un interbloqueo lo reintenta (como máximo 2 veces), por eso `trabajo` debe poder repetirse.
   */
  ejecutar<T>(trabajo: (tx: Transaccion) => Promise<T>, opciones?: OpcionesTransaccion): Promise<T>;
}
