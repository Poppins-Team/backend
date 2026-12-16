import { describe, expect, it } from 'vitest';
import { ticketTypesMatching } from '../../../src/domain/support/ticket-type-labels.js';

describe('ticketTypesMatching', () => {
  it('PR-122-021 · busca por nombre legible sin distinguir mayúsculas ni tildes; sin coincidencia o con comodines → [] [BE-010]', () => {
    expect(ticketTypesMatching('cobro')).toEqual(['cobro_incorrecto']);
    expect(ticketTypesMatching('COBRO')).toEqual(['cobro_incorrecto']);
    expect(ticketTypesMatching('CANCELACION')).toEqual(['cancelacion']);
    expect(ticketTypesMatching('cancelación')).toEqual(['cancelacion']);
    expect(ticketTypesMatching('calidad')).toEqual(['calidad']);
    expect(ticketTypesMatching('solicitud')).toEqual(['solicitud_categoria']);
    expect(ticketTypesMatching('con el')).toEqual(['problema_servicio']);
    expect(ticketTypesMatching('xyz')).toEqual([]);
    expect(ticketTypesMatching('%')).toEqual([]);
    expect(ticketTypesMatching('_')).toEqual([]);
    expect(ticketTypesMatching('   ')).toEqual([]);
  });
});
