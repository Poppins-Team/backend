import { describe, expect, it } from 'vitest';
import type { AuditEvent } from '../../../src/application/audit/contract.js';
import { createAdminBookingQueryService } from '../../../src/application/bookings/admin-booking-queries.js';
import type { AdminBookingDetail, AdminBookingFilter } from '../../../src/domain/bookings/repositories/admin-booking-queries.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';

/** CO-4: consulta de reservas del administrador con dobles en memoria. */
const admin = (level: NonNullable<ActorContext['level']>): ActorContext => ({ authId: 'a', role: 'administrador', profileId: `adm-${level}`, aal: 'aal2', accountStatus: 'active', level });

const detail: AdminBookingDetail = {
  bookingId: 'r-1', code: 'PP-AAAAAA', state: 'confirmada', startsAt: new Date('2026-12-01T14:00:00Z'), createdAt: new Date('2026-11-28T10:00:00Z'),
  companyId: 'e-1', companyName: 'Limpia', categoryName: 'General', sector: 'Naco', totalCents: 247_800, requiresReview: false, reviewReason: null, householdId: 'h-1',
  address: { alias: 'Casa', street: 'Calle 1 #5', sector: 'Naco', city: 'Santo Domingo', latitude: 18.4861, longitude: -69.9312 }, rooms: 3, notes: null, cancellationReason: null,
  breakdown: { categoryPriceCents: 180_000, addons: [{ name: 'Nevera', priceCents: 30_000 }], subtotalCents: 210_000, itbisCents: 37_800, totalCents: 247_800 },
  payment: null, staff: null, arrivedAt: null, startedAt: null, endedAt: null, milestones: [], incidents: [], tickets: [],
};

function setup(found = true) {
  const filters: { filter: AdminBookingFilter; page: { limit: number; offset: number } }[] = [];
  const audits: AuditEvent[] = [];
  const service = createAdminBookingQueryService({
    queries: {
      list: async (filter, page) => { filters.push({ filter, page }); return { items: [], total: 0 }; },
      get: async (id) => (found && id === 'r-1' ? detail : null),
    },
    audit: async (e) => { audits.push(e); },
  });
  return { service, filters, audits };
}

describe('consulta de reservas del administrador', () => {
  it('PR-104-001 · superadmin, operaciones y soporte ven la calle y la ciudad; finanzas solo el sector; cada detalle queda en la bitácora [RS-18, S13, S15]', async () => {
    const { service, audits } = setup();
    for (const level of ['superadmin', 'operaciones', 'soporte'] as const) {
      expect((await service.get(admin(level), 'r-1')).address).toEqual({ alias: 'Casa', street: 'Calle 1 #5', sector: 'Naco', city: 'Santo Domingo', latitude: 18.4861, longitude: -69.9312 });
    }
    const finance = await service.get(admin('finanzas'), 'r-1');
    expect(finance.address).toEqual({ alias: null, street: null, sector: 'Naco', city: null, latitude: null, longitude: null });
    expect(JSON.stringify(finance)).not.toContain('Calle 1');
    expect(audits).toHaveLength(4);
    expect(audits[3]).toMatchObject({ action: 'ver_reserva', entity: 'reserva', entityId: 'r-1' });
  });

  it('PR-104-002 · una reserva que no existe es 404 y no deja bitácora; el listado pagina con P6 y pasa los filtros [P6, S3]', async () => {
    const missing = setup(false);
    await expect(missing.service.get(admin('soporte'), 'r-1')).rejects.toMatchObject({ httpStatus: 404, code: 'booking_not_found' });
    expect(missing.audits).toEqual([]);

    const { service, filters } = setup();
    const from = new Date('2026-12-01T00:00:00Z');
    expect(await service.list(admin('finanzas'), { state: 'confirmada', companyId: 'e-1', from, code: 'pp-aaaaaa', page: 3, limit: 500 }))
      .toEqual({ items: [], page: 3, limit: 50, total: 0 });
    expect(filters[0]).toEqual({ filter: { state: 'confirmada', companyId: 'e-1', from, code: 'pp-aaaaaa' }, page: { limit: 50, offset: 100 } });
    await service.list(admin('finanzas'), {});
    expect(filters[1]).toEqual({ filter: {}, page: { limit: 20, offset: 0 } });
  });
});
