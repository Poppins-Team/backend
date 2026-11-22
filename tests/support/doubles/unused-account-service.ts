import type { AccountService } from '../../../src/application/identity/contract.js';

/** Servicio de cuentas para pruebas que no lo usan: cualquier llamada falla, así un uso accidental se nota. */
export function unusedAccountService(): AccountService {
  return new Proxy({} as AccountService, {
    get: (_target, name) => () => Promise.reject(new Error(`AccountService.${String(name)} no se esperaba en esta prueba`)),
  });
}
