import type { Reloj } from '../../compartido/reloj.js';

export class RelojSistema implements Reloj {
  ahora(): Date {
    return new Date();
  }
}