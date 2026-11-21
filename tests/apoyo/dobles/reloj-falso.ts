import type { Reloj } from '../../../src/compartido/reloj.js';

/** Reloj controlable: permite probar la ventana de 25 minutos sin esperar (§5.4). */
export class RelojFalso implements Reloj {
  private actual: number;

  constructor(inicio: Date | string = '2026-01-01T12:00:00.000Z') {
    this.actual = new Date(inicio).getTime();
  }

  ahora(): Date {
    return new Date(this.actual);
  }

  avanzar(ms: number): void {
    this.actual += ms;
  }

  avanzarMinutos(minutos: number): void {
    this.avanzar(minutos * 60_000);
  }

  fijar(fecha: Date | string): void {
    this.actual = new Date(fecha).getTime();
  }
}
