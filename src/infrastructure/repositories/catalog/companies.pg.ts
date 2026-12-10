import type { Pool } from 'pg';
import type { Companies, NewCompany } from '../../../domain/catalog/repositories/companies.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import { Conflict } from '../../../shared/errors.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Empresas y zonas (módulo catalog, §5.3). */
export const MANDATE: Mandate = 'LE';

const duplicated = () => new Conflict('Ya existe una empresa registrada con ese RNC o correo empresarial', 'duplicate_company');

export class CompaniesPg extends PgRepository implements Companies {
  constructor(pool: Pool) {
    super(pool);
  }

  async insertPending(c: NewCompany, tx: Transaction): Promise<void> {
    await this.query(tx,
      `insert into public.empresa (id_empresa, razon_social, nombre_comercial, rnc, correo_empresarial, telefono_contacto,
         direccion_fiscal, descripcion, estado_operativo)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'pendiente')`,
      [c.companyId, c.legalName, c.tradeName, c.rnc, c.businessEmail, c.phone, c.fiscalAddress, c.description ?? null],
      { perConstraint: { empresa_rnc_key: duplicated, empresa_correo_empresarial_key: duplicated } });
    for (const z of c.zones) {
      await this.query(tx,
        'insert into public.zona_empresa (id_empresa, zona, provincia, id_sector) values ($1, $2, $3, $4)', [c.companyId, z.zone, z.province, z.sectorId ?? null]);
    }
  }
}
