import { describe, expect, it } from 'vitest';
import type { OwnProfileView } from '../../../src/domain/identity/repositories/own-profiles.js';
import { toMeResponse } from '../../../src/interfaces/http/controllers/identity/me-controller.js';

/**
 * Tests for toMeResponse mapping (PR-121-001 a PR-121-004).
 * Verifica que `fechaCreacion` sea el mapeo de `createdAt` en ISO 8601.
 */

describe('toMeResponse', () => {
  const createdAt = new Date('2024-01-15T10:30:00.000Z');

  function baseView(role: OwnProfileView['role']): OwnProfileView {
    return {
      role,
      profileId: '00000000-0000-4000-8000-000000000001',
      firstNames: 'Ana',
      lastNames: 'Garcia',
      email: 'ana@example.com',
      accountStatus: 'active',
      phone: '+18095551234',
      createdAt,
    };
  }

  it('PR-121-001 · mapea createdAt a fechaCreacion en ISO 8601 con zona para rol hogar [BE-001]', () => {
    const view = baseView('hogar');
    const result = toMeResponse(view);
    expect(result.fechaCreacion).toBe(createdAt.toISOString());
  });

  it('PR-121-002 · mapea createdAt a fechaCreacion en ISO 8601 con zona para rol responsable [BE-001]', () => {
    const view: OwnProfileView = {
      ...baseView('responsable'),
      company: { companyId: '00000000-0000-4000-8000-000000000002', tradeName: 'Empresa Test', status: 'certified' as const },
    };
    const result = toMeResponse(view);
    expect(result.fechaCreacion).toBe(createdAt.toISOString());
  });

  it('PR-121-003 · mapea createdAt a fechaCreacion en ISO 8601 con zona para rol personal [BE-001]', () => {
    const view: OwnProfileView = {
      ...baseView('personal'),
      verificationStatus: 'verified' as const,
    };
    const result = toMeResponse(view);
    expect(result.fechaCreacion).toBe(createdAt.toISOString());
  });

  it('PR-121-004 · mapea createdAt a fechaCreacion en ISO 8601 con zona para rol administrador [BE-001]', () => {
    const view: OwnProfileView = {
      ...baseView('administrador'),
      level: 'operaciones' as const,
      phone: null,
    };
    const result = toMeResponse(view);
    expect(result.fechaCreacion).toBe(createdAt.toISOString());
  });
});