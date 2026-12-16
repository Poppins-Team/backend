import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ProfileService, RegistrationService } from '../../src/application/identity/contract.js';
import { ownProfileSchema } from '../../src/interfaces/http/schemas/identity/me.schema.js';
import { createTestApp } from '../support/http/test-app.js';
import { minimalPdf } from '../support/files.js';

/** Registro y /yo por HTTP con casos de uso falsos (sin red). */
const HOUSEHOLD_TOKEN = 'aaa.hogar.zzz';
const validHousehold = { nombres: 'Ana', apellidos: 'Hogar', correo: 'ana@x.invalid', contrasena: 'Clave-Prueba-2026', versionPolitica: '1.0' }; // gitleaks:allow (ficticia)
const validCompany = {
  empresa: { razonSocial: 'Limpia SRL', nombreComercial: 'Limpia', rnc: '101234567', correoEmpresarial: 'info@limpia.invalid', telefono: '809-555-0000', direccionFiscal: 'Calle 1' },
  zonas: [{ zona: 'Piantini', provincia: 'Distrito Nacional' }],
  responsable: { nombres: 'Rosa', apellidos: 'Resp', correo: 'rosa@limpia.invalid', contrasena: 'Clave-Prueba-2026' }, // gitleaks:allow (ficticia)
  versionPolitica: '1.0',
};

function app() {
  const calls: string[] = [];
  const registration: RegistrationService = {
    registerHousehold: async () => { calls.push('hogar'); return { profileId: '00000000-0000-4000-8000-000000000001' }; },
    completeGoogleHousehold: async () => { calls.push('completar'); return { profileId: '00000000-0000-4000-8000-000000000001' }; },
    registerCompany: async (_i, docs) => { calls.push(`empresa:${docs.length}`); return { companyId: '00000000-0000-4000-8000-000000000002', managerId: '00000000-0000-4000-8000-000000000003' }; },
  };
  const profile: ProfileService = {
    getOwn: async (a) => ({ role: a.role, profileId: a.profileId, firstNames: 'N', lastNames: 'A', email: 'e@x.invalid', accountStatus: 'active', phone: null, createdAt: new Date() }),
    updateOwn: async (a) => { calls.push('patch'); return { role: a.role, profileId: a.profileId, firstNames: 'N', lastNames: 'A', email: 'e@x.invalid', accountStatus: 'active', phone: null, createdAt: new Date() }; },
    updateOnBehalf: async () => { throw new Error('no se usa aquí'); },
    acceptPolicy: async () => undefined,
    requestErasure: async () => ({ ticketCode: 'TCK-1' }),
  };
  const { app: express } = createTestApp({
    identity: {
      registration, profile,
      authenticate: async () => ({ kind: 'actor', actor: { authId: 'a', role: 'hogar', profileId: '00000000-0000-4000-8000-000000000001', aal: 'aal1', accountStatus: 'active' } }),
    },
  });
  return { express, calls };
}

const company = (a: ReturnType<typeof app>['express'], data: unknown) => request(a).post('/api/v1/registro/empresa')
  .field('datos', typeof data === 'string' ? data : JSON.stringify(data))
  .attach('rnc', minimalPdf(), 'rnc.pdf').attach('poliza', minimalPdf(), 'poliza.pdf').attach('representante_legal', minimalPdf(), 'rep.pdf');

