import type { Pool } from 'pg';
import { MAX_DEVICES_PER_ACCOUNT, type DevicePlatform, type Devices } from '../../../domain/notifications/repositories/devices.js';
import type { PushRecipient } from '../../../domain/notifications/ports.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Dispositivos para push (módulo notifications, §5.3). */
export const MANDATE: Mandate = 'LE';

/** Una consulta fija por tipo de destinatario (sin interpolar SQL): el perfil enlaza con su cuenta por `id_auth`. */
const TOKENS_OF: Readonly<Record<PushRecipient['type'], string>> = {
  usuario: `select d.token from interno.dispositivo d join public.usuario p on p.id_auth = d.id_auth where p.id_usuario = $1 order by d.fecha_ultimo_uso desc`,
  responsable: `select d.token from interno.dispositivo d join public.responsable_empresa p on p.id_auth = d.id_auth where p.id_responsable = $1 order by d.fecha_ultimo_uso desc`,
  personal: `select d.token from interno.dispositivo d join public.personal p on p.id_auth = d.id_auth where p.id_personal = $1 order by d.fecha_ultimo_uso desc`,
  administrador: `select d.token from interno.dispositivo d join public.administrador p on p.id_auth = d.id_auth where p.id_administrador = $1 order by d.fecha_ultimo_uso desc`,
};

export class DevicesPg extends PgRepository implements Devices {
  constructor(pool: Pool) {
    super(pool);
  }

  async register(authId: string, token: string, platform: DevicePlatform): Promise<void> {
    await this.query(undefined,
      `insert into interno.dispositivo (id_auth, token, plataforma) values ($1, $2, $3)
       on conflict (token) do update
         set id_auth = excluded.id_auth, plataforma = excluded.plataforma, fecha_ultimo_uso = now()`,
      [authId, token, platform]);
    // Tope por cuenta: se quedan los más recientes.
    await this.query(undefined,
      `delete from interno.dispositivo
        where id_auth = $1
          and id in (select id from interno.dispositivo where id_auth = $1
                      order by fecha_ultimo_uso desc, id offset $2)`,
      [authId, MAX_DEVICES_PER_ACCOUNT]);
  }

  async remove(authId: string, token: string): Promise<boolean> {
    const r = await this.query(undefined, 'delete from interno.dispositivo where id_auth = $1 and token = $2', [authId, token]);
    return (r.rowCount ?? 0) > 0;
  }

  async removeInvalid(token: string): Promise<void> {
    await this.query(undefined, 'delete from interno.dispositivo where token = $1', [token]);
  }

  async removeAllOf(authId: string): Promise<number> {
    const r = await this.query(undefined, 'delete from interno.dispositivo where id_auth = $1', [authId]);
    return r.rowCount ?? 0;
  }

  async tokensOf(recipient: PushRecipient): Promise<string[]> {
    const r = await this.query<{ token: string }>(undefined, TOKENS_OF[recipient.type], [recipient.id]);
    return r.rows.map((x) => x.token);
  }

  async touch(tokens: readonly string[]): Promise<void> {
    if (tokens.length === 0) return;
    await this.query(undefined, 'update interno.dispositivo set fecha_ultimo_uso = now() where token = any($1::text[])', [[...tokens]]);
  }
}
