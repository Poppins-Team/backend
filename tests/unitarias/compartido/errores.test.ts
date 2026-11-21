import { describe, expect, it } from 'vitest';
import {
  CargaDemasiadoGrande,
  Conflicto,
  ErrorInterno,
  ErrorValidacion,
  esErrorAplicacion,
  LimiteExcedido,
  NoAutenticado,
  NoEncontrado,
  Prohibido,
  ServicioExternoNoDisponible,
} from '../../../src/compartido/errores.js';

describe('errores tipados', () => {
  it('PR-12-016 · cada error tipado lleva su código HTTP y un código estable [Q6]', () => {
    const casos: [Error & { estadoHttp: number; codigo: string }, number, string][] = [
      [new ErrorValidacion(), 400, 'validacion'],
      [new NoAutenticado(), 401, 'no_autenticado'],
      [new Prohibido(), 403, 'prohibido'],
      [new NoEncontrado(), 404, 'no_encontrado'],
      [new Conflicto(), 409, 'conflicto'],
      [new CargaDemasiadoGrande(), 413, 'carga_demasiado_grande'],
      [new LimiteExcedido(), 429, 'limite_excedido'],
      [new ServicioExternoNoDisponible(), 503, 'servicio_no_disponible'],
      [new ErrorInterno(), 500, 'error_interno'],
    ];
    for (const [error, estado, codigo] of casos) {
      expect(error.estadoHttp).toBe(estado);
      expect(error.codigo).toBe(codigo);
      expect(esErrorAplicacion(error)).toBe(true);
    }
    expect(new Conflicto('Cupo agotado', 'cupo_agotado').codigo).toBe('cupo_agotado');
    expect(esErrorAplicacion(new Error('x'))).toBe(false);
  });
});
