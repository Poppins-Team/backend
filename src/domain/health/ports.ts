/** Puerto: comprueba si una dependencia (proceso, base de datos, Auth…) responde. */
export interface ComponentProbe {
  readonly name: string;
  check(): Promise<boolean>;
}