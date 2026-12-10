import type { UseCases } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import {
  createSectorController, deleteSectorController, getSectorController, listSectorsController, updateSectorController,
} from '../../controllers/catalog/sectors-controller.js';
import { adminWrite } from '../admin-write.js';
import { route, type RouteDefinition } from '../route.js';

/** Administración: catálogo de sectores (BACKEND-3 G2, DEC-08). Solo superadmin y operaciones (`manage_sectors`). */
export function adminSectorRoutes(cases: UseCases): RouteDefinition[] {
  const svc = cases.sectors;
  const roles = ['administrador'] as const;
  const levels = levelsFor('manage_sectors');
  const write = adminWrite('manage_sectors');
  return [
    route({ method: 'get', path: '/admin/sectores', roles, levels, aal2: true, handler: listSectorsController(svc) }),
    route({ method: 'get', path: '/admin/sectores/:id', roles, levels, aal2: true, handler: getSectorController(svc) }),
    write({ method: 'post', path: '/admin/sectores', handler: createSectorController(svc) }),
    write({ method: 'patch', path: '/admin/sectores/:id', handler: updateSectorController(svc) }),
    write({ method: 'delete', path: '/admin/sectores/:id', handler: deleteSectorController(svc) }),
  ];
}
