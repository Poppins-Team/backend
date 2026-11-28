import type { Express } from 'express';
import request, { type Test } from 'supertest';
import type { Role } from '../../../src/domain/identity/roles.js';

/**
 * Cliente HTTP autenticado por rol (§8, CP1.5): cada petición lleva `Authorization: Bearer <token>` de una sesión
 * real de Supabase. Se arma con `factory.session(cuenta)`.
 */
export interface AuthenticatedClient {
  role: Role;
  token: string;
  get(path: string): Test;
  post(path: string, body?: object): Test;
  put(path: string, body?: object): Test;
  patch(path: string, body?: object): Test;
  delete(path: string): Test;
}

export function authenticatedClient(app: Express, role: Role, token: string): AuthenticatedClient {
  const auth = (t: Test): Test => t.set('Authorization', `Bearer ${token}`);
  const withBody = (t: Test, body?: object): Test => (body === undefined ? auth(t) : auth(t).send(body));
  return {
    role,
    token,
    get: (path) => auth(request(app).get(path)),
    post: (path, body) => withBody(request(app).post(path), body),
    put: (path, body) => withBody(request(app).put(path), body),
    patch: (path, body) => withBody(request(app).patch(path), body),
    delete: (path) => auth(request(app).delete(path)),
  };
}
