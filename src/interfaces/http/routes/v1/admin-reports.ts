import type { CasosDeUso } from '../../../../application/use-cases.js';
import { levelsFor } from '../../../../application/identity/contract.js';
import {
  auditLogController, createAddonController, createCategoryController, deleteAddonController, deleteCategoryController, getAddonAdminController,
  getCategoryAdminController, listAddonsAdminController, listCategoriesAdminController, reportController, updateAddonController,
  updateCategoryController,
} from '../../controllers/admin/reports-controller.js';
import { route, type RouteDefinition } from '../route.js';

/**
 * Administración: reportes (todos los niveles), catálogo (superadmin y operaciones) y bitácora (solo superadmin)
 * (CP6.5, §6.4).
 */
export function adminReportRoutes(casos: CasosDeUso): RouteDefinition[] {
  const roles = ['administrador'] as const;
  const catalog = casos.admin.catalog;
  const c = levelsFor('manage_catalog');
  const r = (method: 'get' | 'post' | 'patch' | 'delete', path: string, handler: RouteDefinition['handler']) =>
    route({ method, path, roles, levels: c, aal2: true, handler });
  return [
    route({ method: 'get', path: '/admin/reportes/:tipo', roles, levels: levelsFor('view_reports'), aal2: true, handler: reportController(casos.admin.reports) }),
    r('get', '/admin/categorias', listCategoriesAdminController(catalog)),
    r('post', '/admin/categorias', createCategoryController(catalog)),
    r('get', '/admin/categorias/:id', getCategoryAdminController(catalog)),
    r('patch', '/admin/categorias/:id', updateCategoryController(catalog)),
    r('delete', '/admin/categorias/:id', deleteCategoryController(catalog)),
    r('get', '/admin/servicios-adicionales', listAddonsAdminController(catalog)),
    r('post', '/admin/servicios-adicionales', createAddonController(catalog)),
    r('get', '/admin/servicios-adicionales/:id', getAddonAdminController(catalog)),
    r('patch', '/admin/servicios-adicionales/:id', updateAddonController(catalog)),
    r('delete', '/admin/servicios-adicionales/:id', deleteAddonController(catalog)),
    route({ method: 'get', path: '/admin/bitacora', roles, levels: levelsFor('view_audit_log'), aal2: true, handler: auditLogController(casos.admin.auditLog) }),
  ];
}
