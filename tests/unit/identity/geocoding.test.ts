import { beforeEach, describe, expect, it } from 'vitest';
import { createHouseholdDataService } from '../../../src/application/identity/household-data.js';
import { createReverseGeocodingService } from '../../../src/application/identity/reverse-geocoding.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import type { GeocodingService, GeoPoint } from '../../../src/domain/identity/ports.js';
import type { Address, AddressInput, HouseholdData } from '../../../src/domain/identity/repositories/household-data.js';
import { GoogleGeocodingService, NoGeocodingService } from '../../../src/infrastructure/adapters/google-geocoding-service.js';
import type { Logger } from '../../../src/shared/log.js';
import { nullLogger } from '../../../src/shared/log.js';
import { FakeClock } from '../../support/doubles/fake-clock.js';

/** CO-8 (OC-1): geocodificación y coordenadas de la dirección, con dobles en memoria (sin red ni base). */
const actor = { authId: 'auth-1', profileId: 'hogar-1', role: 'hogar' } as ActorContext;
const PIN = { latitude: 18.4861, longitude: -69.9312 };
const SERVER_POINT = { latitude: 18.5, longitude: -69.9 };

let addresses: Map<string, Address>;
let geocodeCalls: { street: string; sector: string; city: string }[];
let geocodeAnswer: GeoPoint | null | 'lanza';

const data: Pick<HouseholdData, 'getAddress' | 'addAddress' | 'updateAddress' | 'countAddresses' | 'clearPrimaryAddress' | 'listAddresses' | 'deleteAddress'> = {
  listAddresses: async () => [...addresses.values()],
  getAddress: async (_u, id) => addresses.get(id) ?? null,
  addAddress: async (_u, input: AddressInput) => {
    const id = `dir-${addresses.size + 1}`;
    addresses.set(id, { addressId: id, alias: input.alias ?? null, street: input.street, sector: input.sector, city: input.city, isPrimary: input.isPrimary ?? false, latitude: input.latitude ?? null, longitude: input.longitude ?? null, sectorId: input.sectorId ?? null });
    return id;
  },
  updateAddress: async (_u, id, c) => {
    const a = addresses.get(id);
    if (!a) return false;
    addresses.set(id, {
      ...a, ...(c.street !== undefined ? { street: c.street } : {}), ...(c.sector !== undefined ? { sector: c.sector } : {}), ...(c.city !== undefined ? { city: c.city } : {}),
      ...(c.alias !== undefined ? { alias: c.alias } : {}), ...(c.latitude !== undefined ? { latitude: c.latitude, longitude: c.longitude ?? null } : {}),
    });
    return true;
  },
  countAddresses: async () => addresses.size,
  clearPrimaryAddress: async () => undefined,
  deleteAddress: async () => true,
};

const geocoding: GeocodingService = {
  geocode: async (a) => {
    geocodeCalls.push(a);
    if (geocodeAnswer === 'lanza') throw new Error('caído');
    return geocodeAnswer;
  },
  reverse: async () => null,
};

const service = () => createHouseholdDataService({ data: data as HouseholdData, unitOfWork: { run: (work) => work({ type: 'transaction' } as never) }, geocoding });

beforeEach(() => {
  addresses = new Map();
  geocodeCalls = [];
  geocodeAnswer = SERVER_POINT;
});

