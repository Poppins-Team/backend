import type { Request, Response } from 'express';
import type { OnBehalfOfCompany } from '../../../../application/catalog/contract.js';

/**
 * BACKEND-3 G4 (§3.1): a nombre de qué empresa actúa una petición y cómo se llama el parámetro del recurso hijo (zona,
 * categoría, cupo...). La empresa misma no indica nada; el administrador, la empresa de `:id` y su motivo. Así un
 * mismo controlador sirve a `/empresa/zonas/:id` y a `/admin/empresas/:id/zonas/:idZona`.
 */
export interface CompanyScope {
  onBehalf(req: Request, res: Response): Promise<OnBehalfOfCompany | undefined>;
  /** Nombre del parámetro del recurso hijo en la ruta. */
  param: string;
}

/** La propia empresa del responsable (rutas /empresa). */
export const OWN_COMPANY: CompanyScope = { onBehalf: () => Promise.resolve(undefined), param: 'id' };
