import type { AccountService } from '../../../src/application/identity/contract.js';
import { NoEncontrado } from '../../../src/shared/errors.js';

/** Servicio para pruebas que no lo usan: cualquier llamada falla, así un uso accidental se nota. */
export function unusedService<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get: (_target, method) => () => Promise.reject(new Error(`${name}.${String(method)} no se esperaba en esta prueba`)),
  });
}

export function unusedAccountService(): AccountService {
  return unusedService<AccountService>('AccountService');
}

/** Servicio para la batería S3: todo recurso pedido "no existe" (404), igual que un id ajeno o inexistente. */
export function notFoundService<T extends object>(): T {
  return new Proxy({} as T, {
    get: () => () => Promise.reject(new NoEncontrado('Recurso no encontrado')),
  });
}
