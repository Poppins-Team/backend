import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { CompanyBookingFilter, CompanyBookingService } from '../../src/application/company_operations/contract.js';
import { companyBookingRoutes } from '../../src/interfaces/http/routes/v1/company-bookings.js';
import { BATTERY_ACTORS, buildBatteryApp, fakeCases } from '../support/security/access-battery.js';

const TOKEN_WITH_STAFF = '00000000-0000-4000-8000-0000000003c1';

const token = (name: string) => `Bearer ${BATTERY_ACTORS.find((a) => a.name === name)!.token}`;

function app(service: CompanyBookingService) {
  const cases = fakeCases();
  cases.company.bookings = service;
  return buildBatteryApp(companyBookingRoutes(cases), cases);
}

describe('GET /empresa/reservas · filtro sinPersonal', () => {
  it('PR-122-001 · sinPersonal=true + idPersonal=<uuid> → 400 con mensaje validación asociado al campo sinPersonal [BE-007]', async () => {
    const svc: CompanyBookingService = {
      list: async () => { throw new Error('no se usa aquí'); },
      get: async () => { throw new Error('no se usa aquí'); },
      assign: async () => { throw new Error('no se usa aquí'); },
      reassign: async () => { throw new Error('no se usa aquí'); },
      cancel: async () => { throw new Error('no se usa aquí'); },
    };
    const a = app(svc);
    const resp = await request(a).get('/api/v1/empresa/reservas').set('Authorization', token('responsable'))
      .query({ sinPersonal: 'true', idPersonal: TOKEN_WITH_STAFF });
    expect(resp.status).toBe(400);
    expect(resp.body.error.codigo).toBe('validation_error');
    expect(resp.body.error.detalles.campos).toEqual([{ campo: 'sinPersonal', problema: 'No se puede combinar sinPersonal=true con idPersonal' }]);
  });

  it('PR-122-002 · sinPersonal=si → 400 (validate boolean) [BE-007]', async () => {
    const svc: CompanyBookingService = {
      list: async () => { throw new Error('no se usa aquí'); },
      get: async () => { throw new Error('no se usa aquí'); },
      assign: async () => { throw new Error('no se usa aquí'); },
      reassign: async () => { throw new Error('no se usa aquí'); },
      cancel: async () => { throw new Error('no se usa aquí'); },
    };
    const a = app(svc);
    const resp = await request(a).get('/api/v1/empresa/reservas').set('Authorization', token('responsable'))
      .query({ sinPersonal: 'si' });
    expect(resp.status).toBe(400);
    expect(resp.body.error.codigo).toBe('validation_error');
    expect(resp.body.error.detalles.campos[0]).toEqual({ campo: 'sinPersonal', problema: expect.any(String) });
  });

  it('PR-122-003 · sinPersonal=true solo → pasa al caso de uso con unassigned: true [BE-007]', async () => {
    let calledWith: CompanyBookingFilter = {};
    const svc: CompanyBookingService = {
      list: async (_actor, q) => {
        calledWith = q;
        return { items: [], total: 0, page: 1, limit: 20 };
      },
      get: async () => { throw new Error('no se usa aquí'); },
      assign: async () => { throw new Error('no se usa aquí'); },
      reassign: async () => { throw new Error('no se usa aquí'); },
      cancel: async () => { throw new Error('no se usa aquí'); },
    };
    const a = app(svc);
    const resp = await request(a).get('/api/v1/empresa/reservas').set('Authorization', token('responsable'))
      .query({ sinPersonal: 'true' });
    expect(resp.status).toBe(200);
    expect(calledWith).toEqual({ unassigned: true });
  });

  it('PR-122-004 · sinPersonal=false + idPersonal → pasa al caso de uso con unassigned: false [BE-007]', async () => {
    let calledWith: CompanyBookingFilter = {};
    const svc: CompanyBookingService = {
      list: async (_actor, q) => {
        calledWith = q;
        return { items: [], total: 0, page: 1, limit: 20 };
      },
      get: async () => { throw new Error('no se usa aquí'); },
      assign: async () => { throw new Error('no se usa aquí'); },
      reassign: async () => { throw new Error('no se usa aquí'); },
      cancel: async () => { throw new Error('no se usa aquí'); },
    };
    const a = app(svc);
    const resp = await request(a).get('/api/v1/empresa/reservas').set('Authorization', token('responsable'))
      .query({ sinPersonal: 'false', idPersonal: TOKEN_WITH_STAFF });
    expect(resp.status).toBe(200);
    // Cuando sinPersonal=false, el filtro unassigned: false se aplica junto con idPersonal
    expect(calledWith).toEqual({ unassigned: false, staffId: TOKEN_WITH_STAFF });
  });

  it('PR-122-005 · sinPersonal ausente → sin unassigned en el filtro [BE-007]', async () => {
    let calledWith: CompanyBookingFilter = {};
    const svc: CompanyBookingService = {
      list: async (_actor, q) => {
        calledWith = q;
        return { items: [], total: 0, page: 1, limit: 20 };
      },
      get: async () => { throw new Error('no se usa aquí'); },
      assign: async () => { throw new Error('no se usa aquí'); },
      reassign: async () => { throw new Error('no se usa aquí'); },
      cancel: async () => { throw new Error('no se usa aquí'); },
    };
    const a = app(svc);
    const resp = await request(a).get('/api/v1/empresa/reservas').set('Authorization', token('responsable'));
    expect(resp.status).toBe(200);
    expect(calledWith).toEqual({});
  });
});

describe('GET /empresa/reservas · estado agendada (BE-008)', () => {
  const unused: CompanyBookingService = {
    list: async () => { throw new Error('no se usa aquí'); },
    get: async () => { throw new Error('no se usa aquí'); },
    assign: async () => { throw new Error('no se usa aquí'); },
    reassign: async () => { throw new Error('no se usa aquí'); },
    cancel: async () => { throw new Error('no se usa aquí'); },
  };

  it('PR-122-040 · estado=agendada es válido y llega al caso de uso como state: agendada [BE-008]', async () => {
    let calledWith: CompanyBookingFilter = {};
    const svc: CompanyBookingService = { ...unused, list: async (_actor, q) => { calledWith = q; return { items: [], total: 0, page: 1, limit: 20 }; } };
    const resp = await request(app(svc)).get('/api/v1/empresa/reservas').set('Authorization', token('responsable')).query({ estado: 'agendada' });
    expect(resp.status).toBe(200);
    expect(calledWith).toEqual({ state: 'agendada' });
  });

  it('PR-122-041 · un estado fuera del enum sigue respondiendo 400 con el campo estado [BE-008]', async () => {
    const resp = await request(app(unused)).get('/api/v1/empresa/reservas').set('Authorization', token('responsable')).query({ estado: 'expirada' });
    expect(resp.status).toBe(400);
    expect(resp.body.error.codigo).toBe('validation_error');
    expect(resp.body.error.detalles.campos[0]).toMatchObject({ campo: 'estado' });
  });
});