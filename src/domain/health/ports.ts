/** Puerto: comprueba si una dependencia (proceso, base de datos, Auth…) responde. */
export interface SondaComponente {
  readonly nombre: string;
  comprobar(): Promise<boolean>;
}