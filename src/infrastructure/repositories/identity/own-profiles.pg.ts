import type { Pool } from 'pg';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { OwnProfileChanges, OwnProfiles, OwnProfileView } from '../../../domain/identity/repositories/own-profiles.js';
import { ADMIN_LEVELS, type Role } from '../../../domain/identity/roles.js';
import type { Mandate } from '../../../shared/mandate.js';
import { toEnum } from '../../db/enums.js';
import { PgRepository } from '../pg-repository.js';
import { accountStatusFrom, companyStatusFrom } from './status-mapping.js';

/** Perfil propio: lectura y cambios permitidos (módulo identity, §5.3). */
export const MANDATE: Mandate = 'LE';

interface Row {
  profile_id: string;
  nombres: string;
  apellidos: string;
  correo: string;
  telefono: string | null;
  estado_cuenta?: string;
  company_id?: string;
  nombre_comercial?: string;
  estado_operativo?: string;
  estado_verificacion?: string;
  estado_disponibilidad?: string;
  observaciones?: string | null;
  nivel_permiso?: string;
  fecha_creacion: Date;
}

export class OwnProfilesPg extends PgRepository implements OwnProfiles {
  constructor(pool: Pool) {
    super(pool);
  }

  async get(role: Role, profileId: string): Promise<OwnProfileView | null> {
    switch (role) {
      case 'hogar': {
        const row = (await this.query<Row>(undefined,
          `select u.id_usuario as profile_id, u.nombres, u.apellidos, u.correo, u.estado_cuenta, u.fecha_creacion,
                  (select t.numero from public.telefono_usuario t where t.id_usuario = u.id_usuario and t.es_principal) as telefono
             from public.usuario u where u.id_usuario = $1`, [profileId])).rows[0];
        return row ? { ...this.base(role, row), accountStatus: accountStatusFrom(role, row.estado_cuenta) } : null;
      }
      case 'responsable': {
        const row = (await this.query<Row>(undefined,
          `select r.id_responsable as profile_id, r.nombres, r.apellidos, r.correo, r.telefono, r.estado_cuenta, r.fecha_creacion,
                  e.id_empresa as company_id, e.nombre_comercial, e.estado_operativo
             from public.responsable_empresa r join public.empresa e on e.id_empresa = r.id_empresa
            where r.id_responsable = $1`, [profileId])).rows[0];
        return row ? { ...this.base(role, row), accountStatus: accountStatusFrom(role, row.estado_cuenta), company: this.company(row) } : null;
      }
      case 'personal': {
        const row = (await this.query<Row>(undefined,
          `select p.id_personal as profile_id, p.nombres, p.apellidos, p.correo, p.estado_cuenta, p.estado_verificacion, p.estado_disponibilidad::text, p.fecha_creacion,
                  (select v.observaciones from public.verificacion_personal v where v.id_personal = p.id_personal and v.estado_verificacion <> 'pendiente'
                    order by v.fecha_decision desc nulls last, v.fecha_envio desc limit 1) as observaciones,
                  e.id_empresa as company_id, e.nombre_comercial, e.estado_operativo,
                  (select t.numero from public.telefono_personal t where t.id_personal = p.id_personal and t.es_principal) as telefono
             from public.personal p
             join public.zona_empresa z on z.id_zona_empresa = p.id_zona_empresa
             join public.empresa e on e.id_empresa = z.id_empresa
            where p.id_personal = $1`, [profileId])).rows[0];
        if (!row) return null;
        const v = toEnum(row.estado_verificacion, ['pendiente', 'aprobada', 'rechazada'] as const, 'estado_verificacion');
        return {
          ...this.base(role, row), accountStatus: accountStatusFrom(role, row.estado_cuenta), company: this.company(row),
          verificationStatus: v === 'pendiente' ? 'pending' : v === 'aprobada' ? 'verified' : 'rejected',
          ...(row.estado_disponibilidad ? { availability: toEnum(row.estado_disponibilidad, ['disponible', 'no_disponible', 'vacaciones'] as const, 'estado_disponibilidad') } : {}),
          ...(v === 'rechazada' && row.observaciones ? { verificationNotes: row.observaciones } : {}),
        };
      }
      case 'administrador': {
        const row = (await this.query<Row>(undefined,
          `select id_administrador as profile_id, nombres, apellidos, correo, null::text as telefono, nivel_permiso, fecha_creacion
             from public.administrador where id_administrador = $1`, [profileId])).rows[0];
        return row ? { ...this.base(role, row), accountStatus: 'active', level: toEnum(row.nivel_permiso, ADMIN_LEVELS, 'nivel_permiso_admin') } : null;
      }
    }
  }

  async update(role: Role, profileId: string, changes: OwnProfileChanges, tx: Transaction): Promise<void> {
    if (changes.firstNames !== undefined || changes.lastNames !== undefined) {
      // Una sentencia explícita por tabla: el escáner de mandato (A3) ve a qué tabla escribe cada una.
      const names = [profileId, changes.firstNames ?? null, changes.lastNames ?? null];
      switch (role) {
        case 'hogar':
          await this.query(tx, 'update public.usuario set nombres = coalesce($2, nombres), apellidos = coalesce($3, apellidos) where id_usuario = $1', names);
          break;
        case 'responsable':
          await this.query(tx, 'update public.responsable_empresa set nombres = coalesce($2, nombres), apellidos = coalesce($3, apellidos) where id_responsable = $1', names);
          break;
        case 'personal':
          await this.query(tx, 'update public.personal set nombres = coalesce($2, nombres), apellidos = coalesce($3, apellidos) where id_personal = $1', names);
          break;
        case 'administrador':
          await this.query(tx, 'update public.administrador set nombres = coalesce($2, nombres), apellidos = coalesce($3, apellidos) where id_administrador = $1', names);
          break;
      }
    }
    if (changes.phone === undefined) return;
    if (role === 'responsable') {
      await this.query(tx, 'update public.responsable_empresa set telefono = $2 where id_responsable = $1', [profileId, changes.phone]);
    } else if (role === 'hogar') {
      await this.query(tx, 'delete from public.telefono_usuario where id_usuario = $1 and es_principal', [profileId]);
      if (changes.phone !== null) {
        await this.query(tx,
          `insert into public.telefono_usuario (id_usuario, numero, tipo_telefono, es_principal) values ($1, $2, 'movil', true)`, [profileId, changes.phone]);
      }
    } else if (role === 'personal') {
      await this.query(tx, 'delete from public.telefono_personal where id_personal = $1 and es_principal', [profileId]);
      if (changes.phone !== null) {
        await this.query(tx,
          `insert into public.telefono_personal (id_personal, numero, tipo_telefono, es_principal) values ($1, $2, 'movil', true)`, [profileId, changes.phone]);
      }
    }
  }

  private base(role: Role, row: Row) {
    return { role, profileId: row.profile_id, firstNames: row.nombres, lastNames: row.apellidos, email: row.correo, phone: row.telefono, createdAt: row.fecha_creacion };
  }

  private company(row: Row) {
    return { companyId: row.company_id!, tradeName: row.nombre_comercial!, status: companyStatusFrom(row.estado_operativo) };
  }
}
