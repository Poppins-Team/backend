import type { AuditEvent, RecordAudit } from '../../../src/application/audit/contract.js';
import type { Transaccion, UnidadDeTrabajo } from '../../../src/domain/common/unit-of-work.js';
import type { AccountHistory, AccountRecord, Accounts, ConsentRecord, NewProfile } from '../../../src/domain/identity/repositories/accounts.js';
import type { NivelAdmin, Rol } from '../../../src/domain/identity/roles.js';
import { Conflicto } from '../../../src/shared/errors.js';

/** Perfil guardado en memoria: lo que leería `find` más los datos que borra la anonimización. */
export interface StoredAccount extends AccountRecord {
  firstNames: string;
  lastNames: string;
  zoneId?: string;
}

/**
 * Perfiles en memoria con semántica de transacción: `FakeUnitOfWork` toma una copia antes de ejecutar y la restaura
 * si el trabajo lanza, como un rollback.
 */
export class InMemoryAccounts implements Accounts {
  rows = new Map<string, StoredAccount>();
  consents: ConsentRecord[] = [];
  /** Si se fija, la próxima llamada a ese método lanza este error. */
  failOn: { method: keyof Accounts; error: Error } | null = null;

  key(role: Rol, profileId: string): string {
    return `${role}:${profileId}`;
  }

  put(account: StoredAccount): void {
    this.rows.set(this.key(account.role, account.profileId), { ...account });
  }

  get(role: Rol, profileId: string): StoredAccount | undefined {
    return this.rows.get(this.key(role, profileId));
  }

  snapshot(): { rows: Map<string, StoredAccount>; consents: ConsentRecord[] } {
    return { rows: new Map([...this.rows].map(([k, v]) => [k, { ...v }])), consents: [...this.consents] };
  }

  restore(s: { rows: Map<string, StoredAccount>; consents: ConsentRecord[] }): void {
    this.rows = s.rows;
    this.consents = s.consents;
  }

  private check(method: keyof Accounts): void {
    if (this.failOn?.method === method) {
      const { error } = this.failOn;
      this.failOn = null;
      throw error;
    }
  }

  async find(role: Rol, profileId: string): Promise<AccountRecord | null> {
    this.check('find');
    const r = this.get(role, profileId);
    if (!r) return null;
    const { firstNames: _f, lastNames: _l, zoneId: _z, ...record } = r;
    return { ...record };
  }

  async insertProfile(p: NewProfile): Promise<void> {
    this.check('insertProfile');
    if ([...this.rows.values()].some((r) => r.email === p.email)) throw new Conflicto('Ya existe un registro con esos datos', 'duplicado');
    this.put({
      role: p.role, profileId: p.profileId, authId: p.authId, email: p.email, firstNames: p.firstNames, lastNames: p.lastNames,
      accountStatus: p.role === 'responsable' ? 'invited' : 'active',
      ...(p.level ? { level: p.level } : {}),
      ...(p.companyId ? { companyId: p.companyId, companyStatus: 'certified' as const } : {}),
      ...(p.zoneId ? { zoneId: p.zoneId } : {}),
    });
  }

  async updateEmail(role: Rol, profileId: string, email: string): Promise<void> {
    this.check('updateEmail');
    if ([...this.rows.values()].some((r) => r.email === email && r.profileId !== profileId)) {
      throw new Conflicto('Ya existe un registro con esos datos', 'duplicado');
    }
    this.get(role, profileId)!.email = email;
  }

  async setAccountStatus(role: Exclude<Rol, 'administrador'>, profileId: string, status: 'active' | 'suspended'): Promise<void> {
    this.check('setAccountStatus');
    this.get(role, profileId)!.accountStatus = status;
  }

  async countOtherActiveManagers(companyId: string, exceptManagerId: string): Promise<number> {
    return [...this.rows.values()].filter((r) => r.role === 'responsable' && r.companyId === companyId
      && r.accountStatus === 'active' && r.profileId !== exceptManagerId).length;
  }

  async delete(role: Rol, profileId: string): Promise<void> {
    this.check('delete');
    this.rows.delete(this.key(role, profileId));
  }

  async anonymize(role: Rol, profileId: string): Promise<void> {
    this.check('anonymize');
    const r = this.get(role, profileId)!;
    Object.assign(r, { firstNames: 'Usuario eliminado', lastNames: '', email: `eliminado+${profileId}@poppins.invalid` });
    if (role !== 'administrador') r.accountStatus = 'suspended';
  }

  async recordConsent(c: ConsentRecord): Promise<void> {
    this.check('recordConsent');
    this.consents.push({ ...c });
  }

  async setAdminLevel(adminId: string, level: NivelAdmin): Promise<void> {
    this.check('setAdminLevel');
    this.get('administrador', adminId)!.level = level;
  }

  async countOtherSuperadmins(exceptAdminId: string): Promise<number> {
    return [...this.rows.values()].filter((r) => r.role === 'administrador' && r.level === 'superadmin' && r.profileId !== exceptAdminId).length;
  }
}

export class FakeUnitOfWork implements UnidadDeTrabajo {
  readonly commits: number[] = [];
  constructor(private readonly accounts: InMemoryAccounts) {}

  async ejecutar<T>(work: (tx: Transaccion) => Promise<T>): Promise<T> {
    const before = this.accounts.snapshot();
    try {
      const result = await work({ tipo: 'transaccion' });
      this.commits.push(Date.now());
      return result;
    } catch (e) {
      this.accounts.restore(before);
      throw e;
    }
  }
}

export class FakeHistory implements AccountHistory {
  readonly withHistory = new Set<string>();
  async hasHistory(role: Rol, profileId: string): Promise<boolean> {
    return this.withHistory.has(`${role}:${profileId}`);
  }
}

export function auditSpy(): { record: RecordAudit; events: AuditEvent[]; withTx: boolean[] } {
  const events: AuditEvent[] = [];
  const withTx: boolean[] = [];
  return {
    events, withTx,
    record: async (event, tx) => { events.push(event); withTx.push(tx !== undefined); },
  };
}
