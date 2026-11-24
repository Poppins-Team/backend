import type { CatalogAdmin, CatalogDeleteResult } from '../../domain/catalog/repositories/catalog-admin.js';
import type { UnidadDeTrabajo } from '../../domain/common/unit-of-work.js';
import { Conflicto, NoEncontrado } from '../../shared/errors.js';
import type { RecordAudit } from '../audit/contract.js';
import type { CatalogAdminService } from './contract.js';

export interface CatalogAdminDeps {
  catalog: CatalogAdmin;
  audit: RecordAudit;
  unitOfWork: UnidadDeTrabajo;
}

/** Catálogo general (CP6.5). Cada escritura y su fila de bitácora van en la misma transacción. */
export function createCatalogAdminService(deps: CatalogAdminDeps): CatalogAdminService {
  const categoryNotFound = () => new NoEncontrado('Categoría no encontrada', 'categoria_no_encontrada');
  const addonNotFound = () => new NoEncontrado('Servicio adicional no encontrado', 'adicional_no_encontrado');

  function checkDelete(result: CatalogDeleteResult, notFound: () => Error, what: string): void {
    if (result === 'not_found') throw notFound();
    if (result === 'in_use') throw new Conflicto(`${what} está en uso y no se puede borrar`, 'en_uso');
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
      const id = await deps.unitOfWork.ejecutar(async (tx) => {
        const created = await deps.catalog.createCategory(input, tx);
        await deps.audit({ actor, action: 'crear_categoria', entity: 'categoria_servicio', entityId: created }, tx);
        return created;
      });
      return category(id);
    },

    async updateCategory(actor, id, changes) {
      await deps.unitOfWork.ejecutar(async (tx) => {
        if (!(await deps.catalog.updateCategory(id, changes, tx))) throw categoryNotFound();
        await deps.audit({ actor, action: 'editar_categoria', entity: 'categoria_servicio', entityId: id }, tx);
      });
      return category(id);
    },

    async deleteCategory(actor, id) {
      await deps.unitOfWork.ejecutar(async (tx) => {
        checkDelete(await deps.catalog.deleteCategory(id, tx), categoryNotFound, 'La categoría');
        await deps.audit({ actor, action: 'eliminar_categoria', entity: 'categoria_servicio', entityId: id }, tx);
      });
    },

    listAddons: () => deps.catalog.listAddons(),
    getAddon: (_actor, id) => addon(id),

    async createAddon(actor, name) {
      const id = await deps.unitOfWork.ejecutar(async (tx) => {
        const created = await deps.catalog.createAddon(name, tx);
        await deps.audit({ actor, action: 'crear_servicio_adicional', entity: 'servicio_adicional', entityId: created }, tx);
        return created;
      });
      return addon(id);
    },

    async updateAddon(actor, id, name) {
      await deps.unitOfWork.ejecutar(async (tx) => {
        if (!(await deps.catalog.updateAddon(id, name, tx))) throw addonNotFound();
        await deps.audit({ actor, action: 'editar_servicio_adicional', entity: 'servicio_adicional', entityId: id }, tx);
      });
      return addon(id);
    },

    async deleteAddon(actor, id) {
      await deps.unitOfWork.ejecutar(async (tx) => {
        checkDelete(await deps.catalog.deleteAddon(id, tx), addonNotFound, 'El servicio adicional');
        await deps.audit({ actor, action: 'eliminar_servicio_adicional', entity: 'servicio_adicional', entityId: id }, tx);
      });
    },
  };
}