describe('coordenadas de la dirección', () => {
  it('PR-108-002 · una dirección sin pin sale geocodificada con calle, sector y ciudad; con pin del hogar no se llama al servicio; si falla o lanza se guarda sin coordenadas [CO-8, DC-7]', async () => {
    const created = await service().addAddress(actor, { street: 'Calle 1 #2', sector: 'Piantini', city: 'Santo Domingo' });
    expect(geocodeCalls).toEqual([{ street: 'Calle 1 #2', sector: 'Piantini', city: 'Santo Domingo' }]);
    expect(created).toMatchObject(SERVER_POINT);

    geocodeCalls = [];
    const pinned = await service().addAddress(actor, { street: 'Calle 2', sector: 'Naco', city: 'Santo Domingo', ...PIN });
    expect(geocodeCalls).toEqual([]);
    expect(pinned).toMatchObject(PIN);

    geocodeAnswer = null;
    expect(await service().addAddress(actor, { street: 'Calle 3', sector: 'Naco', city: 'Santo Domingo' })).toMatchObject({ latitude: null, longitude: null });
    geocodeAnswer = 'lanza';
    expect(await service().addAddress(actor, { street: 'Calle 4', sector: 'Naco', city: 'Santo Domingo' })).toMatchObject({ latitude: null, longitude: null });
  });

  it('PR-108-003 · al cambiar la calle, el sector o la ciudad sin pin nuevo se geocodifica de nuevo (o se borran las coordenadas); un pin nuevo, null y un cambio de alias se respetan [CO-8, DC-7]', async () => {
    geocodeAnswer = null;
    const original = await service().addAddress(actor, { street: 'Calle 1', sector: 'Piantini', city: 'Santo Domingo', ...PIN });
    const id = original.addressId;

    await service().updateAddress(actor, id, { alias: 'Casa' });
    expect(addresses.get(id)).toMatchObject({ alias: 'Casa', ...PIN });
    expect(geocodeCalls).toEqual([]);

    geocodeAnswer = SERVER_POINT;
    await service().updateAddress(actor, id, { sector: 'Naco' });
    expect(geocodeCalls).toEqual([{ street: 'Calle 1', sector: 'Naco', city: 'Santo Domingo' }]); // mezcla lo nuevo con lo guardado
    expect(addresses.get(id)).toMatchObject(SERVER_POINT);

    geocodeAnswer = null;
    await service().updateAddress(actor, id, { city: 'Santiago' });
    expect(addresses.get(id)).toMatchObject({ latitude: null, longitude: null }); // no se pudo: el pin viejo ya no sirve

    geocodeCalls = [];
    await service().updateAddress(actor, id, { street: 'Calle 9', ...PIN });
    expect(geocodeCalls).toEqual([]);
    expect(addresses.get(id)).toMatchObject({ street: 'Calle 9', ...PIN });

    await service().updateAddress(actor, id, { latitude: null, longitude: null });
    expect(addresses.get(id)).toMatchObject({ latitude: null, longitude: null });
    expect(geocodeCalls).toEqual([]);
  });
});

describe('geocodificación inversa', () => {
  const reverse: GeocodingService = { geocode: async () => null, reverse: async () => ({ street: 'Calle Pedro Henríquez Ureña 10', sector: 'Piantini', city: 'Santo Domingo' }) };

  it('PR-108-004 · devuelve la dirección sugerida; sin servicio o sin resultado responde todo nulo; un punto fuera de República Dominicana es 400 [CO-8]', async () => {
    const clock = new FakeClock();
    expect(await createReverseGeocodingService({ geocoding: reverse, clock }).reverse(actor, PIN)).toEqual({ street: 'Calle Pedro Henríquez Ureña 10', sector: 'Piantini', city: 'Santo Domingo' });
    expect(await createReverseGeocodingService({ geocoding: new NoGeocodingService(), clock }).reverse(actor, PIN)).toEqual({ street: null, sector: null, city: null });
    await expect(createReverseGeocodingService({ geocoding: reverse, clock }).reverse(actor, { latitude: 40.7, longitude: -74 }))
      .rejects.toMatchObject({ httpStatus: 400, code: 'location_out_of_range' });
  });

  it('PR-108-005 · el límite es de 20 consultas por hora por cuenta: la 21 es 429, otra cuenta no se afecta y la ventana se libera con el tiempo [CO-8]', async () => {
    const clock = new FakeClock();
    const svc = createReverseGeocodingService({ geocoding: reverse, clock });
    for (let i = 0; i < 20; i++) await svc.reverse(actor, PIN);
    await expect(svc.reverse(actor, PIN)).rejects.toMatchObject({ httpStatus: 429, code: 'geocoding_rate_limit' });
    await expect(svc.reverse({ ...actor, authId: 'auth-2' }, PIN)).resolves.toBeDefined();

    clock.advanceMinutes(59);
    await expect(svc.reverse(actor, PIN)).rejects.toMatchObject({ httpStatus: 429 });
    clock.advanceMinutes(2);
    await expect(svc.reverse(actor, PIN)).resolves.toBeDefined();
  });
});

