import { randomBytes } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestAccount } from '../../support/factories.js';
import { startTestRun, type TestRunContext } from '../../support/test-run-context.js';

/**
 * CO-7.1 (OC-1): restablecimiento de contraseña contra Supabase Auth real, una vez por rol. Es el flujo que usa la
 * página web del portal: `verifyOtp` con `type: 'recovery'`, el rol en `app_metadata.rol`, `updateUser` y
 * `signOut({ scope: 'global' })`. No envía correo (el enlace se genera con la API de administración) y no gasta el
 * cupo de Brevo.
 */
let run: TestRunContext;
let admin: SupabaseClient;

beforeAll(async () => {
  run = await startTestRun();
  admin = createClient(run.config.supabase.url, run.config.supabase.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
}, 60_000);

afterAll(async () => {
  await run.finish();
}, 180_000);

/** Cliente como el de la página: llave pública, sin sesión guardada. */
const anon = () => createClient(run.config.supabase.url, run.config.supabase.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function recoveryToken(email: string): Promise<string> {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email });
  expect(error).toBeNull();
  return data.properties!.hashed_token;
}

const newPassword = () => `Nueva-${randomBytes(9).toString('base64url')}-9z`;

async function recoverFor(account: TestAccount): Promise<void> {
  const tokenHash = await recoveryToken(account.email);
  const page = anon();
  const verified = await page.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
  expect(verified.error).toBeNull();
  const session = verified.data.session!;
  // La página elige su pantalla final con el rol que escribió el backend (solo él, con service_role).
  expect(session.user.app_metadata.rol).toBe(account.role);
  const oldRefreshToken = session.refresh_token;

  const password = newPassword();
  const updated = await page.auth.updateUser({ password });
  expect(updated.error).toBeNull();
  expect((await page.auth.signOut({ scope: 'global' })).error).toBeNull();

  // RS-03: la sesión anterior ya no sirve y la contraseña nueva sí.
  expect((await anon().auth.refreshSession({ refresh_token: oldRefreshToken })).error).not.toBeNull();
  const signedIn = await anon().auth.signInWithPassword({ email: account.email, password });
  expect(signedIn.error).toBeNull();
  expect(signedIn.data.user?.app_metadata.rol).toBe(account.role);
  expect((await anon().auth.signInWithPassword({ email: account.email, password: account.password })).error).not.toBeNull();

  // Un solo uso: el mismo enlace falla (es la pantalla de "enlace vencido o usado").
  expect((await anon().auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })).error).not.toBeNull();
}

describe('restablecimiento de contraseña (flujo de la página web)', () => {
  it.each([
    ['PR-107-009', 'hogar', () => run.factory.household()],
    ['PR-107-010', 'responsable', async () => (await run.factory.certifiedCompany()).manager],
    ['PR-107-011', 'personal', async () => run.factory.verifiedStaff(await run.factory.certifiedCompany())],
    ['PR-107-012', 'administrador', () => run.factory.admin('soporte')],
  ] as const)('%s · %s: el enlace de recuperación da una sesión con su rol, la contraseña nueva funciona, las sesiones anteriores se cierran y el enlace no se reutiliza [CO-7.1, RS-02, RS-03]', async (_id, _role, make) => {
    await recoverFor(await make());
  }, 120_000);

  it('PR-107-013 · la política de contraseñas de Supabase rechaza una sin números y una de menos de 8 caracteres con weak_password [CO-7.1, RS-02]', async () => {
    const household = await run.factory.household();
    const page = anon();
    expect((await page.auth.verifyOtp({ token_hash: await recoveryToken(household.email), type: 'recovery' })).error).toBeNull();
    for (const weak of ['abcdefgh', 'abc123']) {
      const result = await page.auth.updateUser({ password: weak });
      expect(result.error?.code, `la contraseña débil ${weak} fue aceptada: falta aplicar la política (Letters and digits, mínimo 8) en Supabase`).toBe('weak_password');
    }
    expect((await page.auth.updateUser({ password: newPassword() })).error).toBeNull();
    await page.auth.signOut({ scope: 'global' });
  }, 120_000);
});