describe('registro y /yo por HTTP', () => {
  it('PR-24-010 · rol, estado o cualquier campo no previsto en el cuerpo → 400, y sin versión de política no hay registro [S5, S12, RS-08, RN-14]', async () => {
    const { express, calls } = app();
    for (const extra of [{ rol: 'administrador' }, { estado: 'activa' }, { id_perfil: 'x' }]) {
      const res = await request(express).post('/api/v1/registro/hogar').send({ ...validHousehold, ...extra });
      expect(res.status, JSON.stringify(extra)).toBe(400);
      expect(res.body.error.codigo).toBe('validation_error');
      expect(res.body.error.detalles.campos[0].problema).toBe('campo no permitido');
    }
    const { versionPolitica: _v, ...withoutConsent } = validHousehold;
    expect((await request(express).post('/api/v1/registro/hogar').send(withoutConsent)).status).toBe(400);

    const patch = await request(express).patch('/api/v1/yo').set('Authorization', `Bearer ${HOUSEHOLD_TOKEN}`).send({ nombres: 'Otro', estado: 'activa' });
    expect(patch.status).toBe(400);
    const badCompany = await company(express, { ...validCompany, empresa: { ...validCompany.empresa, estado_operativo: 'certificada' } });
    expect(badCompany.status).toBe(400);
    const badRnc = await company(express, { ...validCompany, empresa: { ...validCompany.empresa, rnc: '1234' } });
    expect(badRnc.status).toBe(400);
    expect(calls).toEqual([]);

    expect((await request(express).post('/api/v1/registro/hogar').send(validHousehold)).status).toBe(201);
    expect((await company(express, validCompany)).status).toBe(201);
    expect(calls).toEqual(['hogar', 'empresa:3']);
  });

  it('PR-24-011 · subida: un archivo de más de 5 MB → 413, un campo de archivo no declarado → 400, datos que no son JSON → 400 [S11, D-8, D-10]', async () => {
    const { express, calls } = app();
    const big = await request(express).post('/api/v1/registro/empresa').field('datos', JSON.stringify(validCompany))
      .attach('rnc', Buffer.alloc(5 * 1024 * 1024 + 1, 1), 'grande.pdf');
    expect(big.status).toBe(413);
    expect(big.body.error.codigo).toBe('file_too_large');

    const unexpected = await request(express).post('/api/v1/registro/empresa').field('datos', JSON.stringify(validCompany))
      .attach('virus', minimalPdf(), 'x.pdf');
    expect(unexpected.status).toBe(400);
    expect(unexpected.body.error.codigo).toBe('invalid_upload');

    const notJson = await company(express, '{no es json');
    expect(notJson.status).toBe(400);
    expect(notJson.body.error.codigo).toBe('invalid_json');
    expect(calls).toEqual([]);
  });

  it('PR-24-012 · el registro tiene límite de uso por IP: el intento 11 en 15 minutos recibe 429 [S8, RS-12]', async () => {
    const { express } = app();
    for (let i = 0; i < 10; i++) expect((await request(express).post('/api/v1/registro/hogar').send(validHousehold)).status).toBe(201);
    const limited = await request(express).post('/api/v1/registro/hogar').send(validHousehold);
    expect(limited.status).toBe(429);
    expect(limited.body.error.codigo).toBe('rate_limit_exceeded');
  });

  it('PR-121-006 · ownProfileSchema requiere fechaCreacion y es fecha ISO 8601 con zona [BE-001]', async () => {
    // Without fechaCreacion → validation error
    const withoutFechaCreacion = {
      rol: 'hogar', idPerfil: '00000000-0000-4000-8000-000000000001', nombres: 'Ana', apellidos: 'Garcia',
      correo: 'ana@x.invalid', telefono: '+18095551234', estadoCuenta: 'activa',
    };
    const result = ownProfileSchema.safeParse(withoutFechaCreacion);
    expect(result.success).toBe(false);
    expect(result.error!.issues.map((i) => i.path.join('.'))).toContain('fechaCreacion');

    // Invalid date format → validation error
    const invalidDate = {
      rol: 'hogar', idPerfil: '00000000-0000-4000-8000-000000000001', nombres: 'Ana', apellidos: 'Garcia',
      correo: 'ana@x.invalid', telefono: '+18095551234', estadoCuenta: 'activa', fechaCreacion: 'not-a-date',
    };
    const invalidResult = ownProfileSchema.safeParse(invalidDate);
    expect(invalidResult.success).toBe(false);

    // Valid ISO 8601 date → passes
    const validResponse = {
      rol: 'hogar', idPerfil: '00000000-0000-4000-8000-000000000001', nombres: 'Ana', apellidos: 'Garcia',
      correo: 'ana@x.invalid', telefono: '+18095551234', estadoCuenta: 'activa', fechaCreacion: '2024-01-15T10:30:00.000Z',
    };
    const validResult = ownProfileSchema.safeParse(validResponse);
    expect(validResult.success).toBe(true);
  });
});
