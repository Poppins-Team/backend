import type { Pool } from 'pg';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';
import type { ActorProfiles, ActorProfileRecord } from '../../../domain/identity/repositories/actor-profiles.js';
import type { Role } from '../../../domain/identity/roles.js';
import { ADMIN_LEVELS } from '../../../domain/identity/roles.js';
import { toEnum } from '../../db/enums.js';

/** Solo lectura (§5.3). */
export const MANDATE: Mandate = 'L';

export class ActorProfilesPg extends PgRepository implements ActorProfiles {
  constructor(pool: Pool) {
    super(pool);
  }

  async find(role: Role, profileId: string): Promise<ActorProfileRecord | null> {
    switch (role) {
      case 'hogar': {
        const { rows } = await this.query<{ id_usuario: string; id_auth: string; estado_cuenta: string }>(
          undefined,
          'select id_usuario, id_auth, estado_cuenta from public.usuario where id_usuario = $1',
          [profileId]
        );
        const row = rows[0];
        if (!row) return null;
        return {
          profileId: row.id_usuario,
          authId: row.id_auth,
          accountStatus: this.translateAccountStatus(toEnum(row.estado_cuenta, ['activa', 'suspendida'], 'estado_cuenta_usuario')),
        };
      }
      case 'responsable': {
        const { rows } = await this.query<{
          profile_id: string;
          auth_id: string;
          estado_cuenta: string;
          company_id: string;
          estado_operativo: string;
        }>(
          undefined,
          `select r.id_responsable as profile_id, r.id_auth as auth_id, r.estado_cuenta, r.id_empresa as company_id, e.estado_operativo
           from public.responsable_empresa r
           join public.empresa e on e.id_empresa = r.id_empresa
           where r.id_responsable = $1`,
          [profileId]
        );
        const row = rows[0];
        if (!row) return null;
        return {
          profileId: row.profile_id,
          authId: row.auth_id,
          accountStatus: this.translateManagerStatus(toEnum(row.estado_cuenta, ['invitado', 'activo', 'suspendido'], 'estado_cuenta_responsable')),
          companyId: row.company_id,
          companyStatus: this.translateCompanyStatus(toEnum(row.estado_operativo, ['pendiente', 'certificada', 'suspendida'], 'estado_operativo_empresa')),
        };
      }
      case 'personal': {
        const { rows } = await this.query<{
          profile_id: string;
          auth_id: string;
          estado_cuenta: string;
          estado_verificacion: string;
          company_id: string;
          estado_operativo: string;
        }>(
          undefined,
          `select p.id_personal as profile_id, p.id_auth as auth_id, p.estado_cuenta, p.estado_verificacion, z.id_empresa as company_id, e.estado_operativo
           from public.personal p
           join public.zona_empresa z on z.id_zona_empresa = p.id_zona_empresa
           join public.empresa e on e.id_empresa = z.id_empresa
           where p.id_personal = $1`,
          [profileId]
        );
        const row = rows[0];
        if (!row) return null;
        return {
          profileId: row.profile_id,
          authId: row.auth_id,
          accountStatus: this.translateAccountStatus(toEnum(row.estado_cuenta, ['activa', 'suspendida'], 'estado_cuenta_personal')),
          companyId: row.company_id,
          companyStatus: this.translateCompanyStatus(toEnum(row.estado_operativo, ['pendiente', 'certificada', 'suspendida'], 'estado_operativo_empresa')),
          verificationStatus: this.translateVerification(toEnum(row.estado_verificacion, ['pendiente', 'aprobada', 'rechazada'], 'estado_verificacion')),
        };
      }
      case 'administrador': {
        const { rows } = await this.query<{
          profile_id: string;
          auth_id: string;
          nivel_permiso: string;
        }>(
          undefined,
          'select id_administrador as profile_id, id_auth as auth_id, nivel_permiso from public.administrador where id_administrador = $1',
          [profileId]
        );
        const row = rows[0];
        if (!row) return null;
        return {
          profileId: row.profile_id,
          authId: row.auth_id,
          accountStatus: 'active',
          level: toEnum(row.nivel_permiso, ADMIN_LEVELS, 'nivel_permiso_admin'),
        };
      }
    }
  }

  private translateAccountStatus(status: 'activa' | 'suspendida'): 'active' | 'suspended' {
    return status === 'activa' ? 'active' : 'suspended';
  }

  private translateManagerStatus(status: 'invitado' | 'activo' | 'suspendido'): 'invited' | 'active' | 'suspended' {
    if (status === 'invitado') return 'invited';
    if (status === 'activo') return 'active';
    return 'suspended';
  }

  private translateCompanyStatus(status: 'pendiente' | 'certificada' | 'suspendida'): 'pending' | 'certified' | 'suspended' {
    if (status === 'pendiente') return 'pending';
    if (status === 'certificada') return 'certified';
    return 'suspended';
  }

  private translateVerification(status: 'pendiente' | 'aprobada' | 'rechazada'): 'pending' | 'verified' | 'rejected' {
    if (status === 'pendiente') return 'pending';
    if (status === 'aprobada') return 'verified';
    return 'rejected';
  }
}
