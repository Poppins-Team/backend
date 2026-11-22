import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanupRun, type SqlExecutor } from '../../support/cleanup.js';
import { CLEANUP_ORDER, RunRegistry } from '../../support/run-registry.js';

/** Registro y limpieza de una corrida con dobles: sin red ni base (§8.1, puntos 2 a 4). */
const DIR = path.join('tmp', `test-runs-unit-${randomUUID().slice(0, 8)}`);
const RUN = 'prueba-20261122-ABC123';

afterAll(() => fs.rmSync(DIR, { recursive: true, force: true }));

function newRegistry(): RunRegistry {
  return new RunRegistry(RUN, path.join(DIR, RUN, `${randomUUID()}.json`));
}

/** Base falsa: anota cada consulta; `usedAdmins` simula filas de la bitácora. */
function fakeDb(usedAdmins: string[] = []): SqlExecutor & { calls: { sql: string; params: unknown[] }[] } {
  const calls: { sql: string; params: unknown[] }[] = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (sql.includes('bitacora_auditoria')) return { rows: [{ used: usedAdmins.includes(params[0] as string) }], rowCount: 1 };
      const ids = params[0];
      return { rows: [], rowCount: Array.isArray(ids) ? ids.length : 1 };
    },
  };
}

function fakeServices() {
  const deletedAuth: string[] = [];
  const deletedFiles: { bucket: string; paths: readonly string[] }[] = [];
  return {
    deletedAuth, deletedFiles,
    auth: { eliminar: async (id: string) => void deletedAuth.push(id) },
    storage: { eliminar: async (bucket: string, paths: readonly string[]) => void deletedFiles.push({ bucket, paths }) },
  };
}

