import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../../../src/config/config.js';
import { fakeEnvironment } from '../../support/http/test-app.js';

/** Variables de las integraciones opcionales (OC-1, Anexo C). */
function errorOf(env: Record<string, string | undefined>): ConfigError {
  try {
    loadConfig(env);
  } catch (e) {
    if (e instanceof ConfigError) return e;
    throw e;
  }
  throw new Error('se esperaba ErrorConfiguracion');
}

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
/** Como va en el `.env`: una sola línea, con los saltos escritos como \n (dos caracteres). */
const oneLine = privateKey.trim().replace(/\n/g, '\\n');

describe('configuración de las integraciones', () => {
  it('PR-106-010 · sin variables de FCM, Brevo ni Google la API arranca sin esas integraciones; el tope de correos es 250 por defecto [Anexo C]', () => {
    const c = loadConfig(fakeEnvironment());
    expect(c.fcm).toBeUndefined();
    expect(c.email).toBeUndefined();
    expect(c.maps).toBeUndefined();
    expect(c.emailDailyCap).toBe(250);
  });

  it('PR-106-011 · FCM_PRIVATE_KEY en una línea con \\n se convierte en una llave con saltos reales; si falta una de las tres variables o la llave no es PEM el arranque falla sin mostrar valores [CO-6, S16]', () => {
    const c = loadConfig(fakeEnvironment({ FCM_PROJECT_ID: 'poppins-test', FCM_CLIENT_EMAIL: 'cuenta@poppins-test.iam.gserviceaccount.com', FCM_PRIVATE_KEY: oneLine }));
    expect(c.fcm?.projectId).toBe('poppins-test');
    expect(c.fcm?.privateKey).toBe(privateKey.trim());
    expect(c.fcm?.privateKey.split('\n').length).toBeGreaterThan(3);

    const partial = errorOf(fakeEnvironment({ FCM_PROJECT_ID: 'poppins-test' }));
    expect(partial.problems.map((p) => p.variable).sort()).toEqual(['FCM_CLIENT_EMAIL', 'FCM_PRIVATE_KEY']);

    const notPem = errorOf(fakeEnvironment({ FCM_PROJECT_ID: 'p', FCM_CLIENT_EMAIL: 'c@x.iam', FCM_PRIVATE_KEY: 'CANARIO-no-es-una-llave' }));
    expect(notPem.problems).toEqual([{ variable: 'FCM_PRIVATE_KEY', problem: expect.stringContaining('PEM') }]);
    expect(notPem.message).not.toContain('CANARIO');
  });

  it('PR-106-012 · Brevo: las tres variables van juntas, el remitente debe ser un correo y el tope diario es configurable [CO-7]', () => {
    const c = loadConfig(fakeEnvironment({ BREVO_API_KEY: 'xkeysib-secreta', BREVO_SENDER_EMAIL: 'no-reply@poppinsrd.com', BREVO_SENDER_NAME: 'Poppins', EMAIL_DAILY_CAP: '120' }));
    expect(c.email).toEqual({ apiKey: 'xkeysib-secreta', senderEmail: 'no-reply@poppinsrd.com', senderName: 'Poppins', dailyCap: 120 });
    expect(c.emailDailyCap).toBe(120);

    const brevo = { BREVO_API_KEY: 'xkeysib-secreta', BREVO_SENDER_EMAIL: 'no-reply@poppinsrd.com', BREVO_SENDER_NAME: 'Poppins' };
    expect(loadConfig(fakeEnvironment({ ...brevo, BREVO_REPLY_TO: 'soporte@ejemplo.do' })).email?.replyTo).toBe('soporte@ejemplo.do');
    expect(errorOf(fakeEnvironment({ ...brevo, BREVO_REPLY_TO: 'no es un correo' })).problems.map((p) => p.variable)).toEqual(['BREVO_REPLY_TO']);

    expect(errorOf(fakeEnvironment({ BREVO_API_KEY: 'xkeysib-secreta' })).problems.map((p) => p.variable).sort())
      .toEqual(['BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME']);
    const bad = errorOf(fakeEnvironment({ BREVO_API_KEY: 'xkeysib-secreta', BREVO_SENDER_EMAIL: 'no es un correo', BREVO_SENDER_NAME: 'Poppins' }));
    expect(bad.problems.map((p) => p.variable)).toEqual(['BREVO_SENDER_EMAIL']);
    expect(bad.message).not.toContain('xkeysib');
    expect(errorOf(fakeEnvironment({ EMAIL_DAILY_CAP: '0' })).problems[0]?.variable).toBe('EMAIL_DAILY_CAP');
  });
});
