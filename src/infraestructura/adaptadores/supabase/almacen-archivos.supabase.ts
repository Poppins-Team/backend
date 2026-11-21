import type { SupabaseClient } from '@supabase/supabase-js';
import { ErrorInterno, ServicioExternoNoDisponible, type ErrorAplicacion } from '../../../compartido/errores.js';
import { SEGUNDOS_URL_FIRMADA, type AlmacenArchivos, type Bucket } from '../../../dominio/comun/almacen-archivos.js';

function traducirErrorStorage(e: unknown): ErrorAplicacion {
  const err = (typeof e === 'object' && e !== null ? e : {}) as { status?: number; statusCode?: string | number; name?: string };
  const estado = Number(err.status ?? err.statusCode ?? NaN);
  if (Number.isNaN(estado) || estado >= 500 || err.name === 'TimeoutError' || err.name === 'AbortError' || err.name === 'StorageUnknownError') {
    return new ServicioExternoNoDisponible('El almacén de archivos no está disponible', 'almacen_no_disponible', e);
  }
  return new ErrorInterno(undefined, undefined, e);
}

/** Adaptador de `AlmacenArchivos` sobre Supabase Storage con buckets privados (D-10, RS-16). */
export class AlmacenArchivosSupabase implements AlmacenArchivos {
  constructor(private readonly cliente: SupabaseClient) {}

  async subir(bucket: Bucket, ruta: string, contenido: Buffer, tipoContenido: string): Promise<void> {
    const { error } = await this.envolver(() =>
      this.cliente.storage.from(bucket).upload(ruta, contenido, { contentType: tipoContenido, upsert: false, cacheControl: 'no-store' }),
    );
    if (error) throw traducirErrorStorage(error);
  }

  async eliminar(bucket: Bucket, rutas: readonly string[]): Promise<void> {
    if (rutas.length === 0) return;
    const { error } = await this.envolver(() => this.cliente.storage.from(bucket).remove([...rutas]));
    if (error) throw traducirErrorStorage(error);
  }

  async urlFirmada(bucket: Bucket, ruta: string, segundos = SEGUNDOS_URL_FIRMADA): Promise<string> {
    const { data, error } = await this.envolver(() => this.cliente.storage.from(bucket).createSignedUrl(ruta, segundos));
    if (error || !data) throw traducirErrorStorage(error);
    return data.signedUrl;
  }

  async existe(bucket: Bucket, ruta: string): Promise<boolean> {
    const { data, error } = await this.envolver(() => this.cliente.storage.from(bucket).exists(ruta));
    if (error) {
      const estado = Number((error as { status?: number; statusCode?: string | number }).status ?? (error as { statusCode?: string | number }).statusCode);
      if (estado === 400 || estado === 404) return false;
      throw traducirErrorStorage(error);
    }
    return data;
  }

  private async envolver<T>(llamada: () => Promise<T>): Promise<T> {
    try {
      return await llamada();
    } catch (e) {
      throw traducirErrorStorage(e);
    }
  }
}
