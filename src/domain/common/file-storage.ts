/** Buckets privados de Supabase Storage (D-10). */
export const BUCKETS = ['documentos-verificacion', 'evidencias', 'perfiles'] as const;
export type Bucket = (typeof BUCKETS)[number];

/** Vigencia de las URL firmadas (RS-16): 5 minutos. */
export const SIGNED_URL_SECONDS = 300;

/**
 * Puerto `FileStorage` (§5.4). Nunca expone URL públicas: toda lectura es con URL firmada de corta duración.
 * Lanza `ExternalServiceUnavailable` si el almacén no responde.
 */
export interface FileStorage {
  upload(bucket: Bucket, path: string, content: Buffer, contentType: string): Promise<void>;
  /** Borra las rutas indicadas; las que no existen se ignoran (sirve para compensar una operación fallida). */
  delete(bucket: Bucket, routes: readonly string[]): Promise<void>;
  signedUrl(bucket: Bucket, path: string, seconds?: number): Promise<string>;
  exists(bucket: Bucket, path: string): Promise<boolean>;
}
