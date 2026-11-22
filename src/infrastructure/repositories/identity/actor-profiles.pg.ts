import type { Pool } from 'pg';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';
import type { ActorProfiles, ActorProfileRecord } from '../../../domain/identity/repositories/actor-profiles.js';
import type { Rol } from '../../../domain/identity/roles.js';
import { NIVELES_ADMIN } from '../../../domain/identity/roles.js';
import { aEnum } from '../../db/enums.js';

/** Solo lectura (§5.3). */
export const MANDATO: Mandato = 'L';

export class ActorProfilesPg extends RepositorioPg implements ActorProfiles {
  constructor(pool: Pool) {
    super(pool);
  }

  async find(role: Rol, profileId: string): Promise<ActorProfileRecord | null> {
    switch (role) {
      case 'hogar': {
        const { rows } = await this.consultar<{ id_usuario: string; id_auth: string; estado_cuenta: string }>(
          undefined,
          'select id_usuario, id_auth, estado_cuenta from public.usuario where id_usuario = $1',
          [profileId]
        );
        const row = rows[0];
        if (!row) return null;
        return {
          profileId: row.id_usuario,
          authId: row.id_auth,
          accountStatus: this.traducirEstadoCuenta(aEnum(row.estado_cuenta, ['activa', 'suspendida'], 'estado_cuenta_usuario')),
        };
      }
      case 'responsable': {
        const { rows } = await this.consultar<{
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
          accountStatus: this.traducirEstadoResponsable(aEnum(row.estado_cuenta, ['invitado', 'activo', 'suspendido'], 'estado_cuenta_responsable')),
          companyId: row.company_id,
          companyStatus: this.traducirEstadoEmpresa(aEnum(row.estado_operativo, ['pendiente', 'certificada', 'suspendida'], 'estado_operativo_empresa')),
        };
      }
      case 'personal': {
        const { rows } = await this.consultar<{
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
          accountStatus: this.traducirEstadoCuenta(aEnum(row.estado_cuenta, ['activa', 'suspendida'], 'estado_cuenta_personal')),
          companyId: row.company_id,
          companyStatus: this.traducirEstadoEmpresa(aEnum(row.estado_operativo, ['pendiente', 'certificada', 'suspendida'], 'estado_operativo_empresa')),
          verificationStatus: this.traducirVerificacion(aEnum(row.estado_verificacion, ['pendiente', 'verificado', 'rechazado'], 'estado_verificacion_personal')),
        };
      }
      case 'administrador': {
        const { rows } = await this.consultar<{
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
          level: aEnum(row.nivel_permiso, NIVELES_ADMIN, 'nivel_permiso_admin'),
        };
      }
    }
  }

  private traducirEstadoCuenta(estado: 'activa' | 'suspendida'): 'active' | 'suspended' {
    return estado === 'activa' ? 'active' : 'suspended';
  }

  private traducirEstadoResponsable(estado: 'invitado' | 'activo' | 'suspendido'): 'invited' | 'active' | 'suspended' {
    if (estado === 'invitado') return 'invited';
    if (estado === 'activo') return 'active';
    return 'suspended';
  }

  private traducirEstadoEmpresa(estado: 'pendiente' | 'certificada' | 'suspendida'): 'pending' | 'certified' | 'suspended' {
    if (estado === 'pendiente') return 'pending';
    if (estado === 'certificada') return 'certified';
    return 'suspended';
  }

  private traducirVerificacion(estado: 'pendiente' | 'verificado' | 'rechazado'): 'pending' | 'verified' | 'rejected' {
    if (estado === 'pendiente') return 'pending';
    if (estado === 'verificado') return 'verified';
    return 'rejected';
  }
}
