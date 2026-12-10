import { normalizeSector } from '../../src/shared/sector.js';

/**
 * BACKEND-3 G2.3: agrupa los textos libres de zonas y direcciones en una propuesta de sectores, con la normalización
 * de BACKEND-2 (B5.6: sin mayúsculas, acentos ni prefijo de tipo de zona). Es puro: el script lee los textos y escribe
 * el CSV; esta parte decide.
 */
export interface ZoneText { text: string; province: string }
export interface AddressText { text: string; city: string }

export interface SectorProposal {
  /** El texto más usado del grupo (empate: el más corto), con espacios simples. */
  name: string;
  /** Vacío si no se pudo deducir: Randy lo completa. */
  province: string;
  normalized: string;
  /** Los textos originales distintos que caen en el grupo. */
  variants: string[];
  zones: number;
  addresses: number;
  /** Por qué Randy debe mirar esta fila (o null). */
  review: string | null;
}

export interface UnmatchedText { text: string; source: 'zona' | 'direccion'; reason: string; count: number }

/** Las 31 provincias y el Distrito Nacional, normalizados. Una zona con ese texto cubre la provincia entera: no es un sector. */
export const PROVINCES = [
  'Distrito Nacional', 'Azua', 'Bahoruco', 'Barahona', 'Dajabón', 'Duarte', 'Elías Piña', 'El Seibo', 'Espaillat', 'Hato Mayor', 'Hermanas Mirabal',
  'Independencia', 'La Altagracia', 'La Romana', 'La Vega', 'María Trinidad Sánchez', 'Monseñor Nouel', 'Monte Cristi', 'Monte Plata', 'Pedernales',
  'Peravia', 'Puerto Plata', 'Samaná', 'San Cristóbal', 'San José de Ocoa', 'San Juan', 'San Pedro de Macorís', 'Sánchez Ramírez', 'Santiago',
  'Santiago Rodríguez', 'Santo Domingo', 'Valverde',
] as const;

/** Ciudades y municipios frecuentes con su provincia: dan la provincia de una dirección (que solo guarda la ciudad). */
export const CITY_PROVINCE: Readonly<Record<string, string>> = {
  'santo domingo': 'Distrito Nacional', 'santo domingo de guzman': 'Distrito Nacional', 'distrito nacional': 'Distrito Nacional',
  'santo domingo este': 'Santo Domingo', 'santo domingo norte': 'Santo Domingo', 'santo domingo oeste': 'Santo Domingo', 'boca chica': 'Santo Domingo',
  'los alcarrizos': 'Santo Domingo', 'pedro brand': 'Santo Domingo',
  'santiago': 'Santiago', 'santiago de los caballeros': 'Santiago',
  'la romana': 'La Romana', 'puerto plata': 'Puerto Plata', 'san pedro de macoris': 'San Pedro de Macorís', 'la vega': 'La Vega',
  'san cristobal': 'San Cristóbal', 'punta cana': 'La Altagracia', 'higuey': 'La Altagracia', 'bavaro': 'La Altagracia',
};

const WHOLE_AREAS = new Set([...PROVINCES.map(normalizeSector), ...Object.keys(CITY_PROVINCE)]);
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
const provinceKey = (p: string) => normalizeSector(p);

