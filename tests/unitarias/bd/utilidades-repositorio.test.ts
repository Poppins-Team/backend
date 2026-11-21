import { describe, expect, it } from 'vitest';
import { porcentajeDe } from '../../../src/compartido/dinero.js';
import { ErrorInterno } from '../../../src/compartido/errores.js';
import { LIMITE_MAXIMO, normalizarPaginacion } from '../../../src/compartido/paginacion.js';
import { centavosANumeric, numericACentavos } from '../../../src/infraestructura/bd/dinero-pg.js';
import { aEnum } from '../../../src/infraestructura/bd/enums.js';

describe('utilidades de repositorio', () => {
  it('PR-13-012 · numeric(12,2) y centavos se convierten de forma exacta, sin flotantes [D-18]', () => {
    expect(numericACentavos('1500.00')).toBe(150000);
    expect(numericACentavos('0.10')).toBe(10);
    expect(numericACentavos('19.9')).toBe(1990);
    expect(numericACentavos('-3.05')).toBe(-305);
    expect(numericACentavos(null)).toBeNull();
    expect(centavosANumeric(150000)).toBe('1500.00');
    expect(centavosANumeric(7)).toBe('0.07');
    expect(centavosANumeric(-305)).toBe('-3.05');
    // 0.1 + 0.2 con flotantes no es 0.3; con centavos sí.
    expect(centavosANumeric((numericACentavos('0.10') ?? 0) + (numericACentavos('0.20') ?? 0))).toBe('0.30');
    expect(() => numericACentavos('1,50')).toThrow(RangeError);
    expect(() => centavosANumeric(1.5)).toThrow(RangeError);
  });

  it('PR-13-013 · porcentajeDe usa aritmética entera y redondea hacia donde se pide [D-18, D-26]', () => {
    expect(porcentajeDe(150000, 15, 'abajo')).toBe(22500);
    expect(porcentajeDe(999, 15, 'abajo')).toBe(149);
    expect(porcentajeDe(999, 15, 'arriba')).toBe(150);
    expect(porcentajeDe(1000, 12.5, 'abajo')).toBe(125);
    expect(porcentajeDe(0, 30, 'arriba')).toBe(0);
    expect(() => porcentajeDe(100, 101, 'abajo')).toThrow(RangeError);
    expect(() => porcentajeDe(10.5, 10, 'abajo')).toThrow(RangeError);
  });

  it('PR-13-014 · la paginación da 20 por defecto y nunca más de 50 [P6]', () => {
    expect(normalizarPaginacion()).toEqual({ pagina: 1, limite: 20, desplazamiento: 0 });
    expect(normalizarPaginacion({ pagina: 3, limite: 10 })).toEqual({ pagina: 3, limite: 10, desplazamiento: 20 });
    expect(normalizarPaginacion({ limite: 1000 }).limite).toBe(LIMITE_MAXIMO);
    expect(normalizarPaginacion({ pagina: 0, limite: -5 })).toEqual({ pagina: 1, limite: 20, desplazamiento: 0 });
    expect(normalizarPaginacion({ pagina: 1.5 }).pagina).toBe(1);
  });

  it('PR-13-015 · un valor de enum desconocido leído de la base es un error interno [RS-08]', () => {
    const estados = ['agendada', 'confirmada'] as const;
    expect(aEnum('confirmada', estados, 'estado_reserva')).toBe('confirmada');
    expect(() => aEnum('borrada', estados, 'estado_reserva')).toThrow(ErrorInterno);
    expect(() => aEnum(3, estados, 'estado_reserva')).toThrow(ErrorInterno);
  });
});
