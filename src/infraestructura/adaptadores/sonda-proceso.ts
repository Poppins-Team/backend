import type { SondaComponente } from '../../dominio/salud/puertos.js';

export class SondaProceso implements SondaComponente {
  readonly nombre = 'proceso';

  async comprobar(): Promise<boolean> {
    return true;
  }
}