/** Buckets privados de Supabase Storage (D-10). */
export const BUCKETS = ['documentos-verificacion', 'evidencias', 'perfiles'] as const;
export type Bucket = (typeof BUCKETS)[number];

/** Vigencia de las URL firmadas (RS-16): 5 minutos. */
export const SEGUNDOS_URL_FIRMADA = 300;

/**
 * Puerto `AlmacenArchivos` (§5.4). Nunca expone URL públicas: toda lectura es con URL firmada de corta duración.
 * Lanza `ServicioExternoNoDisponible` si el almacén no responde.
 */
export interface AlmacenArchivos {
  subir(bucket: Bucket, ruta: string, contenido: Buffer, tipoContenido: string): Promise<void>;
  /** Borra las rutas indicadas; las que no existen se ignoran (sirve para compensar una operación fallida). */
  eliminar(bucket: Bucket, rutas: readonly string[]): Promise<void>;
  urlFirmada(bucket: Bucket, ruta: string, segundos?: number): Promise<string>;
  existe(bucket: Bucket, ruta: string): Promise<boolean>;
}
