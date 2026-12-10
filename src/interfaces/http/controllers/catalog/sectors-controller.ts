import type { RequestHandler } from 'express';
import type { SectorRecord, SectorService } from '../../../../application/catalog/contract.js';
import { resourceId } from '../../params.js';
import { getActor, getAdminReason } from '../../request-context.js';
import {
  adminSectorsQuerySchema, newSectorSchema, publicSectorsQuerySchema, sectorChangeSchema,
} from '../../schemas/admin/sectors.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

const toSector = (s: SectorRecord) => ({ idSector: s.sectorId, nombre: s.name, provincia: s.province, activo: s.active, fechaCreacion: s.createdAt.toISOString() });

/** `GET /catalogo/sectores` (público, DEC-08): solo los activos, por nombre. */
export const publicSectorsController = (svc: SectorService): RequestHandler => async (req, res) => {
  const q = parseQuery(publicSectorsQuerySchema, req);
  const items = await svc.listActive({ ...(q.provincia ? { province: q.provincia } : {}), ...(q.q ? { q: q.q } : {}) });
  res.json({ elementos: items.map((s) => ({ idSector: s.sectorId, nombre: s.name, provincia: s.province })) });
};

/** `GET /admin/sectores` (superadmin y operaciones): todos, con filtros y paginado. */
export const listSectorsController = (svc: SectorService): RequestHandler => async (req, res) => {
  const q = parseQuery(adminSectorsQuerySchema, req);
  const page = await svc.list(getActor(res), {
    ...(q.provincia ? { province: q.provincia } : {}), ...(q.q ? { q: q.q } : {}), ...(q.activo ? { active: q.activo === 'true' } : {}),
    ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
  });
  res.json({ elementos: page.items.map(toSector), pagina: page.page, limite: page.limit, total: page.total });
};

export const getSectorController = (svc: SectorService): RequestHandler => async (req, res) => {
  res.json(toSector(await svc.get(getActor(res), resourceId(req))));
};

export const createSectorController = (svc: SectorService): RequestHandler => async (req, res) => {
  const body = parseBody(newSectorSchema, req);
  res.status(201).json(toSector(await svc.create(getActor(res), { name: body.nombre, province: body.provincia }, getAdminReason(res))));
};

export const updateSectorController = (svc: SectorService): RequestHandler => async (req, res) => {
  const body = parseBody(sectorChangeSchema, req);
  const sector = await svc.update(getActor(res), resourceId(req), {
    ...(body.nombre !== undefined ? { name: body.nombre } : {}), ...(body.provincia !== undefined ? { province: body.provincia } : {}),
    ...(body.activo !== undefined ? { active: body.activo } : {}),
  }, getAdminReason(res));
  res.json(toSector(sector));
};

export const deleteSectorController = (svc: SectorService): RequestHandler => async (req, res) => {
  await svc.delete(getActor(res), resourceId(req), getAdminReason(res));
  res.status(204).end();
};
