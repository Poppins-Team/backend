import type { Sectors, SectorRecord } from '../../domain/catalog/repositories/sectors.js';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import { Conflict, NotFound } from '../../shared/errors.js';
import { normalizePagination } from '../../shared/pagination.js';
import type { AssertDeletable } from '../administration/contract.js';
import type { RecordAudit } from '../audit/contract.js';
import type { ResolveSector, SectorService } from './contract.js';

export interface SectorServiceDeps {
  sectors: Sectors;
  audit: RecordAudit;
  unitOfWork: UnitOfWork;
  assertDeletable: AssertDeletable;
}

/** Hasta cuántos sectores devuelve la lista pública (la app filtra por provincia o por texto). */
export const PUBLIC_SECTORS_MAX = 1000;

const notFound = () => new NotFound('Sector no encontrado', 'sector_not_found');
const taken = () => new Conflict('Ya existe un sector con ese nombre en esa provincia', 'sector_name_taken');

/** Lo que va a la bitácora de un sector (no tiene datos personales). */
const fields = (s: SectorRecord) => ({ nombre: s.name, provincia: s.province, activo: s.active });

/** Catálogo de sectores (BACKEND-3 G2, DEC-08). Cada escritura y su fila de bitácora (con el motivo) van en la misma transacción. */
export function createSectorService(deps: SectorServiceDeps): SectorService {
  async function sector(id: string) {
    return (await deps.sectors.get(id)) ?? Promise.reject(notFound());
  }

  return {
    async listActive(filter) {
      return (await deps.sectors.list({ ...filter, active: true }, { limit: PUBLIC_SECTORS_MAX, offset: 0 })).items;
    },

    async list(_actor, filter) {
      const { page, limit, offset } = normalizePagination(filter);
      const { page: _p, limit: _l, ...rest } = filter;
      const r = await deps.sectors.list(rest, { limit, offset });
      return { items: r.items, page, limit, total: r.total };
    },

    get: (_actor, id) => sector(id),

    async create(actor, input, reason) {
      const id = await deps.unitOfWork.run(async (tx) => {
        const created = await deps.sectors.create(input, tx);
        if (created.kind === 'duplicate') throw taken();
        const after = await deps.sectors.get(created.sectorId, tx);
        await deps.audit({
          actor, action: 'crear_sector', entity: 'sector', entityId: created.sectorId, newValue: after ? JSON.stringify(fields(after)) : null, reason,
        }, tx);
        return created.sectorId;
      });
      return sector(id);
    },

    async update(actor, id, changes, reason) {
      await deps.unitOfWork.run(async (tx) => {
        const before = await deps.sectors.get(id, tx);
        if (!before) throw notFound();
        const result = await deps.sectors.update(id, changes, tx);
        if (result === 'not_found') throw notFound();
        if (result === 'duplicate') throw taken();
        const after = (await deps.sectors.get(id, tx))!;
        const b = fields(before);
        const a = fields(after);
        const keys = (Object.keys(a) as (keyof typeof a)[]).filter((k) => a[k] !== b[k]);
        // Activar o desactivar tiene su propia acción (como las categorías, DEC-17); lo demás es una edición.
        const toggled = before.active !== after.active;
        const action = toggled && keys.length === 1 ? (after.active ? 'activar_sector' : 'desactivar_sector') : 'editar_sector';
        await deps.audit({
          actor, action, entity: 'sector', entityId: id, reason,
          previousValue: JSON.stringify(Object.fromEntries(keys.map((k) => [k, b[k]]))),
          newValue: JSON.stringify(Object.fromEntries(keys.map((k) => [k, a[k]]))),
        }, tx);
      });
      return sector(id);
    },

    async delete(actor, id, reason) {
      await deps.unitOfWork.run(async (tx) => {
        const before = await deps.sectors.get(id, tx);
        if (!before) throw notFound();
        // §3.6: un sector que usa una zona o una dirección no se borra; se desactiva.
        await deps.assertDeletable('sector', id, tx);
        if (!(await deps.sectors.delete(id, tx))) throw notFound();
        await deps.audit({ actor, action: 'eliminar_sector', entity: 'sector', entityId: id, previousValue: JSON.stringify(fields(before)), reason }, tx);
      });
    },
  };
}

/** D-4: el sector activo de un `idSector` (zonas, direcciones y registro de empresa). */
export function createResolveSector(deps: { sectors: Pick<Sectors, 'get'> }): ResolveSector {
  return async (sectorId, tx) => {
    const s = await deps.sectors.get(sectorId, tx);
    if (!s || !s.active) throw notFound();
    return { sectorId: s.sectorId, name: s.name, province: s.province };
  };
}
