import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Bucket } from '../../src/domain/common/file-storage.js';

/**
 * Registro de todo lo que crea una corrida de pruebas (§8.1, punto 2). La limpieza borra solo lo que está aquí.
 * Se guarda en `tmp/test-runs/<ID_CORRIDA>/<parte>.json` después de cada alta: si el proceso se corta, se limpia
 * luego con `npm run clean-tests -- <ID_CORRIDA>`.
 */

/**
 * Tablas que una corrida puede registrar, con su llave primaria, en el orden en que se borran (hijas antes que
 * padres). Las tablas de llave compuesta (servicio_empresa, personal_categoria…) se van en cascada con su padre.
 * `administrador` va aparte al final: si la bitácora lo referencia, se anonimiza en vez de borrarse.
 */
export const CLEANUP_ORDER = [
  ['public.mensaje_ticket', 'id_mensaje'],
  ['public.notificacion', 'id_notificacion'],
  ['interno.intento_pago', 'id'],
  ['interno.outbox', 'id'],
  ['public.resena', 'id_resena'],
  ['public.incidencia', 'id_incidencia'],
  ['public.ticket_soporte', 'id_ticket'],
  ['public.seguimiento', 'id_seguimiento'],
  ['public.ajuste_financiero', 'id_ajuste'],
  ['public.pago', 'id_pago'],
  ['public.evidencia_reserva', 'id_evidencia'],
  ['public.reserva', 'id_reserva'],
  ['public.cupo', 'id_cupo'],
  ['public.metodo_pago', 'id_metodo_pago'],
  ['public.direccion', 'id_direccion'],
  ['public.telefono_usuario', 'id_telefono_usuario'],
  ['public.usuario', 'id_usuario'],
  ['public.documento_verificacion_personal', 'id_documento_personal'],
  ['public.verificacion_personal', 'id_verificacion_personal'],
  ['public.telefono_personal', 'id_telefono_personal'],
  ['public.personal', 'id_personal'],
  ['public.responsable_empresa', 'id_responsable'],
  ['public.zona_empresa', 'id_zona_empresa'],
  ['public.documento_verificacion_empresa', 'id_documento_empresa'],
  ['public.verificacion_empresa', 'id_verificacion_empresa'],
  ['public.empresa', 'id_empresa'],
  ['public.categoria_servicio', 'id_categoria'],
  ['public.servicio_adicional', 'id_servicio_adicional'],
  ['public.sector', 'id_sector'],
] as const;

export type RegisteredTable = (typeof CLEANUP_ORDER)[number][0] | 'public.administrador';

export interface RunRecord {
  runId: string;
  createdAt: string;
  rows: Partial<Record<RegisteredTable, string[]>>;
  authUsers: string[];
  files: { bucket: Bucket; path: string }[];
}

const RUN_ID_FORMAT = /^prueba-\d{8}-[0-9A-Z]{6}$/;
const UUID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertRunId(runId: string): void {
  if (!RUN_ID_FORMAT.test(runId)) throw new Error(`ID de corrida inválido: ${runId}`);
}

export const REGISTRY_DIR = path.join('tmp', 'test-runs');

/** Carpeta de la corrida: un archivo por archivo de pruebas, porque varios pueden compartir el mismo ID_CORRIDA. */
export function runDir(runId: string, dir = REGISTRY_DIR): string {
  assertRunId(runId);
  return path.join(dir, runId);
}

export class RunRegistry {
  private readonly record: RunRecord;

  constructor(
    readonly runId: string,
    private readonly file: string | null = path.join(runDir(runId), `${process.pid}-${randomUUID().slice(0, 8)}.json`),
    existing?: RunRecord,
  ) {
    assertRunId(runId);
    this.record = existing ?? { runId, createdAt: new Date().toISOString(), rows: {}, authUsers: [], files: [] };
  }

  /** Lee los registros que dejó una corrida (para `clean-tests`). */
  static loadAll(runId: string, dir?: string): RunRegistry[] {
    const folder = runDir(runId, dir);
    if (!fs.existsSync(folder)) return [];
    return fs.readdirSync(folder).filter((f) => f.endsWith('.json')).map((name) => {
      const file = path.join(folder, name);
      const record = JSON.parse(fs.readFileSync(file, 'utf8')) as RunRecord;
      if (record.runId !== runId) throw new Error(`El registro ${file} es de otra corrida`);
      return new RunRegistry(runId, file, record);
    });
  }

  /** Corridas con registros pendientes de limpiar. */
  static pendingRuns(dir = REGISTRY_DIR): string[] {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((name) => RUN_ID_FORMAT.test(name)).sort();
  }

  addRow(table: RegisteredTable, id: string): void {
    if (!UUID_FORMAT.test(id)) throw new Error(`id no es un uuid: ${id}`);
    const ids = (this.record.rows[table] ??= []);
    if (!ids.includes(id)) ids.push(id);
    this.save();
  }

  addAuthUser(authId: string): void {
    if (!UUID_FORMAT.test(authId)) throw new Error(`id de Auth no es un uuid: ${authId}`);
    if (!this.record.authUsers.includes(authId)) this.record.authUsers.push(authId);
    this.save();
  }

  /**
   * Archivo de la corrida: bajo `pruebas/<ID_CORRIDA>/`, o en la carpeta `empresas/<id>/` de una empresa que la
   * propia corrida registró (los documentos del registro de empresa, CP2.4). Cualquier otra ruta se rechaza.
   */
  addFile(bucket: Bucket, filePath: string): void {
    const companyFolder = /^empresas\/([0-9a-f-]{36})\//.exec(filePath)?.[1];
    const ownCompany = companyFolder !== undefined && this.rows('public.empresa').includes(companyFolder);
    if (!filePath.startsWith(`pruebas/${this.runId}/`) && !ownCompany) {
      throw new Error(`Los archivos de prueba van bajo pruebas/${this.runId}/ o en la carpeta de una empresa de la corrida`);
    }
    this.record.files.push({ bucket, path: filePath });
    this.save();
  }

  rows(table: RegisteredTable): readonly string[] {
    return this.record.rows[table] ?? [];
  }

  get authUsers(): readonly string[] {
    return this.record.authUsers;
  }

  get files(): readonly { bucket: Bucket; path: string }[] {
    return this.record.files;
  }

  isEmpty(): boolean {
    return Object.values(this.record.rows).every((ids) => !ids || ids.length === 0)
      && this.record.authUsers.length === 0 && this.record.files.length === 0;
  }

  /** Borra el archivo del registro (después de una limpieza completa) y la carpeta de la corrida si quedó vacía. */
  discard(): void {
    if (!this.file) return;
    if (fs.existsSync(this.file)) fs.rmSync(this.file);
    const folder = path.dirname(this.file);
    if (fs.existsSync(folder) && fs.readdirSync(folder).length === 0) fs.rmdirSync(folder);
  }

  private save(): void {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.record, null, 2));
  }
}
