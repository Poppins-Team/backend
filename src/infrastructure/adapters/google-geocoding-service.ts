import { isInDominicanRepublic, type GeocodingService, type GeoPoint, type SuggestedAddress } from '../../domain/identity/ports.js';
import type { Logger } from '../../shared/log.js';

export interface GoogleGeocodingOptions {
  serverKey: string;
  logger: Logger;
  /** Tiempo máximo por llamada (CO-8: 5 s). */
  timeoutMs?: number;
  /** Para pruebas. */
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

const DEFAULT_BASE = 'https://maps.googleapis.com/maps/api/geocode/json';

interface GoogleComponent { long_name: string; types: string[] }
interface GoogleResult { geometry?: { location?: { lat: number; lng: number } }; address_components?: GoogleComponent[] }
interface GoogleResponse { status: string; results?: GoogleResult[] }

/**
 * Geocodificación con la Geocoding API de Google (CO-8). Siempre restringida a República Dominicana y en español.
 * Nunca lanza ni registra la llave (la URL la lleva en el parámetro `key`: el log solo guarda el nombre del error y el
 * estado que responde Google). Un resultado fuera del país se descarta.
 */
export class GoogleGeocodingService implements GeocodingService {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: GoogleGeocodingOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 5000;
  }

  async geocode(address: { street: string; sector: string; city: string }): Promise<GeoPoint | null> {
    const body = await this.call({ address: `${address.street}, ${address.sector}, ${address.city}, República Dominicana`, components: 'country:DO' });
    const location = body?.results?.[0]?.geometry?.location;
    if (!location) return null;
    const point = { latitude: location.lat, longitude: location.lng };
    return isInDominicanRepublic(point) ? point : null;
  }

  async reverse(point: GeoPoint): Promise<SuggestedAddress | null> {
    const body = await this.call({ latlng: `${point.latitude},${point.longitude}`, result_type: 'street_address|route|premise|neighborhood', language: 'es' });
    const components = body?.results?.[0]?.address_components;
    if (!components) return null;
    const pick = (...types: string[]) => components.find((c) => types.some((t) => c.types.includes(t)))?.long_name ?? null;
    const route = pick('route');
    const number = pick('street_number');
    return {
      street: route ? (number ? `${route} ${number}` : route) : null,
      sector: pick('sublocality_level_1', 'sublocality', 'neighborhood'),
      city: pick('locality', 'administrative_area_level_2'),
    };
  }

  private async call(params: Record<string, string>): Promise<GoogleResponse | null> {
    try {
      const query = new URLSearchParams({ language: 'es', region: 'do', ...params, key: this.options.serverKey });
      const response = await this.fetchImpl(`${this.options.baseUrl ?? DEFAULT_BASE}?${query.toString()}`, { signal: AbortSignal.timeout(this.timeoutMs) });
      if (!response.ok) {
        this.options.logger.warn({ channel: 'geocoding', status: response.status }, 'Google Geocoding rejected the request');
        return null;
      }
      const body = await response.json() as GoogleResponse;
      if (body.status !== 'OK' && body.status !== 'ZERO_RESULTS') {
        // REQUEST_DENIED, OVER_QUERY_LIMIT…: una llave mal configurada o una cuota agotada se ve en el log.
        this.options.logger.warn({ channel: 'geocoding', googleStatus: body.status }, 'Google Geocoding did not answer');
        return null;
      }
      return body;
    } catch (err) {
      this.options.logger.warn({ channel: 'geocoding', errorName: err instanceof Error ? err.name : 'unknown' }, 'Google Geocoding failed');
      return null;
    }
  }
}

/** Adaptador falso (PC-5 "omitir"): sin llave de Google no geocodifica; las direcciones quedan sin coordenadas. */
export class NoGeocodingService implements GeocodingService {
  async geocode(): Promise<null> {
    return null;
  }

  async reverse(): Promise<null> {
    return null;
  }
}
