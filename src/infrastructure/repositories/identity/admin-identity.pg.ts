import type { Pool } from 'pg';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { AdminIdentityChanges } from '../../../domain/identity/repositories/admin-identity.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** Cambios de identidad por decisiones de administración (módulo identity, §5.3). */
export const MANDATO: Mandato = 'LE';

export class AdminIdentityPg extends RepositorioPg implements AdminIdentityChanges {
  constructor(pool: Pool) {
    super(pool);
  }

  async activateInvitedManagers(companyId: string, tx: Transaccion): Promise<number> {
    const r = await this.consultar(tx,
      `update public.responsable_empresa set estado_cuenta = 'activo', fecha_activacion = now()
        where id_empresa = $1 and estado_cuenta = 'invitado'`, [companyId]);
    return r.rowCount ?? 0;
  }

  async setStaffVerification(staffId: string, status: 'verificado' | 'rechazado', tx: Transaccion): Promise<void> {
    await this.consultar(tx,
      'update public.personal set estado_verificacion = $2::public.estado_verificacion_personal where id_personal = $1', [staffId, status]);
  }
}
