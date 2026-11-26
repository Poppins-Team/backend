import type { Pool } from 'pg';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { AccountRecord, Accounts, ConsentRecord, NewProfile } from '../../../domain/identity/repositories/accounts.js';
import { NIVELES_ADMIN, type NivelAdmin, type Rol } from '../../../domain/identity/roles.js';
import { ErrorValidacion } from '../../../shared/errors.js';
import type { Mandato } from '../../../shared/mandate.js';
import { aEnum } from '../../db/enums.js';
import { RepositorioPg } from '../pg-repository.js';
import { accountStatusFrom, accountStatusTo, companyStatusFrom } from './status-mapping.js';

/** Lectura-escritura de los perfiles y del consentimiento (módulo identity, §5.3). */
export const MANDATO: Mandato = 'LE';

/** Texto de anonimización (D-22). */
const DELETED_NAME = 'Usuario eliminado';

interface Row {
  profile_id: string;
  auth_id: string | null;
  correo: string;
  estado_cuenta?: string;
  estado_operativo?: string;
  company_id?: string;
  nivel_permiso?: string;
}

export class AccountsPg extends RepositorioPg implements Accounts {
  constructor(pool: Pool) {
    super(pool);
  }

  async find(role: Rol, profileId: string, tx?: Transaccion): Promise<AccountRecord | null> {
    switch (role) {
      case 'hogar': {
        const row = (await this.consultar<Row>(tx,
          `select id_usuario as profile_id, id_auth as auth_id, correo, estado_cuenta
             from public.usuario where id_usuario = $1`, [profileId])).rows[0];
        return row ? { role, profileId: row.profile_id, authId: row.auth_id, email: row.correo, accountStatus: accountStatusFrom(role, row.estado_cuenta) } : null;
      }
      case 'responsable': {
        const row = (await this.consultar<Row>(tx,
          `select r.id_responsable as profile_id, r.id_auth as auth_id, r.correo, r.estado_cuenta,
                  r.id_empresa as company_id, e.estado_operativo
             from public.responsable_empresa r join public.empresa e on e.id_empresa = r.id_empresa
            where r.id_responsable = $1`, [profileId])).rows[0];
        return row ? {
          role, profileId: row.profile_id, authId: row.auth_id, email: row.correo, accountStatus: accountStatusFrom(role, row.estado_cuenta),
          companyId: row.company_id!, companyStatus: companyStatusFrom(row.estado_operativo),
        } : null;
      }
      case 'personal': {
        const row = (await this.consultar<Row>(tx,
          `select p.id_personal as profile_id, p.id_auth as auth_id, p.correo, p.estado_cuenta,
                  z.id_empresa as company_id, e.estado_operativo
             from public.personal p
             join public.zona_empresa z on z.id_zona_empresa = p.id_zona_empresa
             join public.empresa e on e.id_empresa = z.id_empresa
            where p.id_personal = $1`, [profileId])).rows[0];
        return row ? {
          role, profileId: row.profile_id, authId: row.auth_id, email: row.correo, accountStatus: accountStatusFrom(role, row.estado_cuenta),
          companyId: row.company_id!, companyStatus: companyStatusFrom(row.estado_operativo),
        } : null;
      }
      case 'administrador': {
        const row = (await this.consultar<Row>(tx,
          `select id_administrador as profile_id, id_auth as auth_id, correo, nivel_permiso
             from public.administrador where id_administrador = $1`, [profileId])).rows[0];
        return row ? {
          role, profileId: row.profile_id, authId: row.auth_id, email: row.correo, accountStatus: 'active',
          level: aEnum(row.nivel_permiso, NIVELES_ADMIN, 'nivel_permiso_admin'),
        } : null;
      }
    }
  }

