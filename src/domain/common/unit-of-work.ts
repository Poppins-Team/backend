/**
 * Puerto de la Unidad de Trabajo (§5.3, regla 4). Un caso de uso que toca varias tablas a la vez lo hace dentro de
 * `run`, que entrega a todos los repositorios la misma transacción. Los repositorios nunca abren
 * transacciones por su cuenta.
 */

/** Asa opaca de una transacción abierta. Solo la infraestructura sabe qué hay dentro. */
export interface Transaction {
  readonly type: 'transaction';
}

export type IsolationLevel = 'read committed' | 'repeatable read' | 'serializable';

export interface TransactionOptions {
  isolation?: IsolationLevel;
}

export interface UnitOfWork {
  /**
   * Ejecuta `work` en una transacción: commit si termina bien, rollback si lanza. Ante un conflicto de
   * serialización o un interbloqueo lo reintenta (como máximo 2 veces), por eso `work` debe poder repetirse.
   */
  run<T>(work: (tx: Transaction) => Promise<T>, options?: TransactionOptions): Promise<T>;
}
