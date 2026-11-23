import type { Pool } from 'pg';
import type { Companies, NewCompany } from '../../../domain/catalog/repositories/companies.js';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import { Conflicto } from '../../../shared/errors.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** Empresas y zonas (módulo catalog, §5.3). */
export const MANDATO: Mandato = 'LE';

const duplicated = () => new Conflicto('Ya existe una empresa registrada con ese RNC o correo empresarial', 'empresa_duplicada');

export class CompaniesPg extends RepositorioPg implements Companies {
  constructor(pool: Pool) {
    super(pool);
  }

  async insertPending(c: NewCompany, tx: Transaccion): Promise<void> {
    await this.consultar(tx,
      `insert into public.empresa (id_empresa, razon_social, nombre_comercial, rnc, correo_empresarial, telefono_contacto,
         direccion_fiscal, descripcion, estado_operativo)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'pendiente')`,
      [c.companyId, c.legalName, c.tradeName, c.rnc, c.businessEmail, c.phone, c.fiscalAddress, c.description ?? null],
      { porRestriccion: { empresa_rnc_key: duplicated, empresa_correo_empresarial_key: duplicated } });
    for (const z of c.zones) {
      await this.consultar(tx,
        'insert into public.zona_empresa (id_empresa, zona, provincia) values ($1, $2, $3)', [c.companyId, z.zone, z.province]);
    }
  }
}
