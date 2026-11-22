import type { Companies } from '../../domain/catalog/repositories/companies.js';
import type { RegisterPendingCompany } from './contract.js';

export function createRegisterPendingCompany(deps: { companies: Companies }): RegisterPendingCompany {
  return (company, tx) => deps.companies.insertPending(company, tx);
}