  async insertProfile(p: NewProfile, tx: Transaccion): Promise<void> {
    switch (p.role) {
      case 'hogar':
        await this.consultar(tx,
          `insert into public.usuario (id_usuario, id_auth, nombres, apellidos, correo) values ($1, $2, $3, $4, $5)`,
          [p.profileId, p.authId, p.firstNames, p.lastNames, p.email]);
        if (p.phone) {
          await this.consultar(tx,
            `insert into public.telefono_usuario (id_usuario, numero, tipo_telefono, es_principal) values ($1, $2, 'movil', true)`,
            [p.profileId, p.phone]);
        }
        return;
      case 'responsable':
        // Todo responsable nace invitado (D-30): el de una empresa autoregistrada y el que invita otro responsable.
        await this.consultar(tx,
          `insert into public.responsable_empresa (id_responsable, id_empresa, id_auth, nombres, apellidos, correo, telefono, estado_cuenta)
           values ($1, $2, $3, $4, $5, $6, $7, 'invitado')`,
          [p.profileId, p.companyId, p.authId, p.firstNames, p.lastNames, p.email, p.phone ?? null]);
        return;
      case 'personal': {
        // La zona debe ser de la empresa del responsable que lo crea; el personal nace pendiente de verificación.
        const r = await this.consultar(tx,
          `insert into public.personal (id_personal, id_zona_empresa, id_auth, nombres, apellidos, correo)
           select $1, z.id_zona_empresa, $3, $4, $5, $6
             from public.zona_empresa z
            where z.id_zona_empresa = $2 and z.id_empresa = $7`,
          [p.profileId, p.zoneId, p.authId, p.firstNames, p.lastNames, p.email, p.companyId]);
        if ((r.rowCount ?? 0) === 0) throw new ErrorValidacion('La zona no pertenece a la empresa', undefined, 'zona_invalida');
        return;
      }
      case 'administrador':
        await this.consultar(tx,
          `insert into public.administrador (id_administrador, id_auth, nombres, apellidos, correo, nivel_permiso)
           values ($1, $2, $3, $4, $5, $6::public.nivel_permiso_admin)`,
          [p.profileId, p.authId, p.firstNames, p.lastNames, p.email, p.level]);
        return;
    }
  }

  async updateEmail(role: Rol, profileId: string, email: string, tx: Transaccion): Promise<void> {
    switch (role) {
      case 'hogar':
        await this.consultar(tx, 'update public.usuario set correo = $2 where id_usuario = $1', [profileId, email]);
        return;
      case 'responsable':
        await this.consultar(tx, 'update public.responsable_empresa set correo = $2 where id_responsable = $1', [profileId, email]);
        return;
      case 'personal':
        await this.consultar(tx, 'update public.personal set correo = $2 where id_personal = $1', [profileId, email]);
        return;
      case 'administrador':
        await this.consultar(tx, 'update public.administrador set correo = $2 where id_administrador = $1', [profileId, email]);
        return;
    }
  }

  async setAccountStatus(role: Exclude<Rol, 'administrador'>, profileId: string, status: 'active' | 'suspended', tx: Transaccion): Promise<void> {
    const value = accountStatusTo(role, status);
    switch (role) {
      case 'hogar':
        await this.consultar(tx, 'update public.usuario set estado_cuenta = $2::public.estado_cuenta_usuario where id_usuario = $1', [profileId, value]);
        return;
      case 'responsable':
        await this.consultar(tx,
          `update public.responsable_empresa
              set estado_cuenta = $2::public.estado_cuenta_responsable,
                  fecha_activacion = case when $2 = 'activo' then coalesce(fecha_activacion, now()) else fecha_activacion end
            where id_responsable = $1`, [profileId, value]);
        return;
      case 'personal':
        await this.consultar(tx, 'update public.personal set estado_cuenta = $2::public.estado_cuenta_personal where id_personal = $1', [profileId, value]);
        return;
    }
  }

