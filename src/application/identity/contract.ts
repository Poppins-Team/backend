import type { Transaction } from '../../domain/common/unit-of-work.js';
import type { ActorContext } from '../../domain/identity/actor.js';
import type { AccessRequirement } from '../../domain/identity/authorization.js';
import type { AuthLevel, GeoPoint, SuggestedAddress } from '../../domain/identity/ports.js';
import type { AdminLevel, Role } from '../../domain/identity/roles.js';
import type { OwnProfileChanges, OwnProfileView } from '../../domain/identity/repositories/own-profiles.js';
import type { Address, AddressInput, Phone, PhoneInput } from '../../domain/identity/repositories/household-data.js';
import type { CompanyDocumentType } from '../administration/contract.js';
import type { OnBehalf } from '../../domain/administration/on-behalf.js';
import type { PaymentMethod } from '../payments/contract.js';
export type { OnBehalf };
import type { AdminAccountDetail, AdminAccountFilter, AdminAccountSummary } from '../../domain/identity/repositories/account-queries.js';
export type { CompanyDocumentType, OwnProfileChanges, OwnProfileView };
/** Límite por archivo subido (D-8), para la capa HTTP. */
export { MAX_UPLOAD_BYTES } from '../../domain/common/file-inspector.js';
export type { AccessRequirement, ActorContext };
export type { AccessMethod, AdminCapability, RouteGate, RouteRole } from '../../domain/identity/authorization.js';
/** Niveles de administrador de cada capacidad (§6.4), para declarar las rutas de /admin. */
export { levelsFor, capabilitiesOf } from '../../domain/identity/authorization.js';

/** Resultado de autenticar: un actor con perfil, o una credencial válida todavía sin rol (D-33, Google). */
export type AuthenticationResult =
  | { kind: 'actor'; actor: ActorContext }
  | { kind: 'unregistered'; authId: string; aal: AuthLevel };

export type Authenticate = (token: string) => Promise<AuthenticationResult>;
/** Lanza NoAutenticado si el token ya no está respaldado por una sesión activa en Auth (RS-04). */
export type CheckActiveSession = (token: string) => Promise<void>;

/**
 * Autoriza a un actor para una ruta (CP2.2): rol, nivel, aal2 y puertas de estado. Lanza Prohibido (403) si no puede.
 * Devuelve el contexto del actor, actualizado si se activó un responsable invitado (D-30).
 */
export type Authorize = (actor: ActorContext, requirement: AccessRequirement) => Promise<ActorContext>;

/** Referencia a una cuenta: rol y id de su fila de perfil. */
export interface AccountRef {
  role: Role;
  profileId: string;
}

export interface CreateAccountInput {
  role: Role;
  email: string;
  /** BACKEND-3 D-1: sin contraseña (solo un administrador); la persona la fija con el correo de recuperación. */
  password?: string;
  firstNames: string;
  lastNames: string;
  /** Versión de la política de privacidad aceptada: sin consentimiento no hay cuenta (RN-14). */
  policyVersion: string;
  /** Administrador nuevo. */
  level?: AdminLevel;
  /** Personal nuevo: su zona de cobertura en la empresa del responsable. */
  zoneId?: string;
  /** Hogar: teléfono principal. */
  phone?: string;
  /** BACKEND-3 G4 y G5: la empresa del responsable o del personal que crea un administrador. */
  companyId?: string;
  /** BACKEND-3 §3.4: el motivo del administrador; con él, la bitácora guarda también los datos de la cuenta nueva. */
  reason?: string;
  /**
   * Trabajo de otros módulos que debe quedar en la MISMA transacción que el perfil (por ejemplo, las categorías, los
   * horarios y la verificación del personal, CP4.2). Si falla, no queda ni perfil ni credencial (compensación).
   */
  withinTransaction?: (tx: Transaction, profileId: string) => Promise<void>;
  /**
   * BACKEND-3 G4: lo que debe existir antes del perfil, en la misma transacción (la empresa nueva de su responsable
   * principal). Si falla, no queda ni perfil ni credencial.
   */
  beforeProfile?: (tx: Transaction) => Promise<void>;
}

