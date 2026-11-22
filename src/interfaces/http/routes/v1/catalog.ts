import type { CasosDeUso } from '../../../../application/use-cases.js';
import {
  addonsController, categoriesController, companyProfileController, compareController, freeSlotsController,
} from '../../controllers/catalog/catalog-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Catálogo público y comparación de empresas para el hogar (CP3.1). */
export function catalogRoutes(casos: CasosDeUso): RouteDefinition[] {
  const catalog = casos.catalog;
  return [
    route({ method: 'get', path: '/catalogo/categorias', roles: ['anonymous'], handler: categoriesController(catalog) }),
    route({ method: 'get', path: '/catalogo/servicios-adicionales', roles: ['anonymous'], handler: addonsController(catalog) }),
    route({ method: 'get', path: '/hogar/empresas', roles: ['hogar'], handler: compareController(catalog) }),
    route({ method: 'get', path: '/hogar/empresas/:id', roles: ['hogar'], handler: companyProfileController(catalog) }),
    route({ method: 'get', path: '/hogar/empresas/:id/cupos', roles: ['hogar'], handler: freeSlotsController(catalog) }),
  ];
}
