import type { Pool } from 'pg';
import type { CompanyOperationalState, CompanyStatusChanges } from '../../../domain/catalog/repositories/company-status.js';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** Estado operativo y comisión de la empresa (módulo catalog, §5.3). */
export const MANDATO: Mandato = 'LE';

export class CompanyStatusPg extends RepositorioPg implements CompanyStatusChanges {
  constructor(pool: Pool) {
    super(pool);
  }

  async lock(companyId: string, tx: Transaccion): Promise<{ state: CompanyOperationalState; commissionRate: number | null } | null> {
    const r = (await this.consultar<{ estado_operativo: CompanyOperationalState; tasa_comision: string | null }>(tx,
      'select estado_operativo, tasa_comision from public.empresa where id_empresa = $1 for update', [companyId])).rows[0];
    return r ? { state: r.estado_operativo, commissionRate: r.tasa_comision === null ? null : Number(r.tasa_comision) } : null;
  }

  async setState(companyId: string, state: CompanyOperationalState, tx: Transaccion): Promise<void> {
    await this.consultar(tx,
      `update public.empresa
          set estado_operativo = $2::text::public.estado_operativo_empresa,
              fecha_certificacion = case when $2::text = 'certificada' then coalesce(fecha_certificacion, now()) else fecha_certificacion end
        where id_empresa = $1`, [companyId, state]);
  }

  async setCommission(companyId: string, rate: number | null, tx: Transaccion): Promise<void> {
    await this.consultar(tx, 'update public.empresa set tasa_comision = $2 where id_empresa = $1', [companyId, rate === null ? null : rate.toFixed(2)]);
  }
}
