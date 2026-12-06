import type { CatalogAdmin, CatalogDeleteResult, CategoryRecord } from '../../domain/catalog/repositories/catalog-admin.js';
import type { UnitOfWork } from '../../domain/common/unit-of-work.js';
import { Conflict, NotFound } from '../../shared/errors.js';
import type { RecordAudit } from '../audit/contract.js';
import type { CatalogAdminService } from './contract.js';

export interface CatalogAdminDeps {
  catalog: CatalogAdmin;
  audit: RecordAudit;
  unitOfWork: UnitOfWork;
}

/** Catálogo general (CP6.5). Cada escritura y su fila de bitácora van en la misma transacción. */
export function createCatalogAdminService(deps: CatalogAdminDeps): CatalogAdminService {
  const categoryNotFound = () => new NotFound('Categoría no encontrada', 'category_not_found');
  const addonNotFound = () => new NotFound('Servicio adicional no encontrado', 'addon_not_found');

  function checkDelete(result: CatalogDeleteResult, notFound: () => Error, what: string): void {
    if (result === 'not_found') throw notFound();
    if (result === 'in_use') throw new Conflict(`${what} está en uso y no se puede borrar`, 'in_use');
  }

  /** Los campos de la categoría que van a la bitácora (sin datos sensibles). */
  const fields = (c: CategoryRecord) => ({
    nombre: c.name, descripcion: c.description, codigo: c.code, activa: c.active, orden: c.order,
    precioReferencialCentavos: c.referencePriceCents, duracionReferencialMinutos: c.referenceDurationMinutes,
  });
  const snapshot = (c: CategoryRecord): string => JSON.stringify(fields(c));
  /** Editar: solo los campos que cambiaron, antes y después (JSON de los campos cambiados, DB-013). */
  function changed(before: CategoryRecord, after: CategoryRecord): { previous: string; next: string } {
    const b = fields(before);
    const a = fields(after);
    const keys = (Object.keys(a) as (keyof typeof a)[]).filter((k) => a[k] !== b[k]);
    return {
      previous: JSON.stringify(Object.fromEntries(keys.map((k) => [k, b[k]]))),
      next: JSON.stringify(Object.fromEntries(keys.map((k) => [k, a[k]]))),
    };
  }

  async function category(id: string) {
    const c = await deps.catalog.getCategory(id);
    if (!c) throw categoryNotFound();
    return c;
  }

  async function addon(id: string) {
    const a = await deps.catalog.getAddon(id);
    if (!a) throw addonNotFound();
    return a;
  }

  return {
    listCategories: () => deps.catalog.listCategories(),
    getCategory: (_actor, id) => category(id),

    async createCategory(actor, input) {
      const id = await deps.unitOfWork.run(async (tx) => {
        const created = await deps.catalog.createCategory(input, tx);
        const after = await deps.catalog.getCategory(created, tx);
        await deps.audit({
          actor, action: 'crear_categoria', entity: 'categoria_servicio', entityId: created, newValue: after ? snapshot(after) : null,
        }, tx);
        return created;
      });
      return category(id);
    },

    async updateCategory(actor, id, changes) {
      await deps.unitOfWork.run(async (tx) => {
        const before = await deps.catalog.getCategory(id, tx);
        if (!before || !(await deps.catalog.updateCategory(id, changes, tx))) throw categoryNotFound();
        const after = await deps.catalog.getCategory(id, tx);
        // Activar o desactivar tiene su propia acción en la bitácora (DEC-17); lo demás es una edición.
        const toggled = changes.active !== undefined && changes.active !== before.active;
        const others = Object.keys(changes).some((k) => k !== 'active');
        const diff = after ? changed(before, after) : { previous: snapshot(before), next: null };
        const entry = { actor, entity: 'categoria_servicio', entityId: id, previousValue: diff.previous, newValue: diff.next };
        if (toggled) await deps.audit({ ...entry, action: changes.active ? 'activar_categoria' : 'desactivar_categoria' }, tx);
        if (others || !toggled) await deps.audit({ ...entry, action: 'editar_categoria' }, tx);
      });
      return category(id);
    },

    async deleteCategory(actor, id) {
      await deps.unitOfWork.run(async (tx) => {
        const before = await deps.catalog.getCategory(id, tx);
        checkDelete(await deps.catalog.deleteCategory(id, tx), categoryNotFound, 'La categoría');
        await deps.audit({
          actor, action: 'eliminar_categoria', entity: 'categoria_servicio', entityId: id, previousValue: before ? snapshot(before) : null,
        }, tx);
      });
    },

    listAddons: () => deps.catalog.listAddons(),
    getAddon: (_actor, id) => addon(id),

    async createAddon(actor, name) {
      const id = await deps.unitOfWork.run(async (tx) => {
        const created = await deps.catalog.createAddon(name, tx);
        await deps.audit({ actor, action: 'crear_servicio_adicional', entity: 'servicio_adicional', entityId: created }, tx);
        return created;
      });
      return addon(id);
    },

    async updateAddon(actor, id, name) {
      await deps.unitOfWork.run(async (tx) => {
        if (!(await deps.catalog.updateAddon(id, name, tx))) throw addonNotFound();
        await deps.audit({ actor, action: 'editar_servicio_adicional', entity: 'servicio_adicional', entityId: id }, tx);
      });
      return addon(id);
    },

    async deleteAddon(actor, id) {
      await deps.unitOfWork.run(async (tx) => {
        checkDelete(await deps.catalog.deleteAddon(id, tx), addonNotFound, 'El servicio adicional');
        await deps.audit({ actor, action: 'eliminar_servicio_adicional', entity: 'servicio_adicional', entityId: id }, tx);
      });
    },
  };
}
