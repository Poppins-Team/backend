import type { Pool } from 'pg';
import type { ManagerActivation } from '../../../domain/identity/repositories/manager-activation.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** Lectura-escritura sobre `responsable_empresa` (módulo identity, §5.3). */
export const MANDATO: Mandato = 'LE';

/**
 * Activación perezosa del responsable invitado (D-30). Un solo `update` condicionado: solo cambia si sigue
 * `invitado` y su empresa está `certificada`, así dos peticiones simultáneas no pueden pisarse.
 */
export class ManagerActivationPg extends RepositorioPg implements ManagerActivation {
  constructor(pool: Pool) {
    super(pool);
  }

  async activateInvited(managerId: string): Promise<boolean> {
    const r = await this.consultar(
      undefined,
      `update public.responsable_empresa r
          set estado_cuenta = 'activo', fecha_activacion = now()
        where r.id_responsable = $1
          and r.estado_cuenta = 'invitado'
          and exists (select 1 from public.empresa e
                       where e.id_empresa = r.id_empresa and e.estado_operativo = 'certificada')`,
      [managerId],
    );
    return (r.rowCount ?? 0) > 0;
  }
}
