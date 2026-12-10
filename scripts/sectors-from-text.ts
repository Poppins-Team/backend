/**
 * `tsx scripts/sectors-from-text.ts` (ORDEN-CC-BACKEND-3 G2.3, DEC-08): paso de los textos libres de zonas y
 * direcciones al catálogo de sectores (M-022). Dos pasos, con la revisión de Randy en medio:
 *
 *   --propose [--out <archivo.csv>]   SOLO LEE. Agrupa `zona_empresa.zona` y `direccion.sector` con la normalización de
 *                                     BACKEND-2 y escribe la propuesta (por defecto tmp/sectores-propuesta.csv) y, aparte,
 *                                     los textos que no encajan (…-no-encajan.csv).
 *   --apply <aprobado.csv> --confirm  Crea los sectores de la lista aprobada (los que ya existen se reutilizan) y llena
 *                                     `id_sector` en las zonas y direcciones que todavía no lo tienen. Todo en una
 *                                     transacción. Sin --confirm solo dice qué haría.
 *
 * Usa DATABASE_URL (con su CA, como el backend). Requiere M-022 aplicada. No borra ni cambia textos.
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config/config.js';
import { createPool } from '../src/infrastructure/db/pool.js';
import { toCsv } from '../src/shared/csv.js';
import { nullLogger } from '../src/shared/log.js';
import { normalizeSector } from '../src/shared/sector.js';
import { CITY_PROVINCE, PROPOSAL_HEADER, groupSectorTexts, matchApproved, parseApprovedCsv } from './support/sector-grouping.js';

function argument(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<number> {
  const propose = process.argv.includes('--propose');
  const applyFile = argument('--apply');
  if (propose === (applyFile !== undefined)) {
    console.error('Use --propose [--out archivo.csv] o --apply aprobado.csv [--confirm].');
    return 1;
  }
  const config = loadConfig(process.env);
  const pool = createPool({
    url: config.db.url, caPath: config.db.caPath, ...(config.db.ca ? { ca: config.db.ca } : {}), size: 2, statementTimeoutMs: config.db.statementTimeoutMs, logger: nullLogger,
  });
  try {
    if ((await pool.query<{ ok: boolean }>("select to_regclass('public.sector') is not null as ok")).rows[0]?.ok !== true) {
      console.error('Falta M-022 (tabla public.sector) en esta base.');
      return 1;
    }
    const zones = (await pool.query<{ id: string; zona: string; provincia: string; id_sector: string | null }>(
      'select id_zona_empresa as id, zona, provincia, id_sector from public.zona_empresa')).rows;
    const addresses = (await pool.query<{ id: string; sector: string; ciudad: string; id_sector: string | null }>(
      'select id_direccion as id, sector, ciudad, id_sector from public.direccion')).rows;

    if (propose) {
      const { proposals, unmatched } = groupSectorTexts(
        zones.map((z) => ({ text: z.zona, province: z.provincia })), addresses.map((a) => ({ text: a.sector, city: a.ciudad })));
      const out = argument('--out') ?? 'tmp/sectores-propuesta.csv';
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, `\uFEFF${toCsv([[...PROPOSAL_HEADER], ...proposals.map((p) => [
        p.name, p.province, p.normalized, p.variants.join(' | '), p.zones, p.addresses, p.review,
      ])])}`, 'utf8');
      const rest = out.replace(/\.csv$/, '') + '-no-encajan.csv';
      fs.writeFileSync(rest, `\uFEFF${toCsv([['texto', 'origen', 'motivo', 'veces'], ...unmatched.map((u) => [u.text, u.source, u.reason, u.count])])}`, 'utf8');
      console.log(`${proposals.length} sector(es) propuestos (${proposals.filter((p) => p.review).length} por revisar) en ${out}.`);
      console.log(`${unmatched.length} texto(s) que no encajan en ${rest}.`);
      return 0;
    }

    const approved = parseApprovedCsv(fs.readFileSync(applyFile!, 'utf8'));
    const confirm = process.argv.includes('--confirm');
    const zoneMatches = zones.filter((z) => !z.id_sector).map((z) => ({ id: z.id, text: z.zona, sector: matchApproved(approved, z.zona, z.provincia) }));
    const addressMatches = addresses.filter((a) => !a.id_sector)
      .map((a) => ({ id: a.id, text: a.sector, sector: matchApproved(approved, a.sector, CITY_PROVINCE[normalizeSector(a.ciudad)] ?? null) }));
    const pending = [...zoneMatches, ...addressMatches].filter((m) => !m.sector);
    console.log(`${approved.length} sector(es) aprobados; zonas a enlazar: ${zoneMatches.filter((m) => m.sector).length}; direcciones: ${addressMatches.filter((m) => m.sector).length}; sin sector: ${pending.length}.`);
    for (const p of pending.slice(0, 50)) console.log(`  sin sector: "${p.text}"`);
    if (!confirm) {
      console.log('Simulacro: no se cambió nada. Agregue --confirm para aplicar.');
      return 0;
    }

    const client = await pool.connect();
    try {
      await client.query('begin');
      const ids = new Map<string, string>();
      for (const s of approved) {
        const found = await client.query<{ id_sector: string }>(
          'select id_sector from public.sector where lower(btrim(nombre)) = lower(btrim($1)) and lower(btrim(provincia)) = lower(btrim($2))', [s.name, s.province]);
        const id = found.rows[0]?.id_sector ?? (await client.query<{ id_sector: string }>(
          'insert into public.sector (nombre, provincia) values ($1, $2) returning id_sector', [s.name, s.province])).rows[0]!.id_sector;
        ids.set(`${s.normalized}|${s.province}`, id);
      }
      let linked = 0;
      for (const m of zoneMatches) {
        if (!m.sector) continue;
        linked += (await client.query('update public.zona_empresa set id_sector = $2 where id_zona_empresa = $1 and id_sector is null',
          [m.id, ids.get(`${m.sector.normalized}|${m.sector.province}`)])).rowCount ?? 0;
      }
      for (const m of addressMatches) {
        if (!m.sector) continue;
        linked += (await client.query('update public.direccion set id_sector = $2 where id_direccion = $1 and id_sector is null',
          [m.id, ids.get(`${m.sector.normalized}|${m.sector.province}`)])).rowCount ?? 0;
      }
      await client.query('commit');
      console.log(`Listo: ${ids.size} sector(es) en el catálogo; ${linked} zona(s) y dirección(es) enlazadas.`);
    } catch (e) {
      await client.query('rollback');
      throw e;
    } finally {
      client.release();
    }
    return 0;
  } finally {
    await pool.end();
  }
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(`sectors-from-text: ${(e as Error).message}`);
    process.exit(1);
  },
);
