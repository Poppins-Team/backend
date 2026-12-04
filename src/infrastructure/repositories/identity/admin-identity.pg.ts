import type { Pool } from 'pg';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { AdminIdentityChanges } from '../../../domain/identity/repositories/admin-identity.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Cambios de identidad por decisiones de administración (módulo identity, §5.3). */
export const MANDATE: Mandate = 'LE';

export class AdminIdentityPg extends PgRepository implements AdminIdentityChanges {
  constructor(pool: Pool) {
    super(pool);
  }

  async activateInvitedManagers(companyId: string, tx: Transaction): Promise<number> {
    const r = await this.query(tx,
      `update public.responsable_empresa set estado_cuenta = 'activo', fecha_activacion = now()
        where id_empresa = $1 and estado_cuenta = 'invitado'`, [companyId]);
    return r.rowCount ?? 0;
  }

  async setStaffVerification(staffId: string, status: 'aprobada' | 'rechazada', tx: Transaction): Promise<void> {
    await this.query(tx,
      'update public.personal set estado_verificacion = $2::public.estado_verificacion where id_personal = $1', [staffId, status]);
  }
}
