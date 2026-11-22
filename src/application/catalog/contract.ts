import type { NewCompany } from '../../domain/catalog/repositories/companies.js';
import type { Transaccion } from '../../domain/common/unit-of-work.js';
export type { NewCompany };

/** Contrato del módulo catalog: alta de una empresa `pendiente` con sus zonas (D-30), dentro de la transacción dada. */
export type RegisterPendingCompany = (company: NewCompany, tx: Transaccion) => Promise<void>;
