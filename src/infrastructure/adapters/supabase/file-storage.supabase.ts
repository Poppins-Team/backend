import type { SupabaseClient } from '@supabase/supabase-js';
import { InternalError, ExternalServiceUnavailable, type AppError } from '../../../shared/errors.js';
import { SIGNED_URL_SECONDS, type FileStorage, type Bucket } from '../../../domain/common/file-storage.js';

function translateStorageError(e: unknown): AppError {
  const err = (typeof e === 'object' && e !== null ? e : {}) as { status?: number; statusCode?: string | number; name?: string };
  const status = Number(err.status ?? err.statusCode ?? NaN);
  if (Number.isNaN(status) || status >= 500 || err.name === 'TimeoutError' || err.name === 'AbortError' || err.name === 'StorageUnknownError') {
    return new ExternalServiceUnavailable('El almacén de archivos no está disponible', 'storage_unavailable', e);
  }
  return new InternalError(undefined, undefined, e);
}

/** Adaptador de `FileStorage` sobre Supabase Storage con buckets privados (D-10, RS-16). */
export class SupabaseFileStorage implements FileStorage {
  constructor(private readonly client: SupabaseClient) {}

  async upload(bucket: Bucket, path: string, content: Buffer, contentType: string): Promise<void> {
    const { error } = await this.wrap(() =>
      this.client.storage.from(bucket).upload(path, content, { contentType: contentType, upsert: false, cacheControl: 'no-store' }),
    );
    if (error) throw translateStorageError(error);
  }

  async delete(bucket: Bucket, routes: readonly string[]): Promise<void> {
    if (routes.length === 0) return;
    const { error } = await this.wrap(() => this.client.storage.from(bucket).remove([...routes]));
    if (error) throw translateStorageError(error);
  }

  async signedUrl(bucket: Bucket, path: string, seconds = SIGNED_URL_SECONDS): Promise<string> {
    const { data, error } = await this.wrap(() => this.client.storage.from(bucket).createSignedUrl(path, seconds));
    if (error || !data) throw translateStorageError(error);
    return data.signedUrl;
  }

  async exists(bucket: Bucket, path: string): Promise<boolean> {
    const { data, error } = await this.wrap(() => this.client.storage.from(bucket).exists(path));
    if (error) {
      const status = Number((error as { status?: number; statusCode?: string | number }).status ?? (error as { statusCode?: string | number }).statusCode);
      if (status === 400 || status === 404) return false;
      throw translateStorageError(error);
    }
    return data;
  }

  private async wrap<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (e) {
      throw translateStorageError(e);
    }
  }
}
