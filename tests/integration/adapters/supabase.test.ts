import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { afterAll, describe, expect, it } from 'vitest';
import { createAdapters } from '../../../src/composition/adapters.js';
import { nullLogger } from '../../../src/shared/log.js';
import { SystemClock } from '../../../src/infrastructure/adapters/system-clock.js';
import { authAdminContract } from '../../support/contracts/auth-admin-contract.js';
import { storageContract, MINIMAL_PNG, testPath } from '../../support/contracts/storage-contract.js';
import { realConfig } from '../../support/real-env.js';

/**
 * Contratos de los adaptadores reales contra el proyecto Supabase (§8.1). Toda credencial lleva
 * `app_metadata.prueba = ID_CORRIDA` y un correo `@pruebas.poppins.invalid`; todo archivo va bajo
 * `pruebas/<id_corrida>/`. Al final se borra **solo** lo anotado.
 */
const config = realConfig();
const a = createAdapters(config, nullLogger, new SystemClock());
const credentials: string[] = [];
const files: string[] = [];

/** Cliente con la llave pública, como lo usan las apps para iniciar sesión (D-33). */
async function startSession(email: string, password: string): Promise<string> {
  const client = createClient(config.supabase.url, config.supabase.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email: email, password: password });
  if (error || !data.session) throw new Error(`no se pudo iniciar sesión: ${error?.code ?? 'sin sesión'}`);
  return data.session.access_token;
}

afterAll(async () => {
  for (const id of credentials) await a.authAdmin.delete(id);
  for (const id of credentials) expect(await a.authAdmin.get(id)).toBeNull();
  if (files.length > 0) await a.storage.delete('evidencias', files);
});

describe('AdministradorAuth contra Supabase Auth real', () => {
  authAdminContract(
    () => ({ auth: a.authAdmin, startSession, note: (id) => credentials.push(id) }),
    { createAndGet: 'PR-14-018', duplicate: 'PR-14-019', changesAndSuspension: 'PR-14-020', sessions: 'PR-14-021', delete: 'PR-14-022' },
  );
});

describe('VerificadorToken contra los JWT reales del proyecto', () => {
  it('PR-14-023 · un token emitido por Supabase Auth se verifica con el JWKS real y trae el app_metadata [RS-01, D-5]', async () => {
    const email = `verificador.${Date.now()}.${config.environment}@pruebas.poppins.invalid`.toLowerCase();
    const { idAuth } = await a.authAdmin.create({
      email, password: 'Clave-Prueba-2026', confirmedEmail: true, appMetadata: { rol: 'hogar', id_perfil: 'p-prueba', prueba: 'si' }, // gitleaks:allow (contraseña ficticia de prueba)
    });
    credentials.push(idAuth);
    const token = await startSession(email, 'Clave-Prueba-2026');
    const v = await a.tokenVerifier.verify(token);
    expect(v.idAuth).toBe(idAuth);
    expect(v.aal).toBe('aal1');
    expect(v.appMetadata).toEqual({ rol: 'hogar', id_perfil: 'p-prueba', prueba: 'si' });
    await expect(a.tokenVerifier.verify(`${token.slice(0, -4)}AAAA`)).rejects.toMatchObject({ httpStatus: 401 });
  });
});

describe('AlmacenArchivos contra Supabase Storage real', () => {
  storageContract(
    () => ({
      storage: a.storage,
      readUrl: async (url) => {
        const r = await fetch(url);
        return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
      },
      note: (path) => files.push(path),
    }),
    'PR-14-024',
  );

  it('PR-14-025 · la URL firmada deja de servir al vencer y el archivo no es accesible sin firma [RS-16, S11]', async () => {
    const path = testPath();
    await a.storage.upload('evidencias', path, MINIMAL_PNG, 'image/png');
    files.push(path);
    const url = await a.storage.signedUrl('evidencias', path, 1);
    await new Promise((r) => setTimeout(r, 2500));
    expect((await fetch(url)).ok).toBe(false);

    const publicUrl = `${config.supabase.url}/storage/v1/object/public/evidencias/${path}`;
    expect((await fetch(publicUrl)).ok).toBe(false);
  });
});

describe('PublicadorTiempoReal contra Supabase Realtime real', () => {
  it('PR-14-026 · publicar un evento en el canal privado reserva:<id> es aceptado por Realtime [D-16]', async () => {
    await expect(
      a.publisher.publish(randomUUID(), { event: 'estado', payload: { estado_reserva: 'confirmada', prueba: true } }),
    ).resolves.toBeUndefined();
  });
});
