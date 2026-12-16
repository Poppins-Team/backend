import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ReviewModerationService } from '../../src/application/reviews/contract.js';
import type { AdminNoticeService } from '../../src/application/notifications/contract.js';
import { adminSupportRoutes } from '../../src/interfaces/http/routes/v1/admin-support.js';
import { ADMIN_AAL1, BATTERY_ACTORS, buildBatteryApp, fakeCases } from '../support/security/access-battery.js';

/**
 * PB-48 (BACKEND-3 G7): moderar una reseña exige `motivo` (400 sin él) y el motivo llega al caso de uso. Además, el
 * contrato HTTP de las escrituras nuevas de soporte: un ticket va a nombre de un hogar o de un responsable (uno solo) y
 * un aviso lleva `rol` o `idDestino` según el destino. Sin red: los servicios son dobles que anotan lo que reciben.
 */
const REVIEW = '00000000-0000-4000-8000-0000000000aa';
const HOUSEHOLD = '00000000-0000-4000-8000-0000000000bb';
const MANAGER = '00000000-0000-4000-8000-0000000000cc';

function app() {
  const calls: unknown[][] = [];
  const moderation: ReviewModerationService = {
    list: async () => { throw new Error('no se usa aquí'); },
    moderate: async (_actor, reviewId, state, reason) => {
      calls.push(['moderate', reviewId, state, reason]);
      return {
        reviewId, bookingId: REVIEW, companyId: REVIEW, companyName: 'Empresa', rating: 2, comment: null, tags: [], moderation: state, createdAt: new Date(),
      };
    },
  };
  const notices: AdminNoticeService = {
    send: async (_actor, input, reason) => { calls.push(['send', input, reason]); return { noticeId: REVIEW, target: input.target }; },
  };
  const cases = fakeCases();
  cases.admin.moderation = moderation;
  cases.admin.notices = notices;
  return { app: buildBatteryApp(adminSupportRoutes(cases), cases), calls };
}

const token = (name: string) => `Bearer ${[...BATTERY_ACTORS, ADMIN_AAL1].find((a) => a.name === name)!.token}`;

describe('PB-48 · escrituras de soporte con motivo', () => {
  it('PR-113-004 · PB-48 · moderar una reseña sin motivo → 400 (campo motivo); con motivo, el caso de uso recibe el estado y el motivo [BACKEND-3 G7.4, §3.4]', async () => {
    const { app: a, calls } = app();
    const support = token('administrador-soporte');
    const missing = await request(a).post(`/api/v1/admin/resenas/${REVIEW}/moderar`).set('Authorization', support).send({ estado: 'oculta' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.detalles.campos).toEqual([{ campo: 'motivo', problema: 'es obligatorio' }]);
    expect(calls).toEqual([]);

    const ok = await request(a).post(`/api/v1/admin/resenas/${REVIEW}/moderar`).set('Authorization', support)
      .send({ estado: 'oculta', motivo: 'Lenguaje ofensivo hacia el personal' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ idResena: REVIEW, estadoModeracion: 'oculta' });
    expect(calls).toEqual([['moderate', REVIEW, 'oculta', 'Lenguaje ofensivo hacia el personal']]);

    // La moderación existente se conserva: solo visible u oculta.
    expect((await request(a).post(`/api/v1/admin/resenas/${REVIEW}/moderar`).set('Authorization', support)
      .send({ estado: 'reportada', motivo: 'Lenguaje ofensivo hacia el personal' })).status).toBe(400);
    // Finanzas no modera (support_operations).
    expect((await request(a).post(`/api/v1/admin/resenas/${REVIEW}/moderar`).set('Authorization', token('administrador-finanzas'))
      .send({ estado: 'oculta', motivo: 'Lenguaje ofensivo hacia el personal' })).status).toBe(403);
  });

  it('PR-113-005 · PB-48 · ticket a nombre de un hogar o de un responsable (uno solo) y aviso con su destino; finanzas no envía avisos [BACKEND-3 G7.1, G7.5, Anexo B]', async () => {
    const { app: a, calls } = app();
    const ops = token('administrador-operaciones');
    const ticket = { tipo: 'otro', prioridad: 'baja', asunto: 'Consulta', mensaje: 'Pregunta por teléfono', motivo: 'El hogar llamó a soporte' };
    expect((await request(a).post('/api/v1/admin/tickets').set('Authorization', ops).send({ ...ticket, idUsuario: HOUSEHOLD, idResponsable: MANAGER })).status).toBe(400);
    expect((await request(a).post('/api/v1/admin/tickets').set('Authorization', ops).send(ticket)).status).toBe(400);
    expect((await request(a).patch(`/api/v1/admin/tickets/${REVIEW}`).set('Authorization', ops).send({ motivo: 'Sin cambios a propósito' })).status).toBe(400);

    const notice = { titulo: 'Mantenimiento', mensaje: 'La app estará en mantenimiento', motivo: 'Aviso programado' };
    expect((await request(a).post('/api/v1/admin/notificaciones').set('Authorization', ops).send({ ...notice, destino: 'rol', idDestino: HOUSEHOLD })).status).toBe(400);
    expect((await request(a).post('/api/v1/admin/notificaciones').set('Authorization', ops).send({ ...notice, destino: 'usuario' })).status).toBe(400);
    expect((await request(a).post('/api/v1/admin/notificaciones').set('Authorization', token('administrador-finanzas'))
      .send({ ...notice, destino: 'rol', rol: 'hogar' })).status).toBe(403);
    expect(calls).toEqual([]);

    const sent = await request(a).post('/api/v1/admin/notificaciones').set('Authorization', ops).send({ ...notice, destino: 'usuario', idDestino: HOUSEHOLD });
    expect(sent.status).toBe(202);
    expect(sent.body).toEqual({ idAviso: REVIEW, destino: 'usuario', idDestino: HOUSEHOLD, estado: 'en_cola' });
    expect(calls).toEqual([['send', { title: 'Mantenimiento', message: 'La app estará en mantenimiento', target: { type: 'usuario', id: HOUSEHOLD } }, 'Aviso programado']]);
  });
});
