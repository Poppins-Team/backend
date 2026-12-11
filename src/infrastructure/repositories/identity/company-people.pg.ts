import type { Pool } from 'pg';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { CompanyPeople, Manager, StaffChanges, StaffMember } from '../../../domain/identity/repositories/company-people.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Personal y responsables de una empresa (módulo identity, §5.3). Sin `documento_identidad` (RS-15). */
export const MANDATE: Mandate = 'LE';

const STAFF_SELECT = `
  select p.id_personal, p.nombres, p.apellidos, p.correo, p.foto_url, p.id_zona_empresa, z.zona,
         p.estado_cuenta, p.estado_verificacion, p.estado_disponibilidad, p.fecha_creacion
    from public.personal p
    join public.zona_empresa z on z.id_zona_empresa = p.id_zona_empresa`;

interface StaffRow {
  id_personal: string; nombres: string; apellidos: string; correo: string; foto_url: string | null; id_zona_empresa: string; zona: string;
  estado_cuenta: StaffMember['accountStatus']; estado_verificacion: StaffMember['verificationStatus'];
  estado_disponibilidad: StaffMember['availability']; fecha_creacion: Date;
}

const toStaff = (r: StaffRow): StaffMember => ({
  staffId: r.id_personal, firstNames: r.nombres, lastNames: r.apellidos, email: r.correo, photoPath: r.foto_url,
  zoneId: r.id_zona_empresa, zoneName: r.zona, accountStatus: r.estado_cuenta, verificationStatus: r.estado_verificacion,
  availability: r.estado_disponibilidad, createdAt: r.fecha_creacion,
});

export class CompanyPeoplePg extends PgRepository implements CompanyPeople {
  constructor(pool: Pool) {
    super(pool);
  }

  async listStaff(companyId: string): Promise<StaffMember[]> {
    const r = await this.query<StaffRow>(undefined, `${STAFF_SELECT} where z.id_empresa = $1 order by p.apellidos, p.nombres, p.id_personal`, [companyId]);
    return r.rows.map(toStaff);
  }

  async getStaff(companyId: string, staffId: string, tx?: Transaction): Promise<StaffMember | null> {
    const r = await this.query<StaffRow>(tx, `${STAFF_SELECT} where z.id_empresa = $1 and p.id_personal = $2`, [companyId, staffId]);
    return r.rows[0] ? toStaff(r.rows[0]) : null;
  }

  async updateStaff(companyId: string, staffId: string, changes: StaffChanges, tx: Transaction): Promise<'ok' | 'not_found' | 'zone_not_in_company' | 'zone_in_other_company'> {
    if (changes.zoneId !== undefined) {
      const zone = (await this.query<{ id_empresa: string }>(tx, 'select id_empresa from public.zona_empresa where id_zona_empresa = $1', [changes.zoneId])).rows[0];
      if (!zone) return 'zone_not_in_company';
      if (zone.id_empresa !== companyId) return 'zone_in_other_company';
    }
    const r = await this.query(tx,
      `update public.personal p
          set nombres = coalesce($3, p.nombres), apellidos = coalesce($4, p.apellidos),
              id_zona_empresa = coalesce($5, p.id_zona_empresa),
              estado_disponibilidad = coalesce($6::public.estado_disponibilidad_personal, p.estado_disponibilidad)
         from public.zona_empresa z
        where p.id_personal = $2 and z.id_zona_empresa = p.id_zona_empresa and z.id_empresa = $1`,
      [companyId, staffId, changes.firstNames ?? null, changes.lastNames ?? null, changes.zoneId ?? null, changes.availability ?? null]);
    return (r.rowCount ?? 0) > 0 ? 'ok' : 'not_found';
  }

  async markVerificationPending(companyId: string, staffId: string, tx: Transaction): Promise<void> {
    await this.query(tx,
      `update public.personal p set estado_verificacion = 'pendiente'
         from public.zona_empresa z
        where p.id_personal = $2 and z.id_zona_empresa = p.id_zona_empresa and z.id_empresa = $1
          and p.estado_verificacion = 'rechazada'`, [companyId, staffId]);
  }

  async setPhoto(companyId: string, staffId: string, photoPath: string, tx: Transaction): Promise<{ previous: string | null } | null> {
    const current = (await this.query<{ foto_url: string | null }>(tx,
      `select p.foto_url from public.personal p join public.zona_empresa z on z.id_zona_empresa = p.id_zona_empresa
        where p.id_personal = $2 and z.id_empresa = $1 for update of p`, [companyId, staffId])).rows[0];
    if (!current) return null;
    await this.query(tx, 'update public.personal set foto_url = $2 where id_personal = $1', [staffId, photoPath]);
    return { previous: current.foto_url };
  }

  async listManagers(companyId: string): Promise<Manager[]> {
    const r = await this.query<{
      id_responsable: string; nombres: string; apellidos: string; correo: string; telefono: string | null;
      estado_cuenta: Manager['accountStatus']; fecha_invitacion: Date; fecha_activacion: Date | null;
    }>(undefined,
      `select id_responsable, nombres, apellidos, correo, telefono, estado_cuenta, fecha_invitacion, fecha_activacion
         from public.responsable_empresa where id_empresa = $1 order by apellidos, nombres, id_responsable`, [companyId]);
    return r.rows.map((x) => ({
      managerId: x.id_responsable, firstNames: x.nombres, lastNames: x.apellidos, email: x.correo, phone: x.telefono,
      accountStatus: x.estado_cuenta, invitedAt: x.fecha_invitacion, activatedAt: x.fecha_activacion,
    }));
  }
}
