import type { Pool } from 'pg';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { AccountHistory } from '../../../domain/identity/repositories/accounts.js';
import type { Rol } from '../../../domain/identity/roles.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** Solo lectura: cruza tablas de otros módulos para decidir si se borra o se anonimiza (D-22, §5.3 regla 3). */
export const MANDATO: Mandato = 'L';

/**
 * Historial = filas de negocio que referencian el perfil. No cuentan teléfonos, direcciones, métodos de pago,
 * notificaciones, preferencias, zonas, categorías ni horarios: se borran en cascada con el perfil.
 */
const HISTORY_SQL: Record<Rol, string> = {
  hogar: `select exists (select 1 from public.reserva where id_usuario = $1)
              or exists (select 1 from public.ticket_soporte where id_usuario = $1)
              or exists (select 1 from public.mensaje_ticket where id_usuario = $1)
              or exists (select 1 from interno.intento_pago where id_usuario = $1) as has`,
  responsable: `select exists (select 1 from public.reserva where id_responsable = $1)
                    or exists (select 1 from public.ticket_soporte where id_responsable = $1)
                    or exists (select 1 from public.mensaje_ticket where id_responsable = $1) as has`,
  personal: `select exists (select 1 from public.reserva where id_personal = $1)
                 or exists (select 1 from public.seguimiento where id_personal = $1)
                 or exists (select 1 from public.incidencia where id_personal = $1)
                 or exists (select 1 from public.verificacion_personal where id_personal = $1) as has`,
  administrador: `select exists (select 1 from public.bitacora_auditoria where id_administrador = $1)
                      or exists (select 1 from public.verificacion_empresa where id_administrador = $1)
                      or exists (select 1 from public.verificacion_personal where id_administrador = $1)
                      or exists (select 1 from public.ticket_soporte where id_administrador = $1)
                      or exists (select 1 from public.mensaje_ticket where id_administrador = $1) as has`,
};

export class AccountHistoryPg extends RepositorioPg implements AccountHistory {
  constructor(pool: Pool) {
    super(pool);
  }

  async hasHistory(role: Rol, profileId: string, tx?: Transaccion): Promise<boolean> {
    const r = await this.consultar<{ has: boolean }>(tx, HISTORY_SQL[role], [profileId]);
    return r.rows[0]?.has === true;
  }
}
