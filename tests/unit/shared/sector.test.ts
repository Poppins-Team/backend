import { describe, expect, it } from 'vitest';
import { normalizeSector } from '../../../src/shared/sector.js';

describe('normalización de sectores (B5.6)', () => {
  it('PR-135-008 · PB-24 · casos reales: prefijos, acentos, mayúsculas y espacios dan el mismo sector [B5]', () => {
    const same: string[][] = [
      ['Ensanche Piantini', 'Piantini', ' piantini ', 'PIANTINI'],
      ['Urbanización Fernández', 'urb. Fernandez', 'Fernández'],
      ['Residencial   Los  Cacicazgos', 'Los Cacicazgos', 'sector Los Cacicazgos'],
      ['Reparto Universitario', 'universitario'],
      ['Ensanche Naco', 'naco'],
    ];
    for (const group of same) expect(new Set(group.map(normalizeSector)).size, group.join(' | ')).toBe(1);
    expect(normalizeSector('Ensanche Piantini')).toBe('piantini');
    expect(normalizeSector('Bella Vista')).not.toBe(normalizeSector('Naco'));
    expect(normalizeSector('Sector')).toBe('sector');
  });
});
