import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { afterAll, describe, expect, it } from 'vitest';
import { crearAdaptadores } from '../../../src/composicion/adaptadores.js';
import { loggerNulo } from '../../../src/compartido/log.js';
import { RelojSistema } from '../../../src/infraestructura/adaptadores/reloj-sistema.js';
import { contratoAdministradorAuth } from '../../apoyo/contratos/contrato-administrador-auth.js';
import { contratoAlmacen, PNG_MINIMO, rutaPrueba } from '../../apoyo/contratos/contrato-almacen.js';
import { configuracionReal } from '../../apoyo/entorno-real.js';

/**
 * Contratos de los adaptadores reales contra el proyecto Supabase (§8.1). Toda credencial lleva
 * `app_metadata.prueba = ID_CORRIDA` y un correo `@pruebas.poppins.invalid`; todo archivo va bajo
 * `pruebas/<id_corrida>/`. Al final se borra **solo** lo anotado.
 */
const config = configuracionReal();
const a = crearAdaptadores(config, loggerNulo, new RelojSistema());
const credenciales: string[] = [];
const archivos: string[] = [];

/** Cliente con la llave pública, como lo usan las apps para iniciar sesión (D-33). */
async function iniciarSesion(correo: string, contrasena: string): Promise<string> {
  const cliente = createClient(config.supabase.url, config.supabase.llaveAnonima, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await cliente.auth.signInWithPassword({ email: correo, password: contrasena });
  if (error || !data.session) throw new Error(`no se pudo iniciar sesión: ${error?.code ?? 'sin sesión'}`);
  return data.session.access_token;
}

afterAll(async () => {
  for (const id of credenciales) await a.administradorAuth.eliminar(id);
  for (const id of credenciales) expect(await a.administradorAuth.obtener(id)).toBeNull();
  if (archivos.length > 0) await a.almacen.eliminar('evidencias', archivos);
});

describe('AdministradorAuth contra Supabase Auth real', () => {
  contratoAdministradorAuth(
    () => ({ auth: a.administradorAuth, iniciarSesion, anotar: (id) => credenciales.push(id) }),
    { crearYObtener: 'PR-14-018', duplicado: 'PR-14-019', cambiosYSuspension: 'PR-14-020', sesiones: 'PR-14-021', eliminar: 'PR-14-022' },
  );
});

describe('VerificadorToken contra los JWT reales del proyecto', () => {
  it('PR-14-023 · un token emitido por Supabase Auth se verifica con el JWKS real y trae el app_metadata [RS-01, D-5]', async () => {
    const correo = `verificador.${Date.now()}.${config.entorno}@pruebas.poppins.invalid`.toLowerCase();
    const { idAuth } = await a.administradorAuth.crear({
      correo, contrasena: 'Clave-Prueba-2026', correoConfirmado: true, appMetadata: { rol: 'hogar', id_perfil: 'p-prueba', prueba: 'si' },
    });
    credenciales.push(idAuth);
    const token = await iniciarSesion(correo, 'Clave-Prueba-2026');
    const v = await a.verificadorToken.verificar(token);
    expect(v.idAuth).toBe(idAuth);
    expect(v.aal).toBe('aal1');
    expect(v.appMetadata).toEqual({ rol: 'hogar', id_perfil: 'p-prueba', prueba: 'si' });
    await expect(a.verificadorToken.verificar(`${token.slice(0, -4)}AAAA`)).rejects.toMatchObject({ estadoHttp: 401 });
  });
});

describe('AlmacenArchivos contra Supabase Storage real', () => {
  contratoAlmacen(
    () => ({
      almacen: a.almacen,
      leerUrl: async (url) => {
        const r = await fetch(url);
        return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
      },
      anotar: (ruta) => archivos.push(ruta),
    }),
    'PR-14-024',
  );

  it('PR-14-025 · la URL firmada deja de servir al vencer y el archivo no es accesible sin firma [RS-16, S11]', async () => {
    const ruta = rutaPrueba();
    await a.almacen.subir('evidencias', ruta, PNG_MINIMO, 'image/png');
    archivos.push(ruta);
    const url = await a.almacen.urlFirmada('evidencias', ruta, 1);
    await new Promise((r) => setTimeout(r, 2500));
    expect((await fetch(url)).ok).toBe(false);

    const publica = `${config.supabase.url}/storage/v1/object/public/evidencias/${ruta}`;
    expect((await fetch(publica)).ok).toBe(false);
  });
});

describe('PublicadorTiempoReal contra Supabase Realtime real', () => {
  it('PR-14-026 · publicar un evento en el canal privado reserva:<id> es aceptado por Realtime [D-16]', async () => {
    await expect(
      a.publicador.publicar(randomUUID(), { evento: 'estado', carga: { estado_reserva: 'confirmada', prueba: true } }),
    ).resolves.toBeUndefined();
  });
});
