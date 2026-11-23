import { porcentajeDe } from '../../shared/money.js';
import type { BookingState } from './repositories/bookings.js';

/** Porcentajes de la configuración (`PENALIDAD_CANCELACION_*`, D-28). */
export interface CancellationPenalties {
  confirmedPercent: number;
  onTheWayPercent: number;
}

export type CancellationPreview =
  | { allowed: true; state: BookingState; percent: number; chargedCents: number; retainedCents: number; refundCents: number }
  | { allowed: false; state: BookingState; reason: 'en_ejecucion' | 'terminal' };

/**
 * §7.4 (D-28): lo que se retiene y se reembolsa si el hogar cancela ahora.
 * - `agendada`: no hubo cobro, no hay nada que retener ni reembolsar.
 * - `confirmada` / `en_camino`: se retiene el porcentaje del cobrado, redondeando a favor del hogar.
 * - `en_ejecucion` / `completada`: no se cancela; la vía es el ticket (RF-13). `cancelada` es terminal.
 */
export function cancellationPreview(state: BookingState, chargedCents: number | null, p: CancellationPenalties): CancellationPreview {
  switch (state) {
    case 'agendada':
      return { allowed: true, state, percent: 0, chargedCents: 0, retainedCents: 0, refundCents: 0 };
    case 'confirmada':
    case 'en_camino': {
      const percent = state === 'confirmada' ? p.confirmedPercent : p.onTheWayPercent;
      const charged = chargedCents ?? 0;
      const retainedCents = porcentajeDe(charged, percent, 'abajo');
      return { allowed: true, state, percent, chargedCents: charged, retainedCents, refundCents: charged - retainedCents };
    }
    case 'en_ejecucion':
    case 'completada':
      return { allowed: false, state, reason: 'en_ejecucion' };
    case 'cancelada':
      return { allowed: false, state, reason: 'terminal' };
  }
}
