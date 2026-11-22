import type { AccountService } from '../../../src/application/identity/contract.js';

/** Servicio para pruebas que no lo usan: cualquier llamada falla, así un uso accidental se nota. */
export function unusedService<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get: (_target, method) => () => Promise.reject(new Error(`${name}.${String(method)} no se esperaba en esta prueba`)),
  });
}

export function unusedAccountService(): AccountService {
  return unusedService<AccountService>('AccountService');
}
