import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { getActor, getAdminReason } from '../../src/interfaces/http/request-context.js';
import { adminWrite } from '../../src/interfaces/http/routes/admin-write.js';
import { route as declare, type RouteDefinition } from '../../src/interfaces/http/routes/route.js';
import { v1Routes } from '../../src/interfaces/http/routes/v1/index.js';
import { ADMIN_AAL1, BATTERY_ACTORS, buildBatteryApp, fakeCases } from '../support/security/access-battery.js';
import { fakeCases as baseFakeCases } from '../support/doubles/fake-cases.js';

/**
 * PB-31 (BACKEND-3 G1, §3.4): toda escritura del administrador exige aal2 y su capacidad, y un `motivo` de 5 a 500
 * caracteres que llega al caso de uso para la bitácora. Se prueba la ayuda `adminWrite` con una ruta de prueba y se
 * comprueba que toda ruta real del Anexo B se declara con ella.
 */
interface Seen { reason: string; body: unknown; adminId: string }

function probeApp() {
  const seen: Seen[] = [];
  const handler: RouteDefinition['handler'] = (req, res) => {
    seen.push({ reason: getAdminReason(res), body: req.body, adminId: getActor(res).profileId });
    res.status(201).json({ ok: true });
  };
  const write = adminWrite('manage_sectors');
  const routes = [
    write({ method: 'post', path: '/admin/prueba-motivo', handler }),
    write({ method: 'delete', path: '/admin/prueba-motivo/:id', handler }),
  ];
  return { app: buildBatteryApp(routes, fakeCases()), seen };
}

const token = (name: string) => `Bearer ${[...BATTERY_ACTORS, ADMIN_AAL1].find((a) => a.name === name)!.token}`;
const superadmin = token('administrador-superadmin');

/** Prefijos de las rutas del Anexo B; toda escritura bajo ellos debe declararse con `adminWrite`. Se amplía en cada gate. */
const ANNEX_B_WRITES: readonly RegExp[] = [
  /^\/admin\/sectores(\/|$)/,
  // G3: alta, edición, direcciones, teléfonos y métodos de pago del hogar.
  /^\/admin\/cuentas\/hogar(\/|$)/,
  // G4: alta y datos de la empresa, logo, documentos, zonas, servicios, adicionales, cupos y responsables.
  /^\/admin\/empresas$/,
  /^\/admin\/empresas\/:id(\/(logo|verificacion|zonas|servicios|servicios-adicionales|cupos|responsables|personal)(\/|$)|$)/,
  /^\/admin\/responsables\//,
  // G5: alta, edición, foto y documentos del personal.
  /^\/admin\/personal\//,
  // G6: crear, asignar, reasignar, reprogramar, resolver la revisión, editar y cancelar reservas.
  /^\/admin\/reservas(\/|$)/,
  // G7: crear, reabrir y editar tickets; crear incidencias; moderar reseñas; avisos manuales.
  /^\/admin\/tickets(\/:id(\/reabrir)?)?$/,
  /^\/admin\/incidencias$/,
  /^\/admin\/resenas\/:id\/moderar$/,
  /^\/admin\/notificaciones$/,
  // G8: crear y anular ajustes de dinero.
  /^\/admin\/ajustes(\/:id\/anular)?$/,
];

