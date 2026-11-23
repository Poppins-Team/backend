import type { CompanyVerifications } from '../../domain/administration/repositories/company-verifications.js';
import type { OpenCompanyVerification } from './contract.js';

export function createOpenCompanyVerification(deps: { verifications: CompanyVerifications }): OpenCompanyVerification {
  return (companyId, documents, tx) => deps.verifications.open(companyId, documents, tx);
}