  async countOtherActiveManagers(companyId: string, exceptManagerId: string, tx?: Transaccion): Promise<number> {
    const r = await this.consultar<{ n: number }>(tx,
      `select count(*)::int as n from public.responsable_empresa
        where id_empresa = $1 and estado_cuenta = 'activo' and id_responsable <> $2`, [companyId, exceptManagerId]);
    return r.rows[0]?.n ?? 0;
  }

  async delete(role: Rol, profileId: string, tx: Transaccion): Promise<void> {
    // Teléfonos, direcciones, preferencias y datos propios se van en cascada con el perfil.
    switch (role) {
      case 'hogar':
        await this.consultar(tx, 'delete from public.usuario where id_usuario = $1', [profileId]);
        return;
      case 'responsable':
        await this.consultar(tx, 'delete from public.responsable_empresa where id_responsable = $1', [profileId]);
        return;
      case 'personal':
        await this.consultar(tx, 'delete from public.personal where id_personal = $1', [profileId]);
        return;
      case 'administrador':
        await this.consultar(tx, 'delete from public.administrador where id_administrador = $1', [profileId]);
        return;
    }
  }

  async anonymize(role: Rol, profileId: string, tx: Transaccion): Promise<void> {
    // D-22: se conservan las filas de negocio (reservas, pagos, tickets); se borran los datos personales.
    switch (role) {
      case 'hogar':
        await this.consultar(tx, 'delete from public.telefono_usuario where id_usuario = $1', [profileId]);
        await this.consultar(tx, 'delete from public.direccion where id_usuario = $1', [profileId]);
        await this.consultar(tx,
          `update public.usuario
              set nombres = $2, apellidos = '', correo = 'eliminado+' || id_usuario || '@poppins.invalid',
                  documento_identidad = null, foto_url = null, estado_cuenta = 'suspendida'
            where id_usuario = $1`, [profileId, DELETED_NAME]);
        return;
      case 'responsable':
        await this.consultar(tx,
          `update public.responsable_empresa
              set nombres = $2, apellidos = '', correo = 'eliminado+' || id_responsable || '@poppins.invalid',
                  telefono = null, estado_cuenta = 'suspendido'
            where id_responsable = $1`, [profileId, DELETED_NAME]);
        return;
      case 'personal':
        await this.consultar(tx, 'delete from public.telefono_personal where id_personal = $1', [profileId]);
        await this.consultar(tx,
          `update public.personal
              set nombres = $2, apellidos = '', correo = 'eliminado+' || id_personal || '@poppins.invalid',
                  documento_identidad = null, foto_url = null, estado_cuenta = 'suspendida'
            where id_personal = $1`, [profileId, DELETED_NAME]);
        return;
      case 'administrador':
        await this.consultar(tx,
          `update public.administrador
              set nombres = $2, apellidos = '', correo = 'eliminado+' || id_administrador || '@poppins.invalid'
            where id_administrador = $1`, [profileId, DELETED_NAME]);
        return;
    }
  }

  async recordConsent(c: ConsentRecord, tx: Transaccion): Promise<void> {
    await this.consultar(tx,
      `insert into interno.consentimiento (id_auth, rol, version_politica, canal, ip) values ($1, $2, $3, $4, $5::inet)`,
      [c.authId, c.role, c.policyVersion, c.channel, c.ip ?? null]);
  }

  async setAdminLevel(adminId: string, level: NivelAdmin, tx: Transaccion): Promise<void> {
    await this.consultar(tx,
      'update public.administrador set nivel_permiso = $2::public.nivel_permiso_admin where id_administrador = $1', [adminId, level]);
  }

  async countOtherSuperadmins(exceptAdminId: string, tx: Transaccion): Promise<number> {
    const r = await this.consultar<{ id_administrador: string }>(tx,
      "select id_administrador from public.administrador where nivel_permiso = 'superadmin' for update", []);
    return r.rows.filter((x) => x.id_administrador !== exceptAdminId).length;
  }
}
