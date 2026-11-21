import { expect, it } from 'vitest';
import { Conflicto } from '../../../src/compartido/errores.js';
import type { AdministradorAuth } from '../../../src/dominio/identidad/puertos.js';
import { idCorrida } from '../corrida.js';

export interface EntornoContratoAuth {
  auth: AdministradorAuth;
  /** Inicia sesión con correo y contraseña y devuelve el token de acceso. */
  iniciarSesion(correo: string, contrasena: string): Promise<string>;
  /** Registra una credencial creada para borrarla al final aunque la prueba falle. */
  anotar(idAuth: string): void;
}

export interface IdsContratoAuth {
  crearYObtener: string;
  duplicado: string;
  cambiosYSuspension: string;
  sesiones: string;
  eliminar: string;
}

let secuencia = 0;
/** Correo de prueba marcado (§8.1): `<rol>.<n>.<ID_CORRIDA>@pruebas.poppins.invalid`. */
export function correoPrueba(rol: string): string {
  secuencia++;
  return `${rol}.${secuencia}.${idCorrida()}@pruebas.poppins.invalid`.toLowerCase();
}

const CONTRASENA = 'Clave-Prueba-2026';

/**
 * Contrato de `AdministradorAuth`. La misma batería corre contra el doble en memoria (unitarias) y contra Supabase
 * Auth real (integración); así el doble se comporta como el adaptador real.
 */
export function contratoAdministradorAuth(entorno: () => EntornoContratoAuth, ids: IdsContratoAuth): void {
  const crear = async (rol = 'hogar') => {
    const { auth, anotar } = entorno();
    const correo = correoPrueba(rol);
    const { idAuth } = await auth.crear({
      correo, contrasena: CONTRASENA, correoConfirmado: true, appMetadata: { rol: 'hogar', prueba: idCorrida() },
    });
    anotar(idAuth);
    return { idAuth, correo };
  };

  it(`${ids.crearYObtener} · crear una credencial con app_metadata y leerla de vuelta; un id inexistente da null [RS-06, D-20]`, async () => {
    const { auth } = entorno();
    const { idAuth, correo } = await crear();
    const c = await auth.obtener(idAuth);
    expect(c).not.toBeNull();
    expect(c?.correo).toBe(correo);
    expect(c?.correoConfirmado).toBe(true);
    expect(c?.appMetadata).toEqual({ rol: 'hogar', prueba: idCorrida() });
    expect(c?.suspendidaHasta).toBeNull();
    expect(await auth.obtener('00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  it(`${ids.duplicado} · un correo repetido responde Conflicto correo_en_uso [RS-01]`, async () => {
    const { auth } = entorno();
    const { correo } = await crear();
    let error: unknown;
    try {
      await auth.crear({ correo, contrasena: CONTRASENA, correoConfirmado: true, appMetadata: { prueba: idCorrida() } });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Conflicto);
    expect((error as Conflicto).codigo).toBe('correo_en_uso');
  });

  it(`${ids.cambiosYSuspension} · actualizar correo y app_metadata, suspender y reactivar [RS-04, D-20, D-22]`, async () => {
    const { auth } = entorno();
    const { idAuth } = await crear();
    const nuevo = correoPrueba('cambio');
    await auth.actualizar(idAuth, { correo: nuevo, appMetadata: { rol: 'personal', id_perfil: 'p-1', prueba: idCorrida() } });
    let c = await auth.obtener(idAuth);
    expect(c?.correo).toBe(nuevo);
    expect(c?.appMetadata).toEqual({ rol: 'personal', id_perfil: 'p-1', prueba: idCorrida() });

    await auth.suspender(idAuth);
    c = await auth.obtener(idAuth);
    expect(c?.suspendidaHasta).toBeInstanceOf(Date);

    await auth.reactivar(idAuth);
    c = await auth.obtener(idAuth);
    expect(c?.suspendidaHasta).toBeNull();
  });

  it(`${ids.sesiones} · la sesión real deja de valer al suspender la cuenta y al cerrar las sesiones [RS-04, RS-03, S18]`, async () => {
    const { auth, iniciarSesion } = entorno();
    const { idAuth, correo } = await crear();

    const t1 = await iniciarSesion(correo, CONTRASENA);
    expect(await auth.sesionActiva(t1)).toBe(true);

    await auth.suspender(idAuth);
    expect(await auth.sesionActiva(t1)).toBe(false);
    await auth.reactivar(idAuth);

    const t2 = await iniciarSesion(correo, CONTRASENA);
    const t3 = await iniciarSesion(correo, CONTRASENA);
    await auth.cerrarSesiones(t3, 'otras');
    expect(await auth.sesionActiva(t2)).toBe(false);
    expect(await auth.sesionActiva(t3)).toBe(true);

    await auth.cerrarSesiones(t3, 'global');
    expect(await auth.sesionActiva(t3)).toBe(false);
  });

  it(`${ids.eliminar} · eliminar borra la credencial y repetirlo no falla [D-22]`, async () => {
    const { auth } = entorno();
    const { idAuth } = await crear();
    await auth.eliminar(idAuth);
    expect(await auth.obtener(idAuth)).toBeNull();
    await auth.eliminar(idAuth);
  });
}