describe('registro de la corrida', () => {
  it('PR-15-008 · el registro rechaza ids que no son uuid, ID de corrida mal formado y archivos fuera de pruebas/<id>/ [§8.1, S21]', () => {
    const r = newRegistry();
    expect(() => r.addRow('public.usuario', "1' or '1'='1")).toThrow(/uuid/);
    expect(() => r.addAuthUser('no-es-uuid')).toThrow(/uuid/);
    expect(() => r.addFile('evidencias', 'otra-carpeta/x.png')).toThrow(/pruebas\//);
    expect(() => new RunRegistry('prueba-1', null)).toThrow(/ID de corrida/);
    expect(r.isEmpty()).toBe(true);
  });

  it('PR-15-009 · cada alta se guarda en disco al momento y loadAll la recupera para limpiar-pruebas [§8.1, S21]', () => {
    const r = newRegistry();
    const id = randomUUID();
    r.addRow('public.empresa', id);
    r.addRow('public.empresa', id);
    r.addAuthUser(randomUUID());
    r.addFile('evidencias', `pruebas/${RUN}/a.png`);

    const loaded = RunRegistry.loadAll(RUN, DIR);
    const same = loaded.find((x) => x.rows('public.empresa').includes(id));
    expect(same?.rows('public.empresa')).toEqual([id]);
    expect(same?.authUsers).toHaveLength(1);
    expect(same?.files).toEqual([{ bucket: 'evidencias', path: `pruebas/${RUN}/a.png` }]);
    expect(RunRegistry.pendingRuns(DIR)).toContain(RUN);
  });
});

describe('limpieza segura', () => {
  it('PR-15-010 · borra solo los ids registrados, por llave primaria, en orden de dependencias, y descarta el registro [§8.1, S21]', async () => {
    const r = newRegistry();
    const ids = { usuario: randomUUID(), reserva: randomUUID(), pago: randomUUID(), empresa: randomUUID(), cupo: randomUUID() };
    r.addRow('public.usuario', ids.usuario);
    r.addRow('public.empresa', ids.empresa);
    r.addRow('public.reserva', ids.reserva);
    r.addRow('public.cupo', ids.cupo);
    r.addRow('public.pago', ids.pago);
    const db = fakeDb();
    const s = fakeServices();

    const report = await cleanupRun(r, { db, auth: s.auth, storage: s.storage, nodeEnv: 'test' });

    const tables = db.calls.map((c) => /^delete from (\S+) where (\S+) = any\(\$1::uuid\[\]\)$/.exec(c.sql));
    expect(tables.every(Boolean)).toBe(true);
    expect(tables.map((m) => m?.[1])).toEqual(['public.pago', 'public.reserva', 'public.cupo', 'public.usuario', 'public.empresa']);
    expect(db.calls.map((c) => c.params)).toEqual([[[ids.pago]], [[ids.reserva]], [[ids.cupo]], [[ids.usuario]], [[ids.empresa]]]);
    expect(report.deletedRows['public.reserva']).toBe(1);
    expect(RunRegistry.loadAll(RUN, DIR).some((x) => x.rows('public.pago').includes(ids.pago))).toBe(false);
  });

  it('PR-15-011 · el orden de borrado pone cada tabla hija antes que su padre [§8.1]', () => {
    const order = CLEANUP_ORDER.map(([t]) => t);
    const before = (child: string, parent: string) => expect(order.indexOf(child as never)).toBeLessThan(order.indexOf(parent as never));
    before('public.pago', 'public.reserva');
    before('public.reserva', 'public.cupo');
    before('public.reserva', 'public.usuario');
    before('public.reserva', 'public.personal');
    before('public.personal', 'public.zona_empresa');
    before('public.responsable_empresa', 'public.empresa');
    before('public.cupo', 'public.empresa');
    before('interno.intento_pago', 'public.reserva');
    before('public.verificacion_personal', 'public.personal');
  });

  it('PR-15-012 · un administrador con filas en la bitácora se anonimiza en vez de borrarse; uno sin bitácora se borra [§8.1, RS-21]', async () => {
    const r = newRegistry();
    const used = randomUUID();
    const free = randomUUID();
    r.addRow('public.administrador', used);
    r.addRow('public.administrador', free);
    const db = fakeDb([used]);
    const s = fakeServices();

    const report = await cleanupRun(r, { db, auth: s.auth, storage: s.storage, nodeEnv: 'test' });

    expect(report.anonymizedAdmins).toBe(1);
    const updates = db.calls.filter((c) => c.sql.startsWith('update public.administrador'));
    expect(updates).toHaveLength(1);
    expect(updates[0]?.sql).toContain('id_auth = null');
    expect(updates[0]?.params).toEqual([used]);
    const deletes = db.calls.filter((c) => c.sql.startsWith('delete from public.administrador'));
    expect(deletes.map((c) => c.params)).toEqual([[free]]);
  });

  it('PR-15-013 · borra las credenciales de Auth y los archivos registrados, agrupados por bucket [§8.1, S21]', async () => {
    const r = newRegistry();
    const authIds = [randomUUID(), randomUUID()];
    for (const a of authIds) r.addAuthUser(a);
    r.addFile('evidencias', `pruebas/${RUN}/1.png`);
    r.addFile('evidencias', `pruebas/${RUN}/2.png`);
    r.addFile('perfiles', `pruebas/${RUN}/3.png`);
    const s = fakeServices();

    const report = await cleanupRun(r, { db: fakeDb(), auth: s.auth, storage: s.storage, nodeEnv: 'test' });

    expect(s.deletedAuth).toEqual(authIds);
    expect(s.deletedFiles).toEqual([
      { bucket: 'evidencias', paths: [`pruebas/${RUN}/1.png`, `pruebas/${RUN}/2.png`] },
      { bucket: 'perfiles', paths: [`pruebas/${RUN}/3.png`] },
    ]);
    expect(report).toMatchObject({ deletedAuthUsers: 2, deletedFiles: 3 });
  });

  it('PR-15-014 · con NODE_ENV=production la limpieza se niega antes de tocar nada [§8.1]', async () => {
    const r = newRegistry();
    r.addRow('public.usuario', randomUUID());
    r.addAuthUser(randomUUID());
    const db = fakeDb();
    const s = fakeServices();
    await expect(cleanupRun(r, { db, auth: s.auth, storage: s.storage, nodeEnv: 'production' })).rejects.toThrow(/producción|production/);
    expect(db.calls).toEqual([]);
    expect(s.deletedAuth).toEqual([]);
  });
});
