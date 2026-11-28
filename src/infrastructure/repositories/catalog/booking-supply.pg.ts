import type { Pool } from 'pg';
import type { BookingQuote, BookingSupply } from '../../../domain/catalog/repositories/booking-supply.js';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { Mandato } from '../../../shared/mandate.js';
import { numericACentavos } from '../../db/money-pg.js';
import { RepositorioPg } from '../pg-repository.js';

/** Tarifas vigentes y cupos para agendar (módulo catalog, §5.3). Único lugar que cambia `cupos_ocupados`. */
export const MANDATO: Mandato = 'LE';

export class BookingSupplyPg extends RepositorioPg implements BookingSupply {
  constructor(pool: Pool) {
    super(pool);
  }

  async quote(companyId: string, categoryId: string, addonIds: readonly string[], tx?: Transaccion): Promise<BookingQuote | null> {
    const service = (await this.consultar<{ precio: string; duracion_estimada: number }>(tx,
      `select se.precio, se.duracion_estimada
         from public.servicio_empresa se join public.empresa e on e.id_empresa = se.id_empresa
        where se.id_empresa = $1 and se.id_categoria = $2 and e.estado_operativo = 'certificada'`, [companyId, categoryId])).rows[0];
    if (!service) return null;
    const unique = [...new Set(addonIds)];
    const offered = unique.length === 0 ? [] : (await this.consultar<{ id_servicio_adicional: string; nombre: string; precio: string }>(tx,
      `select esa.id_servicio_adicional, a.nombre, esa.precio
         from public.empresa_servicio_adicional esa join public.servicio_adicional a using (id_servicio_adicional)
        where esa.id_empresa = $1 and esa.id_servicio_adicional = any($2::uuid[])
        order by a.nombre, esa.id_servicio_adicional`, [companyId, unique])).rows;
    const found = new Set(offered.map((a) => a.id_servicio_adicional));
    return {
      categoryPriceCents: numericACentavos(service.precio),
      durationMinutes: service.duracion_estimada,
      addons: offered.map((a) => ({ addonId: a.id_servicio_adicional, name: a.nombre, priceCents: numericACentavos(a.precio) })),
      missingAddonIds: unique.filter((id) => !found.has(id)),
    };
  }

  async slotStart(slotId: string, companyId: string): Promise<Date | null> {
    const r = await this.consultar<{ fecha_hora_inicio: Date }>(undefined,
      `select fecha_hora_inicio from public.cupo
        where id_cupo = $1 and id_empresa = $2 and cupos_ocupados < capacidad and fecha_hora_inicio > now()`, [slotId, companyId]);
    return r.rows[0]?.fecha_hora_inicio ?? null;
  }

  async occupySlot(slotId: string, companyId: string, startsAt: Date, tx: Transaccion): Promise<boolean> {
    // RN-10: un solo UPDATE condicional. Con dos hogares por el último lugar, solo uno ve 1 fila afectada; el otro
    // espera el bloqueo de la fila, vuelve a evaluar la condición con el valor ya confirmado y no afecta ninguna.
    const r = await this.consultar(tx,
      `update public.cupo set cupos_ocupados = cupos_ocupados + 1
        where id_cupo = $1 and id_empresa = $2 and cupos_ocupados < capacidad and fecha_hora_inicio > now()
          and fecha_hora_inicio = $3`, [slotId, companyId, startsAt]);
    return (r.rowCount ?? 0) > 0;
  }

  async releaseSlot(slotId: string, tx: Transaccion): Promise<void> {
    await this.consultar(tx, 'update public.cupo set cupos_ocupados = cupos_ocupados - 1 where id_cupo = $1 and cupos_ocupados > 0', [slotId]);
  }
}
