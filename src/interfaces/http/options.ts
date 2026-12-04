/** Opciones de la capa HTTP. Las arma `composition/` a partir de la configuración validada. */
export interface HttpOptions {
  /** Orígenes permitidos por CORS (lista blanca exacta). */
  originsCors: readonly string[];
  /** Peticiones por minuto y por IP antes de responder 429. */
  globalRateLimitPerMinute: number;
  /** Valor de `trust proxy` de Express: número de proxies de confianza delante de la API (0 = ninguno). */
  trustProxy: number;
  /** Disparador del worker por HTTP (`POST /internal/worker/tick`); sin él, la ruta no existe. */
  workerTick?: { secret: string; run: () => Promise<{ ok: boolean }> };
  /** Límite del cuerpo JSON. Por defecto 100 KB (D-8). Las subidas de archivos tienen su propio límite. */
  bodyLimit?: string;
}
