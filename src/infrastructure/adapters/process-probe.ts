import type { SondaComponente } from '../../domain/health/ports.js';

export class SondaProceso implements SondaComponente {
  readonly nombre = 'proceso';

  async comprobar(): Promise<boolean> {
    return true;
  }
}