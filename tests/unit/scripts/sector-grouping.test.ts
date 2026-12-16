import { describe, expect, it } from 'vitest';
import { groupSectorTexts, matchApproved, notASector, parseApprovedCsv } from '../../../scripts/support/sector-grouping.js';

/**
 * PB-35 (BACKEND-3 G2.3): el script agrupa los textos reales de prueba (los 19 sectores de `db/seeds/002_demo_data.sql`,
 * con su provincia en las zonas y su ciudad en las direcciones) y lista aparte los que no encajan.
 */
const DEMO_SECTORS = ['Piantini', 'Naco', 'Bella Vista', 'Evaristo Morales', 'Gazcue', 'La Esperilla', 'Serrallés', 'Los Cacicazgos', 'Mirador Sur', 'Ensanche Julieta',
  'Arroyo Hondo', 'Zona Colonial', 'Ensanche Ozama', 'Alma Rosa I', 'Los Mina', 'Cerros de Gurabo', 'Los Jardines Metropolitanos', 'Villa Olga', 'Reparto del Este'];
const province = (i: number) => (i < 12 ? 'Distrito Nacional' : i < 15 ? 'Santo Domingo' : 'Santiago');
const city = (i: number) => (i < 12 ? 'Santo Domingo' : i < 15 ? 'Santo Domingo Este' : 'Santiago');

describe('PB-35 · sectores desde el texto libre', () => {
  it('PR-142-004 · PB-35 · los 19 sectores demo de zonas y direcciones (con variantes de mayúsculas, acentos, espacios y prefijos) dan 19 sectores con su provincia; ciudades enteras y textos vacíos quedan aparte [BACKEND-3 G2.3, DEC-08]', () => {
    const zones = DEMO_SECTORS.map((s, i) => ({ text: s, province: province(i) }));
    // Las mismas zonas escritas por otras empresas, con las variantes que la normalización de BACKEND-2 une.
    zones.push({ text: 'ensanche piantini', province: 'Distrito Nacional' }, { text: '  NACO ', province: 'distrito nacional' }, { text: 'Serralles', province: 'Distrito Nacional' });
    // Zonas que no son sectores: la ciudad o la provincia entera.
    zones.push({ text: 'Santo Domingo', province: 'Distrito Nacional' }, { text: 'Santiago', province: 'Santiago' });
    const addresses = DEMO_SECTORS.flatMap((s, i) => [{ text: s, city: city(i) }, { text: s.toUpperCase(), city: city(i) }]);
    addresses.push({ text: 'Sector Los Mina', city: 'Santo Domingo Este' }, { text: '', city: 'Santo Domingo' }, { text: '#12', city: 'Santiago' });

    const { proposals, unmatched } = groupSectorTexts(zones, addresses);
    expect(proposals).toHaveLength(19);
    expect(proposals.every((p) => p.province !== '' && p.review === null)).toBe(true);

    const piantini = proposals.find((p) => p.normalized === 'piantini')!;
    expect(piantini).toMatchObject({ name: 'Piantini', province: 'Distrito Nacional', zones: 2, addresses: 2 });
    expect(piantini.variants).toEqual(expect.arrayContaining(['Piantini', 'ensanche piantini', 'PIANTINI']));
    expect(proposals.find((p) => p.normalized === 'naco')).toMatchObject({ name: 'Naco', zones: 2 });
    expect(proposals.find((p) => p.normalized === 'serralles')).toMatchObject({ name: 'Serrallés', province: 'Distrito Nacional' });
    expect(proposals.find((p) => p.normalized === 'los mina')).toMatchObject({ province: 'Santo Domingo', addresses: 3 });
    expect(proposals.find((p) => p.normalized === 'cerros de gurabo')).toMatchObject({ province: 'Santiago' });

    expect(unmatched.map((u) => [u.text, u.source])).toEqual(expect.arrayContaining([
      ['Santo Domingo', 'zona'], ['Santiago', 'zona'], ['', 'direccion'], ['#12', 'direccion'],
    ]));
    expect(unmatched).toHaveLength(4);
    expect(notASector('Distrito Nacional')).toMatch(/ciudad o provincia/);
  });

  it('PR-142-005 · PB-35 · una dirección sin provincia conocida toma la de la única zona con ese sector; si el nombre está en dos provincias, se marca para revisar [BACKEND-3 G2.3]', () => {
    const { proposals } = groupSectorTexts(
      [{ text: 'Villa Olga', province: 'Santiago' }, { text: 'Los Prados', province: 'Distrito Nacional' }, { text: 'Los Prados', province: 'Santiago' }],
      [{ text: 'Villa Olga', city: 'Pueblo Desconocido' }, { text: 'Cancino', city: 'Pueblo Desconocido' }],
    );
    expect(proposals.find((p) => p.normalized === 'villa olga')).toMatchObject({ province: 'Santiago', zones: 1, addresses: 1, review: null });
    expect(proposals.find((p) => p.normalized === 'cancino')).toMatchObject({ province: '', review: expect.stringMatching(/sin provincia/) });
    expect(proposals.filter((p) => p.normalized === 'los prados').map((p) => p.review)).toEqual([
      expect.stringMatching(/otra provincia/), expect.stringMatching(/otra provincia/),
    ]);
  });

  it('PR-142-006 · PB-35 · el CSV aprobado se lee (BOM, comillas, filas vacías) y cada texto encuentra su sector por nombre normalizado y provincia [BACKEND-3 G2.3]', () => {
    const csv = '\uFEFFnombre,provincia,normalizado,variantes,zonas,direcciones,revisar\r\n'
      + 'Piantini,Distrito Nacional,piantini,"Piantini | ensanche piantini",2,2,\r\n'
      + '"Los Prados, Norte",Santiago,"los prados, norte",x,1,0,\r\n\r\n';
    const approved = parseApprovedCsv(csv);
    expect(approved).toEqual([
      { name: 'Piantini', province: 'Distrito Nacional', normalized: 'piantini' },
      { name: 'Los Prados, Norte', province: 'Santiago', normalized: 'los prados, norte' },
    ]);
    expect(matchApproved(approved, 'Ensanche  PIANTINI', 'Distrito Nacional')?.name).toBe('Piantini');
    expect(matchApproved(approved, 'Piantini', null)?.name).toBe('Piantini');
    expect(matchApproved(approved, 'Piantini', 'Santiago')).toBeNull();
    expect(() => parseApprovedCsv('nombre,provincia\r\nX,Y')).toThrow(/columnas/);
  });
});
