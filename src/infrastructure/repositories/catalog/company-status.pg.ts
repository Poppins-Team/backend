import type { Pool } from 'pg';
import type { BookingPolicy, CompanyOperationalState, CompanyStatusChanges } from '../../../domain/catalog/repositories/company-status.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Estado operativo y comisión de la empresa (módulo catalog, §5.3). */
export const MANDATE: Mandate = 'LE';

export class CompanyStatusPg extends PgRepository implements CompanyStatusChanges {
  constructor(pool: Pool) {
    super(pool);
  }

  async lock(companyId: string, tx: Transaction): Promise<{ state: CompanyOperationalState; commissionRate: number | null } | null> {
    const r = (await this.query<{ estado_operativo: CompanyOperationalState; tasa_comision: string | null }>(tx,
      'select estado_operativo, tasa_comision from public.empresa where id_empresa = $1 for update', [companyId])).rows[0];
    return r ? { state: r.estado_operativo, commissionRate: r.tasa_comision === null ? null : Number(r.tasa_comision) } : null;
  }

  async setState(companyId: string, state: CompanyOperationalState, tx: Transaction): Promise<void> {
    await this.query(tx,
      `update public.empresa
          set estado_operativo = $2::text::public.estado_operativo_empresa,
              fecha_certificacion = case when $2::text = 'certificada' then coalesce(fecha_certificacion, now()) else fecha_certificacion end
        where id_empresa = $1`, [companyId, state]);
  }

  async markSuspended(companyId: string, policy: BookingPolicy | null, tx: Transaction): Promise<void> {
    await this.query(tx, 'update public.empresa set fecha_suspension = now(), politica_reservas_suspension = $2 where id_empresa = $1', [companyId, policy]);
  }

  async clearSuspension(companyId: string, tx: Transaction): Promise<void> {
    await this.query(tx, 'update public.empresa set fecha_suspension = null, politica_reservas_suspension = null where id_empresa = $1', [companyId]);
  }

  async suspension(companyId: string, tx?: Transaction): Promise<{ since: Date; policy: BookingPolicy | null } | null> {
    const r = (await this.query<{ fecha_suspension: Date | null; politica_reservas_suspension: BookingPolicy | null }>(tx,
      "select fecha_suspension, politica_reservas_suspension from public.empresa where id_empresa = $1 and estado_operativo = 'suspendida'", [companyId])).rows[0];
    // Una empresa suspendida antes de M-016 no tiene fecha: se trata como suspendida desde siempre (no opera nada).
    return r ? { since: r.fecha_suspension ?? new Date(0), policy: r.politica_reservas_suspension } : null;
  }

  async setCommission(companyId: string, rate: number | null, tx: Transaction): Promise<void> {
    await this.query(tx, 'update public.empresa set tasa_comision = $2 where id_empresa = $1', [companyId, rate === null ? null : rate.toFixed(2)]);
  }
}
