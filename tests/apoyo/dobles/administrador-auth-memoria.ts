import { randomUUID } from 'node:crypto';
import { Conflicto, ErrorValidacion } from '../../../src/compartido/errores.js';
import type {
  AdministradorAuth,
  CambiosCredencial,
  CredencialAuth,
  DatosNuevaCredencial,
} from '../../../src/dominio/identidad/puertos.js';

interface Cuenta {
  credencial: CredencialAuth;
  contrasena: string;
  sesiones: Set<string>;
}

/** Doble en memoria de `AdministradorAuth` con la misma semántica que el adaptador de Supabase. */
export class AdministradorAuthMemoria implements AdministradorAuth {
  private readonly cuentas = new Map<string, Cuenta>();
  /** Llamadas por operación, para verificar compensaciones en las pruebas. */
  readonly llamadas: string[] = [];
  /** Si se fija, la próxima operación con ese nombre lanza este error (para simular caídas). */
  fallarEn: { operacion: string; error: Error } | null = null;

  async crear(datos: DatosNuevaCredencial): Promise<{ idAuth: string }> {
    this.registrar('crear');
    const correo = datos.correo.toLowerCase();
    if ([...this.cuentas.values()].some((c) => c.credencial.correo === correo)) {
      throw new Conflicto('El correo ya está en uso', 'correo_en_uso');
    }
    if (datos.contrasena.length < 8) throw new ErrorValidacion('La contraseña no cumple la política', undefined, 'contrasena_debil');
    const idAuth = randomUUID();
    this.cuentas.set(idAuth, {
      credencial: {
        idAuth, correo, correoConfirmado: datos.correoConfirmado, appMetadata: { ...datos.appMetadata }, suspendidaHasta: null, proveedores: ['email'],
      },
      contrasena: datos.contrasena,
      sesiones: new Set(),
    });
    return { idAuth };
  }

  async obtener(idAuth: string): Promise<CredencialAuth | null> {
    this.registrar('obtener');
    const c = this.cuentas.get(idAuth);
    return c ? { ...c.credencial, appMetadata: { ...c.credencial.appMetadata } } : null;
  }

  async actualizar(idAuth: string, cambios: CambiosCredencial): Promise<void> {
    this.registrar('actualizar');
    const c = this.exigir(idAuth);
    if (cambios.correo !== undefined) {
      const correo = cambios.correo.toLowerCase();
      if ([...this.cuentas.values()].some((o) => o !== c && o.credencial.correo === correo)) {
        throw new Conflicto('El correo ya está en uso', 'correo_en_uso');
      }
      c.credencial.correo = correo;
      c.credencial.correoConfirmado = true;
    }
    if (cambios.contrasena !== undefined) c.contrasena = cambios.contrasena;
    if (cambios.appMetadata !== undefined) c.credencial.appMetadata = { ...cambios.appMetadata };
  }

  async eliminar(idAuth: string): Promise<void> {
    this.registrar('eliminar');
    this.cuentas.delete(idAuth);
  }

  async suspender(idAuth: string): Promise<void> {
    this.registrar('suspender');
    this.exigir(idAuth).credencial.suspendidaHasta = new Date(Date.now() + 100 * 365 * 24 * 3600_000);
  }

  async reactivar(idAuth: string): Promise<void> {
    this.registrar('reactivar');
    this.exigir(idAuth).credencial.suspendidaHasta = null;
  }

  async cerrarSesiones(jwt: string, alcance: 'global' | 'otras'): Promise<void> {
    this.registrar('cerrarSesiones');
    const c = this.cuentaDeSesion(jwt);
    if (!c) return;
    for (const s of [...c.sesiones]) if (alcance === 'global' || s !== jwt) c.sesiones.delete(s);
  }

  async sesionActiva(jwt: string): Promise<boolean> {
    this.registrar('sesionActiva');
    const c = this.cuentaDeSesion(jwt);
    return Boolean(c) && c?.credencial.suspendidaHasta === null;
  }

  // ---- control de pruebas

  /** Equivale a iniciar sesión con correo y contraseña: devuelve un token opaco de sesión. */
  async iniciarSesion(correo: string, contrasena: string): Promise<string> {
    const c = [...this.cuentas.values()].find((x) => x.credencial.correo === correo.toLowerCase());
    if (!c || c.contrasena !== contrasena || c.credencial.suspendidaHasta) throw new Error('credenciales inválidas');
    const token = `sesion-${randomUUID()}`;
    c.sesiones.add(token);
    return token;
  }

  private cuentaDeSesion(jwt: string): Cuenta | undefined {
    return [...this.cuentas.values()].find((c) => c.sesiones.has(jwt));
  }

  private exigir(idAuth: string): Cuenta {
    const c = this.cuentas.get(idAuth);
    if (!c) throw new Error('usuario inexistente');
    return c;
  }

  private registrar(operacion: string): void {
    this.llamadas.push(operacion);
    if (this.fallarEn?.operacion === operacion) {
      const { error } = this.fallarEn;
      this.fallarEn = null;
      throw error;
    }
  }
}
