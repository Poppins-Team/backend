import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import { ensureOwnedBy, foundOrNotFound, ownerScope } from '../../../src/domain/identity/ownership.js';
import { resourceId } from '../../../src/interfaces/http/params.js';

/** Ayudas de propiedad del recurso (RS-07): lo ajeno se responde como inexistente. */
const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const C1 = '33333333-3333-4333-8333-333333333333';
const C2 = '44444444-4444-4444-8444-444444444444';

const household: ActorContext = { authId: U1, role: 'hogar', profileId: U1, aal: 'aal1', accountStatus: 'active' };
const manager: ActorContext = { authId: U1, role: 'responsable', profileId: U1, aal: 'aal1', accountStatus: 'active', companyId: C1, companyStatus: 'certified' };
const staff: ActorContext = { ...manager, role: 'personal', verificationStatus: 'verified' };
const admin: ActorContext = { authId: U1, role: 'administrador', profileId: U1, aal: 'aal2', accountStatus: 'active', level: 'soporte' };

describe('propiedad del recurso', () => {
  it('PR-22-008 · ownerScope da el alcance de cada rol: hogar por usuario, responsable por empresa, personal por sí mismo, administrador global [RS-07, §6.5]', () => {
    expect(ownerScope(household)).toEqual({ kind: 'household', userId: U1 });
    expect(ownerScope(manager)).toEqual({ kind: 'company', companyId: C1 });
    expect(ownerScope(staff)).toEqual({ kind: 'staff', staffId: U1, companyId: C1 });
    expect(ownerScope(admin)).toEqual({ kind: 'admin' });
    const { companyId: _c, ...orphan } = manager;
    expect(() => ownerScope(orphan)).toThrow(expect.objectContaining({ estadoHttp: 404 }));
  });

  it('PR-22-009 · un recurso ajeno o inexistente es 404 igual, nunca 403 [S3, RS-07]', () => {
    expect(() => ensureOwnedBy(household, { userId: U2 })).toThrow(expect.objectContaining({ estadoHttp: 404, codigo: 'no_encontrado' }));
    expect(() => ensureOwnedBy(manager, { companyId: C2 })).toThrow(expect.objectContaining({ estadoHttp: 404 }));
    expect(() => ensureOwnedBy(staff, { staffId: U2, companyId: C1 })).toThrow(expect.objectContaining({ estadoHttp: 404 }));
    expect(() => ensureOwnedBy(household, { userId: U1 })).not.toThrow();
    expect(() => ensureOwnedBy(manager, { companyId: C1 })).not.toThrow();
    expect(() => ensureOwnedBy(staff, { staffId: U1 })).not.toThrow();
    expect(() => ensureOwnedBy(admin, { userId: U2 })).not.toThrow();

    expect(() => foundOrNotFound(null)).toThrow(expect.objectContaining({ estadoHttp: 404, codigo: 'no_encontrado' }));
    expect(foundOrNotFound({ a: 1 })).toEqual({ a: 1 });
  });

  it('PR-22-010 · un id de ruta que no es uuid da 404 (no 400 ni 500) y uno válido se normaliza [S3, RS-07]', () => {
    const request = (id: string) => ({ params: { id } }) as unknown as Request;
    for (const bad of ['1', "1' or '1'='1", '../x', `${U1}x`]) {
      expect(() => resourceId(request(bad)), bad).toThrow(expect.objectContaining({ estadoHttp: 404 }));
    }
    expect(resourceId(request(U1.toUpperCase()))).toBe(U1);
  });
});
