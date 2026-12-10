import type { Pool } from 'pg';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { Address, AddressInput, HouseholdData, Phone, PhoneInput, PhoneType } from '../../../domain/identity/repositories/household-data.js';
import type { Mandate } from '../../../shared/mandate.js';
import { toCoordinate } from '../../db/coordinates-pg.js';
import { PgRepository } from '../pg-repository.js';

/** Direcciones y teléfonos del hogar (módulo identity, §5.3). Toda consulta lleva `id_usuario` (RS-07). */
export const MANDATE: Mandate = 'LE';

interface AddressRow { id_direccion: string; alias: string | null; calle: string; sector: string; ciudad: string; es_principal: boolean; latitud: string | null; longitud: string | null; id_sector: string | null }
interface PhoneRow { id_telefono_usuario: string; numero: string; tipo_telefono: PhoneType; es_principal: boolean }

const toAddress = (r: AddressRow): Address => ({ addressId: r.id_direccion, alias: r.alias, street: r.calle, sector: r.sector, city: r.ciudad, isPrimary: r.es_principal, latitude: toCoordinate(r.latitud), longitude: toCoordinate(r.longitud), sectorId: r.id_sector });
const toPhone = (r: PhoneRow): Phone => ({ phoneId: r.id_telefono_usuario, number: r.numero, type: r.tipo_telefono, isPrimary: r.es_principal });

const ADDRESS_COLUMNS = 'id_direccion, alias, calle, sector, ciudad, es_principal, latitud, longitud, id_sector';
const PHONE_COLUMNS = 'id_telefono_usuario, numero, tipo_telefono, es_principal';

export class HouseholdDataPg extends PgRepository implements HouseholdData {
  constructor(pool: Pool) {
    super(pool);
  }

  async listAddresses(userId: string): Promise<Address[]> {
    const r = await this.query<AddressRow>(undefined,
      `select ${ADDRESS_COLUMNS} from public.direccion where id_usuario = $1 order by es_principal desc, fecha_creacion, id_direccion`, [userId]);
    return r.rows.map(toAddress);
  }

  async getAddress(userId: string, addressId: string, tx?: Transaction): Promise<Address | null> {
    const r = await this.query<AddressRow>(tx,
      `select ${ADDRESS_COLUMNS} from public.direccion where id_usuario = $1 and id_direccion = $2`, [userId, addressId]);
    return r.rows[0] ? toAddress(r.rows[0]) : null;
  }

  async addAddress(userId: string, a: AddressInput, tx: Transaction): Promise<string> {
    const r = await this.query<{ id: string }>(tx,
      `insert into public.direccion (id_usuario, alias, calle, sector, ciudad, es_principal, latitud, longitud, id_sector)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id_direccion as id`,
      [userId, a.alias ?? null, a.street, a.sector, a.city, a.isPrimary ?? false, a.latitude ?? null, a.longitude ?? null, a.sectorId ?? null]);
    return r.rows[0]!.id;
  }

  async updateAddress(userId: string, addressId: string, c: Partial<AddressInput>, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.direccion
          set alias = case when $3 then $4 else alias end,
              calle = coalesce($5, calle), sector = coalesce($6, sector), ciudad = coalesce($7, ciudad),
              es_principal = coalesce($8, es_principal),
              latitud = case when $9 then $10::numeric else latitud end,
              longitud = case when $9 then $11::numeric else longitud end,
              id_sector = case when $12 then $13::uuid else id_sector end
        where id_usuario = $1 and id_direccion = $2`,
      [userId, addressId, c.alias !== undefined, c.alias ?? null, c.street ?? null, c.sector ?? null, c.city ?? null, c.isPrimary ?? null,
        c.latitude !== undefined, c.latitude ?? null, c.longitude ?? null, c.sectorId !== undefined, c.sectorId ?? null]);
    return (r.rowCount ?? 0) > 0;
  }

  async deleteAddress(userId: string, addressId: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx, 'delete from public.direccion where id_usuario = $1 and id_direccion = $2', [userId, addressId]);
    return (r.rowCount ?? 0) > 0;
  }

  async countAddresses(userId: string, tx: Transaction): Promise<number> {
    const r = await this.query<{ n: number }>(tx, 'select count(*)::int as n from public.direccion where id_usuario = $1', [userId]);
    return r.rows[0]?.n ?? 0;
  }

  async clearPrimaryAddress(userId: string, tx: Transaction): Promise<void> {
    await this.query(tx, 'update public.direccion set es_principal = false where id_usuario = $1 and es_principal', [userId]);
  }

  async listPhones(userId: string): Promise<Phone[]> {
    const r = await this.query<PhoneRow>(undefined,
      `select ${PHONE_COLUMNS} from public.telefono_usuario where id_usuario = $1 order by es_principal desc, fecha_creacion, id_telefono_usuario`, [userId]);
    return r.rows.map(toPhone);
  }

  async getPhone(userId: string, phoneId: string, tx?: Transaction): Promise<Phone | null> {
    const r = await this.query<PhoneRow>(tx,
      `select ${PHONE_COLUMNS} from public.telefono_usuario where id_usuario = $1 and id_telefono_usuario = $2`, [userId, phoneId]);
    return r.rows[0] ? toPhone(r.rows[0]) : null;
  }

  async addPhone(userId: string, p: PhoneInput, tx: Transaction): Promise<string> {
    const r = await this.query<{ id: string }>(tx,
      `insert into public.telefono_usuario (id_usuario, numero, tipo_telefono, es_principal)
       values ($1, $2, $3::public.tipo_telefono, $4) returning id_telefono_usuario as id`,
      [userId, p.number, p.type, p.isPrimary ?? false]);
    return r.rows[0]!.id;
  }

  async updatePhone(userId: string, phoneId: string, c: Partial<PhoneInput>, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.telefono_usuario
          set numero = coalesce($3, numero), tipo_telefono = coalesce($4::public.tipo_telefono, tipo_telefono),
              es_principal = coalesce($5, es_principal)
        where id_usuario = $1 and id_telefono_usuario = $2`,
      [userId, phoneId, c.number ?? null, c.type ?? null, c.isPrimary ?? null]);
    return (r.rowCount ?? 0) > 0;
  }

  async deletePhone(userId: string, phoneId: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx, 'delete from public.telefono_usuario where id_usuario = $1 and id_telefono_usuario = $2', [userId, phoneId]);
    return (r.rowCount ?? 0) > 0;
  }

  async countPhones(userId: string, tx: Transaction): Promise<number> {
    const r = await this.query<{ n: number }>(tx, 'select count(*)::int as n from public.telefono_usuario where id_usuario = $1', [userId]);
    return r.rows[0]?.n ?? 0;
  }

  async clearPrimaryPhone(userId: string, tx: Transaction): Promise<void> {
    await this.query(tx, 'update public.telefono_usuario set es_principal = false where id_usuario = $1 and es_principal', [userId]);
  }
}