describe('PB-31 · escrituras del administrador con motivo', () => {
  it('PR-113-006 · PB-31 · sin motivo → 400 (campo motivo); motivo corto o largo → 400; sin aal2 → 403 aunque falte el motivo; nivel sin la capacidad → 403 [BACKEND-3 §3.4]', async () => {
    const { app, seen } = probeApp();
    const missing = await request(app).post('/api/v1/admin/prueba-motivo').set('Authorization', superadmin).send({ nombre: 'Naco' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.codigo).toBe('validation_error');
    expect(missing.body.error.detalles.campos).toEqual([{ campo: 'motivo', problema: 'es obligatorio' }]);

    for (const motivo of ['abc', '    a    ', 'x'.repeat(501), 42]) {
      const res = await request(app).post('/api/v1/admin/prueba-motivo').set('Authorization', superadmin).send({ motivo });
      expect(res.status, JSON.stringify(motivo)).toBe(400);
      expect(res.body.error.detalles.campos[0].campo).toBe('motivo');
    }

    const aal1 = await request(app).post('/api/v1/admin/prueba-motivo').set('Authorization', token('superadmin-aal1')).send({});
    expect(aal1.status).toBe(403);
    expect(aal1.body.error.codigo).toBe('aal2_required');

    for (const level of ['soporte', 'finanzas']) {
      const res = await request(app).post('/api/v1/admin/prueba-motivo').set('Authorization', token(`administrador-${level}`)).send({ motivo: 'Motivo válido' });
      expect(res.status, level).toBe(403);
    }
    for (const role of ['hogar', 'responsable', 'personal']) {
      expect((await request(app).post('/api/v1/admin/prueba-motivo').set('Authorization', token(role)).send({ motivo: 'Motivo válido' })).status, role).toBe(403);
    }
    expect(seen).toEqual([]);
  });

  it('PR-113-007 · PB-31 · con aal2, la capacidad y el motivo: el caso de uso recibe el motivo sin espacios y el cuerpo sin él (el resto se valida con el esquema de siempre); también en DELETE [BACKEND-3 §3.1, §3.4]', async () => {
    const { app, seen } = probeApp();
    const operations = BATTERY_ACTORS.find((a) => a.name === 'administrador-operaciones')!;
    const created = await request(app).post('/api/v1/admin/prueba-motivo').set('Authorization', `Bearer ${operations.token}`)
      .send({ nombre: 'Naco', motivo: '  El hogar llamó para pedirlo  ' });
    expect(created.status).toBe(201);
    const removed = await request(app).delete('/api/v1/admin/prueba-motivo/00000000-0000-4000-8000-000000000001').set('Authorization', superadmin)
      .send({ motivo: 'Sector duplicado por error' });
    expect(removed.status).toBe(201);
    expect(seen).toEqual([
      { reason: 'El hogar llamó para pedirlo', body: { nombre: 'Naco' }, adminId: operations.actor.profileId },
      { reason: 'Sector duplicado por error', body: {}, adminId: expect.any(String) },
    ]);
  });

  it('PR-113-008 · PB-31 · adminWrite fija aal2, sesión activa, niveles de la capacidad y motivo; las escrituras del Anexo B usan la ayuda [BACKEND-3 G1.2]', () => {
    const route = adminWrite('finance_adjustments')({ method: 'post', path: '/admin/x', handler: (_req, res) => { res.end(); } });
    expect(route).toMatchObject({ roles: ['administrador'], levels: ['superadmin', 'finanzas'], aal2: true, sensitive: true, reason: true });
    const handler: RouteDefinition['handler'] = (_req, res) => { res.end(); };
    expect(() => declare({ method: 'get', path: '/admin/x', roles: ['administrador'], aal2: true, reason: true, handler })).toThrow(/motivo/);
    expect(() => declare({ method: 'post', path: '/hogar/x', roles: ['hogar'], reason: true, handler })).toThrow(/motivo/);

    const routes = v1Routes(baseFakeCases());
    for (const r of routes.filter((x) => x.reason)) {
      expect(r.aal2 && r.sensitive && r.method !== 'get' && r.roles.join() === 'administrador', `${r.method} ${r.path}`).toBe(true);
    }
    const annexWrites = routes.filter((r) => r.method !== 'get' && ANNEX_B_WRITES.some((p) => p.test(r.path)));
    for (const r of annexWrites) expect(r.reason, `${r.method.toUpperCase()} ${r.path} sin motivo`).toBe(true);
  });
});