/** BACKEND-3 G5: la empresa de un personal (la de su zona), o null si no existe. */
export type StaffCompany = (staffId: string) => Promise<string | null>;

export interface CredentialChanges {
  email?: string;
  password?: string;
}

/** Servicio de cuentas (CP2.3): jerarquía de §6.2 y comportamiento de §6.3. */
export interface AccountService {
  /** `passwordSetupSent` solo en una cuenta sin contraseña (D-1): si Auth envió el correo para fijarla. */
  create(actor: ActorContext, input: CreateAccountInput): Promise<{ authId: string; profileId: string; passwordSetupSent?: boolean }>;
  /** `PATCH /yo/credenciales`: el propio correo o contraseña, cualquier rol activo. */
  updateOwnCredentials(actor: ActorContext, accessToken: string, changes: CredentialChanges): Promise<void>;
  /** `reason` (BACKEND-3 §3.4): el motivo del administrador; la bitácora guarda el correo anterior y el nuevo, nunca la contraseña. */
  editCredentials(actor: ActorContext, target: AccountRef, changes: CredentialChanges, reason?: string): Promise<void>;
  /**
   * Un personal con reservas `confirmada`, `en_camino` o `en_ejecucion` no se suspende ni se elimina: 409
   * `staff_has_assignments` con la lista (DEC-05). Solo un administrador puede mandar `force`: las `confirmada` quedan
   * marcadas para revisión y se avisa al responsable.
   */
  suspend(actor: ActorContext, target: AccountRef, options?: { force?: boolean }): Promise<void>;
  reactivate(actor: ActorContext, target: AccountRef): Promise<void>;
  /** D-22: borra si no hay historial; si lo hay, anonimiza y suspende. Siempre borra la credencial. */
  remove(actor: ActorContext, target: AccountRef, options?: { force?: boolean }): Promise<{ outcome: 'deleted' | 'anonymized' }>;
  /** `POST /yo/cerrar-sesiones` (RS-03). */
  closeSessions(actor: ActorContext, accessToken: string, scope: 'global' | 'otras'): Promise<void>;
  /**
   * CP6.2, solo superadmin: cambia el nivel de un administrador. Nunca sube a superadmin (§6.2). Un superadmin solo
   * se degrada a sí mismo y nunca si es el último (409 `ultimo_superadmin`).
   */
  changeAdminLevel(actor: ActorContext, adminId: string, level: Exclude<AdminLevel, 'superadmin'>): Promise<void>;
}

/** Datos de una persona que se registra a sí misma. Sin versión de política no hay cuenta (RN-14). */
export interface PersonRegistration {
  firstNames: string;
  lastNames: string;
  phone?: string;
  policyVersion: string;
}

export interface HouseholdRegistration extends PersonRegistration {
  email: string;
  password: string;
}

export interface CompanyRegistration {
  company: {
    legalName: string;
    tradeName: string;
    rnc: string;
    businessEmail: string;
    phone: string;
    fiscalAddress: string;
    description?: string;
  };
  /** BACKEND-3 G2 (D-4): texto libre (zona y provincia) o `sectorId` del catálogo. */
  zones: readonly { zone?: string; province?: string; sectorId?: string }[];
  manager: HouseholdRegistration;
}

/** Documento subido con el registro de empresa; el contenido se inspecciona antes de guardarse (D-10). */
export interface UploadedDocument {
  type: CompanyDocumentType;
  content: Buffer;
}

/** Metadatos de la petición que quedan en el consentimiento. */
export interface RequestMeta {
  ip: string | null;
}

/** Registro (CP2.4). */
export interface RegistrationService {
  /** `POST /registro/hogar`: credencial, `usuario`, teléfono y consentimiento. */
  registerHousehold(input: HouseholdRegistration, meta: RequestMeta): Promise<{ profileId: string }>;
  /** `POST /registro/hogar/completar`: una credencial de Google sin rol pasa a hogar (D-33). */
  completeGoogleHousehold(authId: string, input: PersonRegistration, meta: RequestMeta): Promise<{ profileId: string }>;
  /** `POST /registro/empresa`: empresa pendiente, zonas, responsable invitado, verificación con documentos (D-30). */
  registerCompany(input: CompanyRegistration, documents: readonly UploadedDocument[], meta: RequestMeta): Promise<{ companyId: string; managerId: string }>;
}

