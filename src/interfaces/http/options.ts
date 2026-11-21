/** Opciones de la capa HTTP. Las arma `composition/` a partir de la configuración validada. */
export interface OpcionesHttp {
  /** Orígenes permitidos por CORS (lista blanca exacta). */
  corsOrigenes: readonly string[];
  /** Peticiones por minuto y por IP antes de responder 429. */
  limiteGlobalPorMinuto: number;
  /** Valor de `trust proxy` de Express: número de proxies de confianza delante de la API (0 = ninguno). */
  confiarEnProxy: number;
  /** Límite del cuerpo JSON. Por defecto 100 KB (D-8). Las subidas de archivos tienen su propio límite. */
  limiteCuerpo?: string;
}
