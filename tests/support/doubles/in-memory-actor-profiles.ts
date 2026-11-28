import type { ActorProfiles, ActorProfileRecord } from '../../../src/domain/identity/repositories/actor-profiles.js';
import type { Role } from '../../../src/domain/identity/roles.js';

export class InMemoryActorProfiles implements ActorProfiles {
  private readonly records = new Map<string, ActorProfileRecord>();
  readonly calls: { role: Role; profileId: string }[] = [];

  add(role: Role, record: ActorProfileRecord): void {
    this.records.set(`${role}:${record.profileId}`, record);
  }

  async find(role: Role, profileId: string): Promise<ActorProfileRecord | null> {
    this.calls.push({ role, profileId });
    const record = this.records.get(`${role}:${profileId}`);
    return record ?? null;
  }
}
