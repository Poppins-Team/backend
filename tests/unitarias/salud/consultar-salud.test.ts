import { describe, expect, it } from 'vitest';
import { combinarEstados } from '../../../src/dominio/salud/estado-salud.js';
import type { Reloj } from '../../../src/compartido/reloj.js';
import type { SondaComponente } from '../../../src/dominio/salud/puertos.js';
import { crearConsultarSalud } from '../../../src/aplicacion/salud/consultar-salud.js';

const relojFalso: Reloj = {
  ahora: () => new Date('2026-01-01T00:00:00.000Z'),
};

class SondaOk implements SondaComponente {
  readonly nombre = 'ok-sonda';
  async comprobar(): Promise<boolean> { return true; }
}

class SondaFalla implements SondaComponente {
  readonly nombre = 'falla-sonda';
  async comprobar(): Promise<boolean> { return false; }
}

class SondaLanza implements SondaComponente {
  readonly nombre = 'lanza-sonda';
  async comprobar(): Promise<boolean> { throw new Error('Falla intencionada'); }
}

describe('salud-unitarias', () => {
  it('PR-11-013 · con todas las sondas ok el estado es ok y la fecha sale del reloj [A1]', async () => {
    const consultar = crearConsultarSalud({
      sondas: [new SondaOk(), new SondaOk()],
      reloj: relojFalso,
    });
    const salud = await consultar();

    expect(salud.estado).toBe('ok');
    expect(salud.fecha).toBe('2026-01-01T00:00:00.000Z');
    expect(salud.componentes['ok-sonda']).toBe('ok');
  });

  it('PR-11-014 · una sonda que falla o lanza deja el estado degradado sin lanzar [A1]', async () => {
    const consultarFalla = crearConsultarSalud({
      sondas: [new SondaOk(), new SondaFalla()],
      reloj: relojFalso,
    });
    const saludFalla = await consultarFalla();
    expect(saludFalla.estado).toBe('degradado');
    expect(saludFalla.componentes['falla-sonda']).toBe('falla');

    const consultarLanza = crearConsultarSalud({
      sondas: [new SondaOk(), new SondaLanza()],
      reloj: relojFalso,
    });
    const saludLanza = await consultarLanza();
    expect(saludLanza.estado).toBe('degradado');
    expect(saludLanza.componentes['lanza-sonda']).toBe('falla');
  });

  it('PR-12-017 · una sonda que no responde dentro del límite cuenta como falla y la consulta no espera de más [RS-22]', async () => {
    const colgada: SondaComponente = { nombre: 'colgada', comprobar: () => new Promise<boolean>(() => undefined) };
    const consultar = crearConsultarSalud({ sondas: [new SondaOk(), colgada], reloj: relojFalso, limiteMs: 50 });
    const inicio = Date.now();
    const salud = await consultar();
    expect(Date.now() - inicio).toBeLessThan(1000);
    expect(salud.estado).toBe('degradado');
    expect(salud.componentes).toEqual({ 'ok-sonda': 'ok', colgada: 'falla' });
  });

  it('PR-11-015 · combinarEstados sin componentes es ok [A1]', () => {
    expect(combinarEstados({})).toBe('ok');
    expect(combinarEstados({ a: 'ok', b: 'ok' })).toBe('ok');
    expect(combinarEstados({ a: 'ok', b: 'falla' })).toBe('degradado');
    expect(combinarEstados({ a: 'falla', b: 'falla' })).toBe('degradado');
  });
});
