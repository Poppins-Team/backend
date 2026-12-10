import type { Transaction } from '../../common/unit-of-work.js';

/** Direcciones y teléfonos del hogar (módulo identity, mandato **LE**). Todo se filtra por el hogar dueño (RS-07). */
export interface Address {
  addressId: string;
  alias: string | null;
  street: string;
  sector: string;
  city: string;
  isPrimary: boolean;
  /** Pin del hogar o geocodificación del servidor (DC-7); nulos si no hay. Son datos de la dirección (RS-18). */
  latitude: number | null;
  longitude: number | null;
  /** BACKEND-3 G2 (D-4): sector del catálogo; nulo si la dirección es solo texto. */
  sectorId: string | null;
}

export interface AddressInput {
  alias?: string | null;
  street: string;
  sector: string;
  city: string;
  isPrimary?: boolean;
  /** Ambas o ninguna. `null` borra las coordenadas guardadas. */
  latitude?: number | null;
  longitude?: number | null;
  /** D-4: sector del catálogo; `null` quita la referencia (el texto cambió sin sector). */
  sectorId?: string | null;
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
  /** `tx`: dentro de la transacción de una escritura (BACKEND-3 G3: el valor nuevo para la bitácora). */
  getAddress(userId: string, addressId: string, tx?: Transaction): Promise<Address | null>;
  addAddress(userId: string, input: AddressInput, tx: Transaction): Promise<string>;
  /** false si no es del hogar. */
  updateAddress(userId: string, addressId: string, changes: Partial<AddressInput>, tx: Transaction): Promise<boolean>;
  deleteAddress(userId: string, addressId: string, tx: Transaction): Promise<boolean>;
  countAddresses(userId: string, tx: Transaction): Promise<number>;
  /** Quita la marca de principal a todas las direcciones del hogar (antes de marcar otra). */
  clearPrimaryAddress(userId: string, tx: Transaction): Promise<void>;

  listPhones(userId: string): Promise<Phone[]>;
  getPhone(userId: string, phoneId: string, tx?: Transaction): Promise<Phone | null>;
  addPhone(userId: string, input: PhoneInput, tx: Transaction): Promise<string>;
  updatePhone(userId: string, phoneId: string, changes: Partial<PhoneInput>, tx: Transaction): Promise<boolean>;
  deletePhone(userId: string, phoneId: string, tx: Transaction): Promise<boolean>;
  countPhones(userId: string, tx: Transaction): Promise<number>;
  clearPrimaryPhone(userId: string, tx: Transaction): Promise<void>;
}
