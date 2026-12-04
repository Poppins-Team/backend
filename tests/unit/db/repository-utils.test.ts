import { describe, expect, it } from 'vitest';
import { percentOf } from '../../../src/shared/money.js';
import { InternalError } from '../../../src/shared/errors.js';
import { MAX_LIMIT, normalizePagination } from '../../../src/shared/pagination.js';
import { centsToNumeric, numericToCents } from '../../../src/infrastructure/db/money-pg.js';
import { toEnum } from '../../../src/infrastructure/db/enums.js';

describe('utilidades de repositorio', () => {
  it('PR-13-012 · numeric(12,2) y centavos se convierten de forma exacta, sin flotantes [D-18]', () => {
    expect(numericToCents('1500.00')).toBe(150000);
    expect(numericToCents('0.10')).toBe(10);
    expect(numericToCents('19.9')).toBe(1990);
    expect(numericToCents('-3.05')).toBe(-305);
    expect(numericToCents(null)).toBeNull();
    expect(centsToNumeric(150000)).toBe('1500.00');
    expect(centsToNumeric(7)).toBe('0.07');
    expect(centsToNumeric(-305)).toBe('-3.05');
    // 0.1 + 0.2 con flotantes no es 0.3; con centavos sí.
    expect(centsToNumeric((numericToCents('0.10') ?? 0) + (numericToCents('0.20') ?? 0))).toBe('0.30');
    expect(() => numericToCents('1,50')).toThrow(RangeError);
    expect(() => centsToNumeric(1.5)).toThrow(RangeError);
  });

  it('PR-13-013 · porcentajeDe usa aritmética entera y redondea hacia donde se pide [D-18, D-26]', () => {
    expect(percentOf(150000, 15, 'abajo')).toBe(22500);
    expect(percentOf(999, 15, 'abajo')).toBe(149);
    expect(percentOf(999, 15, 'arriba')).toBe(150);
    expect(percentOf(1000, 12.5, 'abajo')).toBe(125);
    expect(percentOf(0, 30, 'arriba')).toBe(0);
    expect(() => percentOf(100, 101, 'abajo')).toThrow(RangeError);
    expect(() => percentOf(10.5, 10, 'abajo')).toThrow(RangeError);
  });

  it('PR-13-014 · la paginación da 20 por defecto y nunca más de 50 [P6]', () => {
    expect(normalizePagination()).toEqual({ page: 1, limit: 20, offset: 0 });
    expect(normalizePagination({ page: 3, limit: 10 })).toEqual({ page: 3, limit: 10, offset: 20 });
    expect(normalizePagination({ limit: 1000 }).limit).toBe(MAX_LIMIT);
    expect(normalizePagination({ page: 0, limit: -5 })).toEqual({ page: 1, limit: 20, offset: 0 });
    expect(normalizePagination({ page: 1.5 }).page).toBe(1);
  });

  it('PR-13-015 · un valor de enum desconocido leído de la base es un error interno [RS-08]', () => {
    const statuses = ['agendada', 'confirmada'] as const;
    expect(toEnum('confirmada', statuses, 'estado_reserva')).toBe('confirmada');
    expect(() => toEnum('borrada', statuses, 'estado_reserva')).toThrow(InternalError);
    expect(() => toEnum(3, statuses, 'estado_reserva')).toThrow(InternalError);
  });
});