/** Perfil propio (CP2.4). */
export interface ProfileService {
  getOwn(actor: ActorContext): Promise<OwnProfileView>;
  updateOwn(actor: ActorContext, changes: OwnProfileChanges): Promise<OwnProfileView>;
  /**
   * BACKEND-3 G3 a G5 (§3.1): el administrador cambia nombres, apellidos y teléfono de un hogar, un responsable o un
   * personal con el mismo camino que `updateOwn`; deja la bitácora con el valor anterior, el nuevo y el motivo.
   */
  updateOnBehalf(actor: ActorContext, role: 'hogar' | 'responsable' | 'personal', onBehalf: OnBehalf, changes: OwnProfileChanges): Promise<OwnProfileView>;
  /** `POST /yo/consentimiento`: acepta una versión nueva de la política. */
  acceptPolicy(actor: ActorContext, policyVersion: string, meta: RequestMeta): Promise<void>;
  /** `POST /yo/solicitud-supresion` (D-39): abre un ticket tipo `otro` para que operaciones ejecute la eliminación. */
  requestErasure(actor: ActorContext, reason: string | undefined): Promise<{ ticketCode: string }>;
}

export type { Address, AddressInput, Phone, PhoneInput, PhoneType } from '../../domain/identity/repositories/household-data.js';
/** Una dirección nueva (BACKEND-3 G2, D-4): `sector` puede faltar si llega `sectorId`. */
export type NewAddress = Omit<AddressInput, 'sector'> & { sector?: string };

export type {
  AccountIncident, AccountTicket, AdminAccountDetail, AdminAccountState, AdminAccountSummary,
} from '../../domain/identity/repositories/account-queries.js';

/**
 * Cuentas y administradores desde /admin (CP6.2). Toda escritura pasa por el servicio de cuentas: jerarquía de §6.2,
 * compensación con Auth y bitácora.
 */
export interface AdminAccountsService {
  list(actor: ActorContext, q: AdminAccountFilter & { page?: number; limit?: number }): Promise<{ items: AdminAccountSummary[]; page: number; limit: number; total: number }>;
  get(actor: ActorContext, role: Role, profileId: string): Promise<AdminAccountDetail>;
  suspend(actor: ActorContext, role: Role, profileId: string, options?: { force?: boolean }): Promise<AdminAccountDetail>;
  reactivate(actor: ActorContext, role: Role, profileId: string): Promise<AdminAccountDetail>;
  editCredentials(actor: ActorContext, role: Role, profileId: string, changes: CredentialChanges): Promise<void>;
  remove(actor: ActorContext, role: Role, profileId: string, options?: { force?: boolean }): Promise<{ outcome: 'deleted' | 'anonymized' }>;
  createAdmin(actor: ActorContext, input: Omit<CreateAccountInput, 'role' | 'zoneId' | 'withinTransaction' | 'level'> & { level: Exclude<AdminLevel, 'superadmin'> }): Promise<AdminAccountDetail>;
  changeAdminLevel(actor: ActorContext, adminId: string, level: Exclude<AdminLevel, 'superadmin'>): Promise<AdminAccountDetail>;
}

/** Datos de un hogar que da de alta el administrador (BACKEND-3 G3, D-1): sin contraseña. */
export interface AdminNewHousehold {
  firstNames: string;
  lastNames: string;
  email: string;
  phone?: string;
  policyVersion: string;
}

/** Cambios del administrador a un hogar (G3.2). El correo va por el cambio de credenciales. */
export interface AdminHouseholdChanges extends OwnProfileChanges {
  email?: string;
}

/**
 * BACKEND-3 G3: gestión de hogares desde /admin (`manage_households`). Cada escritura lleva el motivo (§3.4) y usa los
 * mismos casos de uso que el hogar (§3.1). Un hogar inexistente es 404 `account_not_found`.
 */
