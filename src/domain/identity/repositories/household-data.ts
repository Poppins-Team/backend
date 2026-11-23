import type { Transaccion } from '../../common/unit-of-work.js';

/** Direcciones y teléfonos del hogar (módulo identity, mandato **LE**). Todo se filtra por el hogar dueño (RS-07). */
export interface Address {
  addressId: string;
  alias: string | null;
  street: string;
  sector: string;
  city: string;
  isPrimary: boolean;
}

export interface AddressInput {
  alias?: string | null;
  street: string;
  sector: string;
  city: string;
  isPrimary?: boolean;
}

export type PhoneType = 'movil' | 'casa' | 'trabajo';

export interface Phone {
  phoneId: string;
  number: string;
  type: PhoneType;
  isPrimary: boolean;
}

export interface PhoneInput {
  number: string;
  type: PhoneType;
  isPrimary?: boolean;
}

export interface HouseholdData {
  listAddresses(userId: string): Promise<Address[]>;
  getAddress(userId: string, addressId: string): Promise<Address | null>;
  addAddress(userId: string, input: AddressInput, tx: Transaccion): Promise<string>;
  /** false si no es del hogar. */
  updateAddress(userId: string, addressId: string, changes: Partial<AddressInput>, tx: Transaccion): Promise<boolean>;
  deleteAddress(userId: string, addressId: string, tx: Transaccion): Promise<boolean>;
  countAddresses(userId: string, tx: Transaccion): Promise<number>;
  /** Quita la marca de principal a todas las direcciones del hogar (antes de marcar otra). */
  clearPrimaryAddress(userId: string, tx: Transaccion): Promise<void>;

  listPhones(userId: string): Promise<Phone[]>;
  getPhone(userId: string, phoneId: string): Promise<Phone | null>;
  addPhone(userId: string, input: PhoneInput, tx: Transaccion): Promise<string>;
  updatePhone(userId: string, phoneId: string, changes: Partial<PhoneInput>, tx: Transaccion): Promise<boolean>;
  deletePhone(userId: string, phoneId: string, tx: Transaccion): Promise<boolean>;
  countPhones(userId: string, tx: Transaccion): Promise<number>;
  clearPrimaryPhone(userId: string, tx: Transaccion): Promise<void>;
}