/** Por qué un texto no sirve como sector (o null si sirve). */
export function notASector(text: string): string | null {
  const n = normalizeSector(text);
  if (n.length < 2) return 'vacío o demasiado corto';
  if (/^[\d\s#.,-]+$/.test(n)) return 'solo números o signos';
  if (WHOLE_AREAS.has(n)) return 'es una ciudad o provincia entera, no un sector';
  return null;
}

interface Group { normalized: string; province: string; counts: Map<string, number>; zones: number; addresses: number; provinces: Set<string> }

export function groupSectorTexts(zones: readonly ZoneText[], addresses: readonly AddressText[]): { proposals: SectorProposal[]; unmatched: UnmatchedText[] } {
  const groups = new Map<string, Group>();
  const unmatched = new Map<string, UnmatchedText>();
  const skip = (text: string, source: UnmatchedText['source'], reason: string) => {
    const key = `${source}|${tidy(text)}`;
    const u = unmatched.get(key) ?? { text: tidy(text), source, reason, count: 0 };
    u.count++;
    unmatched.set(key, u);
  };
  const add = (normalized: string, province: string, text: string, source: 'zona' | 'direccion') => {
    const key = `${normalized}|${provinceKey(province)}`;
    const g = groups.get(key) ?? { normalized, province: tidy(province), counts: new Map(), zones: 0, addresses: 0, provinces: new Set() };
    g.counts.set(tidy(text), (g.counts.get(tidy(text)) ?? 0) + 1);
    if (source === 'zona') g.zones++; else g.addresses++;
    groups.set(key, g);
  };

  // Primero las zonas: traen la provincia.
  for (const z of zones) {
    const reason = notASector(z.text);
    if (reason) skip(z.text, 'zona', reason);
    else add(normalizeSector(z.text), z.province, z.text, 'zona');
  }
  // Las direcciones: la provincia sale de la ciudad; si no, de la única zona con ese sector.
  for (const a of addresses) {
    const reason = notASector(a.text);
    if (reason) { skip(a.text, 'direccion', reason); continue; }
    const n = normalizeSector(a.text);
    let province = CITY_PROVINCE[normalizeSector(a.city)] ?? '';
    if (!province) {
      const known = [...groups.values()].filter((g) => g.normalized === n && g.province);
      if (known.length === 1) province = known[0]!.province;
    }
    add(n, province, a.text, 'direccion');
  }

  const byName = new Map<string, number>();
  for (const g of groups.values()) byName.set(g.normalized, (byName.get(g.normalized) ?? 0) + 1);

  const proposals = [...groups.values()].map((g): SectorProposal => {
    const variants = [...g.counts.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || a[0].localeCompare(b[0], 'es'));
    const review = !g.province ? 'sin provincia: complétela'
      : (byName.get(g.normalized) ?? 0) > 1 ? 'el mismo nombre en otra provincia: confirme que son sectores distintos' : null;
    return {
      name: variants[0]![0], province: g.province, normalized: g.normalized, variants: variants.map(([t]) => t),
      zones: g.zones, addresses: g.addresses, review,
    };
  }).sort((a, b) => a.province.localeCompare(b.province, 'es') || a.name.localeCompare(b.name, 'es'));

  return { proposals, unmatched: [...unmatched.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text, 'es')) };
}

export const PROPOSAL_HEADER = ['nombre', 'provincia', 'normalizado', 'variantes', 'zonas', 'direcciones', 'revisar'] as const;

/** Una fila aprobada del CSV (Randy puede corregir `nombre` y `provincia`, y borrar filas). */
export interface ApprovedSector { name: string; province: string; normalized: string }

/** Lee el CSV aprobado (el mismo formato que escribe `--propose`, separado por comas y con comillas dobles). */
export function parseApprovedCsv(text: string): ApprovedSector[] {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  const [header, ...data] = rows;
  const col = (name: string) => header?.indexOf(name) ?? -1;
  const [iName, iProvince, iNormalized] = [col('nombre'), col('provincia'), col('normalizado')];
  if (iName < 0 || iProvince < 0 || iNormalized < 0) throw new Error('El CSV debe tener las columnas nombre, provincia y normalizado');
  return data.filter((r) => r.some((c) => c.trim() !== '')).map((r, i) => {
    const s = { name: tidy(r[iName] ?? ''), province: tidy(r[iProvince] ?? ''), normalized: (r[iNormalized] ?? '').trim() };
    if (s.name.length < 2 || s.province.length < 2 || !s.normalized) throw new Error(`Fila ${i + 2}: falta el nombre, la provincia o el normalizado`);
    return s;
  });
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

/**
 * Qué sector aprobado le toca a un texto: por nombre normalizado y provincia. Si el nombre está en una sola provincia
 * aprobada y no se conoce la provincia del texto, se usa esa; si hay varias, no se adivina (queda sin sector).
 */
export function matchApproved(approved: readonly ApprovedSector[], text: string, province: string | null): ApprovedSector | null {
  const n = normalizeSector(text);
  const candidates = approved.filter((a) => a.normalized === n);
  if (province) {
    const exact = candidates.find((a) => provinceKey(a.province) === provinceKey(province));
    if (exact) return exact;
  }
  return candidates.length === 1 && !province ? candidates[0]! : null;
}
