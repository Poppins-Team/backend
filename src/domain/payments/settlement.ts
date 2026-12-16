
/** Un pago entra en la liquidación solo si está aprobado, su reserva está completada y aún está por liquidar. */
export function isSettleable(p: { state: string; bookingState: string; settlementState: string }): boolean {
  return p.state === 'aprobado' && p.bookingState === 'completada' && p.settlementState === 'por_liquidar';
}

/** Lo que se le transfiere a la empresa: neto de los pagos elegibles − cargos + abonos (puede ser negativo). */
export function settlementTotalCents(paymentsNetCents: number, chargesCents: number, creditsCents: number): number {
  return paymentsNetCents - chargesCents + creditsCents;
}