export interface AdminHouseholdsService {
  /** `passwordSetupSent`: si Auth envió el correo para fijar la contraseña (si no, la persona lo pide con "olvidé mi contraseña"). */
  create(actor: ActorContext, input: AdminNewHousehold, reason: string): Promise<{ detail: AdminAccountDetail; passwordSetupSent: boolean }>;
  update(actor: ActorContext, householdId: string, changes: AdminHouseholdChanges, reason: string): Promise<AdminAccountDetail>;
  listAddresses(actor: ActorContext, householdId: string): Promise<Address[]>;
  addAddress(actor: ActorContext, householdId: string, input: NewAddress, reason: string): Promise<Address>;
  updateAddress(actor: ActorContext, householdId: string, addressId: string, changes: Partial<AddressInput>, reason: string): Promise<Address>;
  deleteAddress(actor: ActorContext, householdId: string, addressId: string, reason: string): Promise<void>;
  listPhones(actor: ActorContext, householdId: string): Promise<Phone[]>;
  addPhone(actor: ActorContext, householdId: string, input: PhoneInput, reason: string): Promise<Phone>;
  updatePhone(actor: ActorContext, householdId: string, phoneId: string, changes: Partial<PhoneInput>, reason: string): Promise<Phone>;
  deletePhone(actor: ActorContext, householdId: string, phoneId: string, reason: string): Promise<void>;
  listPaymentMethods(actor: ActorContext, householdId: string): Promise<PaymentMethod[]>;
  deletePaymentMethod(actor: ActorContext, householdId: string, paymentMethodId: string, reason: string): Promise<void>;
}

/** Contrato de identity para la administración (CP6.1): activar responsables invitados y verificar personal. */
export type { AdminIdentityChanges } from '../../domain/identity/repositories/admin-identity.js';

/** Contrato de identity para el equipo de la empresa (CP4.2): leer y editar su personal y sus responsables. */
export type { CompanyPeople, Manager, StaffAvailability, StaffChanges, StaffMember } from '../../domain/identity/repositories/company-people.js';
export { STAFF_AVAILABILITY } from '../../domain/identity/repositories/company-people.js';

export type { GeoPoint, SuggestedAddress } from '../../domain/identity/ports.js';
export { DR_BOUNDS } from '../../domain/identity/ports.js';

/** `GET /hogar/geocodificacion/inversa` (CO-8): la dirección sugerida para un punto, con límite de 20 por hora por cuenta (429). */
export interface ReverseGeocodingService {
  reverse(actor: ActorContext, point: GeoPoint): Promise<SuggestedAddress>;
}

/**
 * Direcciones y teléfonos del hogar (CP3.2). Lo ajeno o inexistente es 404 (RS-07).
 *
 * BACKEND-3 G3 (§3.1): el administrador llama a los mismos métodos con `onBehalf` (el hogar y el motivo); cada
 * escritura suya deja la bitácora con el valor anterior, el nuevo y el motivo.
 */
export interface HouseholdDataService {
  listAddresses(actor: ActorContext, onBehalf?: OnBehalf): Promise<Address[]>;
  getAddress(actor: ActorContext, addressId: string, onBehalf?: OnBehalf): Promise<Address>;
  /** D-4: con `sectorId` el texto del sector sale del catálogo; sin él, `sector` es obligatorio. */
  addAddress(actor: ActorContext, input: NewAddress, onBehalf?: OnBehalf): Promise<Address>;
  updateAddress(actor: ActorContext, addressId: string, changes: Partial<AddressInput>, onBehalf?: OnBehalf): Promise<Address>;
  deleteAddress(actor: ActorContext, addressId: string, onBehalf?: OnBehalf): Promise<void>;
  listPhones(actor: ActorContext, onBehalf?: OnBehalf): Promise<Phone[]>;
  getPhone(actor: ActorContext, phoneId: string, onBehalf?: OnBehalf): Promise<Phone>;
  addPhone(actor: ActorContext, input: PhoneInput, onBehalf?: OnBehalf): Promise<Phone>;
  updatePhone(actor: ActorContext, phoneId: string, changes: Partial<PhoneInput>, onBehalf?: OnBehalf): Promise<Phone>;
  deletePhone(actor: ActorContext, phoneId: string, onBehalf?: OnBehalf): Promise<void>;
}
