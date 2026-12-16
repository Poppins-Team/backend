/** Expresiones SQL compartidas para el reporte de ingresos (CP6.5) y totales de pagos (BE-015). */

export const INCOME_SUMS = `count(*)::int as pagos,
  coalesce(sum(p.monto_cobrado), 0)::numeric(14,2) as bruto,
  coalesce(sum(p.monto_reembolsado), 0)::numeric(14,2) as reembolsado,
  coalesce(sum(p.comision_poppins), 0)::numeric(14,2) as comision,
  coalesce(sum(p.monto_neto), 0)::numeric(14,2) as neto`;

export const INCOME_STATES = `p.estado in ('aprobado', 'reembolsado')`;