import type { Reloj } from '../../shared/clock.js';

export class RelojSistema implements Reloj {
  ahora(): Date {
    return new Date();
  }
}