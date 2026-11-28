import type { ComponentProbe } from '../../domain/health/ports.js';

export class ProcessProbe implements ComponentProbe {
  readonly name = 'proceso';

  async check(): Promise<boolean> {
    return true;
  }
}