describe('adaptador de Google Geocoding', () => {
  const body = (status: string, results: unknown[] = []) => new Response(JSON.stringify({ status, results }), { status: 200 });
  const make = (fetchImpl: typeof fetch, logger: Logger = nullLogger, timeoutMs?: number) => new GoogleGeocodingService({
    serverKey: 'AIza-CANARIO-llave', logger, fetchImpl, baseUrl: 'https://maps.test/geocode', ...(timeoutMs ? { timeoutMs } : {}),
  });
  const address = { street: 'Calle 1 #2', sector: 'Piantini', city: 'Santo Domingo' };

  it('PR-108-006 · geocodifica con el país restringido a RD y en español; descarta un resultado fuera del país; interpreta calle, sector y ciudad del punto [CO-8, DC-7]', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      if (url.includes('latlng')) {
        return body('OK', [{ address_components: [
          { long_name: '10', types: ['street_number'] }, { long_name: 'Calle Max Henríquez Ureña', types: ['route'] },
          { long_name: 'Piantini', types: ['sublocality_level_1', 'sublocality'] }, { long_name: 'Santo Domingo', types: ['locality'] },
        ] }]);
      }
      return body('OK', [{ geometry: { location: url.includes('Lejos') ? { lat: 40.7, lng: -74 } : { lat: 18.4861, lng: -69.9312 } } }]);
    }) as unknown as typeof fetch;
    const google = make(fetchImpl);

    expect(await google.geocode(address)).toEqual({ latitude: 18.4861, longitude: -69.9312 });
    expect(urls[0]).toContain('components=country%3ADO');
    expect(urls[0]).toContain('language=es');
    expect(await google.geocode({ ...address, city: 'Lejos' })).toBeNull();
    expect(await google.reverse({ latitude: 18.4861, longitude: -69.9312 })).toEqual({ street: 'Calle Max Henríquez Ureña 10', sector: 'Piantini', city: 'Santo Domingo' });
  });

  it('PR-108-007 · sin resultados, con una llave denegada, una cuota agotada, un error HTTP o un tiempo agotado devuelve null sin lanzar y el log no contiene la llave [CO-8, S16]', async () => {
    const lines: string[] = [];
    const logger = { ...nullLogger, warn: (...args: unknown[]) => { lines.push(JSON.stringify(args)); } } as unknown as Logger;
    for (const fetchImpl of [
      (async () => body('ZERO_RESULTS')) as unknown as typeof fetch,
      (async () => body('REQUEST_DENIED')) as unknown as typeof fetch,
      (async () => body('OVER_QUERY_LIMIT')) as unknown as typeof fetch,
      (async () => new Response('{}', { status: 500 })) as unknown as typeof fetch,
      (async () => { throw new TypeError('fetch failed: https://maps.test/geocode?key=AIza-CANARIO-llave'); }) as unknown as typeof fetch,
    ]) {
      const google = make(fetchImpl, logger);
      expect(await google.geocode(address)).toBeNull();
      expect(await google.reverse(PIN)).toBeNull();
    }
    const hang = ((_url: unknown, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('timeout', 'TimeoutError')));
    })) as unknown as typeof fetch;
    const started = Date.now();
    expect(await make(hang, logger, 30).geocode(address)).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
    expect(lines.join('\n')).not.toMatch(/CANARIO|AIza/);
    expect(lines.join('\n')).toContain('REQUEST_DENIED');
  });
});
