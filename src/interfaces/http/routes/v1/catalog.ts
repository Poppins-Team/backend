import type { UseCases } from '../../../../application/use-cases.js';
import {
  addonsController, categoriesController, companyProfileController, compareController, featuredController, freeSlotsController,
} from '../../controllers/catalog/catalog-controller.js';
import { publicSectorsController } from '../../controllers/catalog/sectors-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Catálogo público y comparación de empresas para el hogar (CP3.1). */
export function catalogRoutes(cases: UseCases): RouteDefinition[] {
  const catalog = cases.catalog;
  return [
    route({ method: 'get', path: '/catalogo/categorias', roles: ['anonymous'], handler: categoriesController(catalog) }),
    route({ method: 'get', path: '/catalogo/servicios-adicionales', roles: ['anonymous'], handler: addonsController(catalog) }),
    // BACKEND-3 G2 (DEC-08): empresas y hogares escogen el sector de esta lista.
    route({ method: 'get', path: '/catalogo/sectores', roles: ['anonymous'], handler: publicSectorsController(cases.sectors) }),
    route({ method: 'get', path: '/hogar/empresas', roles: ['hogar'], handler: compareController(catalog) }),
    // Antes de /:id para que 'destacadas' no se tome como un id.
    route({ method: 'get', path: '/hogar/empresas/destacadas', roles: ['hogar'], handler: featuredController(catalog) }),
    route({ method: 'get', path: '/hogar/empresas/:id', roles: ['hogar'], handler: companyProfileController(catalog) }),
    route({ method: 'get', path: '/hogar/empresas/:id/cupos', roles: ['hogar'], handler: freeSlotsController(catalog) }),
  ];
}
