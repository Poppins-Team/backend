import type { Pool } from 'pg';
import type { EmailContact, EmailContacts } from '../../../domain/notifications/repositories/email-contacts.js';
import type { Recipient } from '../../../domain/notifications/repositories/notifications.js';
import type { Mandate } from '../../../shared/mandate.js';
import { numericToCents } from '../../db/money-pg.js';
import { PgRepository } from '../pg-repository.js';

/** Contactos para los correos (módulo notifications, §5.3): vista cruzada de solo lectura. */
export const MANDATE: Mandate = 'L';

/** Una consulta fija por tipo de perfil (sin interpolar SQL). */
const CONTACT_OF: Readonly<Record<Recipient['type'], string>> = {
  usuario: 'select correo, nombres from public.usuario where id_usuario = $1',
  responsable: 'select correo, nombres from public.responsable_empresa where id_responsable = $1',
  personal: 'select correo, nombres from public.personal where id_personal = $1',
  administrador: 'select correo, nombres from public.administrador where id_administrador = $1',
};

export class EmailContactsPg extends PgRepository implements EmailContacts {
  constructor(pool: Pool) {
    super(pool);
  }

  async contactOf(recipient: Recipient): Promise<EmailContact | null> {
    const r = (await this.query<{ correo: string; nombres: string }>(undefined, CONTACT_OF[recipient.type], [recipient.id])).rows[0];
    return r ? { email: r.correo, firstName: firstName(r.nombres) } : null;
  }

  async managersOf(companyId: string): Promise<EmailContact[]> {
    const r = await this.query<{ correo: string; nombres: string }>(undefined,
      `select correo, nombres from public.responsable_empresa
        where id_empresa = $1 and estado_cuenta <> 'suspendido' order by fecha_creacion, id_responsable`, [companyId]);
    return r.rows.map((x) => ({ email: x.correo, firstName: firstName(x.nombres) }));
  }

  async refundedCents(bookingId: string): Promise<number> {
    const r = (await this.query<{ monto_reembolsado: string }>(undefined,
      'select monto_reembolsado from public.pago where id_reserva = $1', [bookingId])).rows[0];
    return r ? numericToCents(r.monto_reembolsado) : 0;
  }
}

/** Primer nombre: el saludo no necesita los apellidos. */
function firstName(names: string): string {
  return names.trim().split(/\s+/)[0] ?? '';
}
