import type { GeocodingService, GeoPoint } from '../../domain/identity/ports.js';
import { isInDominicanRepublic } from '../../domain/identity/ports.js';
import type { Clock } from '../../shared/clock.js';
import { RateLimitExceeded, ValidationError } from '../../shared/errors.js';
import type { ReverseGeocodingService } from './contract.js';

export interface ReverseGeocodingDeps {
  geocoding: GeocodingService;
  clock: Clock;
  /** Consultas por cuenta en la ventana (CO-8: 20 por hora). */
  maxPerWindow?: number;
  windowMs?: number;
}

/**
 * `GET /hogar/geocodificacion/inversa` (CO-8): sugiere calle, sector y ciudad para el pin que marca el hogar. Límite
 * propio de 20 consultas por hora por cuenta (cada llamada puede costar en Google), en memoria: con una sola
 * instancia (D-8) es exacto; con varias, aplica a cada una. Cada consulta cuenta aunque el servicio no responda.
 */
export function createReverseGeocodingService(deps: ReverseGeocodingDeps): ReverseGeocodingService {
  const max = deps.maxPerWindow ?? 20;
  const windowMs = deps.windowMs ?? 3_600_000;
  const calls = new Map<string, number[]>();

  function register(authId: string): void {
    const now = deps.clock.now().getTime();
    const recent = (calls.get(authId) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      calls.set(authId, recent);
      throw new RateLimitExceeded('Demasiadas consultas de ubicación; intente más tarde', 'geocoding_rate_limit');
    }
    recent.push(now);
    calls.set(authId, recent);
    // Limpieza oportunista: una cuenta que dejó de consultar no se queda en memoria.
    if (calls.size > 10_000) for (const [id, times] of calls) if (times.every((t) => now - t >= windowMs)) calls.delete(id);
  }

  return {
    async reverse(actor, point: GeoPoint) {
      if (!isInDominicanRepublic(point)) throw new ValidationError('El punto está fuera de República Dominicana', undefined, 'location_out_of_range');
      register(actor.authId);
      return (await deps.geocoding.reverse(point)) ?? { street: null, sector: null, city: null };
    },
  };
}
