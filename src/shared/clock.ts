/** Puerto de tiempo. En pruebas se usa un reloj falso para no esperar. */
export interface Clock {
  now(): Date;
}